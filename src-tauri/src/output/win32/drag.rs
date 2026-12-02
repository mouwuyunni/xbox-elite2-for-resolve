use super::{
    after, cursor_position, failure, FractionalMotion, InputSafety, OutputError, OutputResult,
};
use crate::{
    input::{curve::Vector, xinput::POLL_INTERVAL},
    resolve::Target,
    state::{
        profile::{MouseButton, RecenterDragConfig, RelativePoint},
        runtime::CursorLockOwner,
    },
};
use std::time::{Duration, Instant};
use windows::Win32::{
    Foundation::{POINT, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST},
};

#[derive(Debug)]
pub(crate) struct DragRequest {
    pub owner: CursorLockOwner,
    pub anchor: RelativePoint,
    pub panel_switch: Option<RelativePoint>,
    pub horizontal_only: bool,
    pub button: MouseButton,
    pub handshake_delay_ms: u64,
    pub recenter: RecenterDragConfig,
}

#[derive(Clone, Copy)]
enum DragPhase {
    // Mouse is up. The same phase handles panel switching and re-gripping.
    WarpAt(Instant),
    Handshake { due: Instant, anchor: POINT },
    Active { anchor: POINT },
}

pub(super) struct Drag {
    pub(super) target: Target,
    pub(super) request: DragRequest,
    pub(super) origin: POINT,
    phase: DragPhase,
    motion: FractionalMotion,
    // Only collect motion during a re-grip. Initial panel/anchor setup is silent.
    pending: Option<Vector>,
}

pub(super) trait DragOutput {
    fn warp_anchor(&self, target: Target, anchor: RelativePoint) -> OutputResult<POINT>;
    fn press_at(&self, target: Target, anchor: POINT, button: MouseButton) -> OutputResult<()>;
    fn release(&self, target: Target, button: MouseButton) -> OutputResult<()>;
    fn move_pixels(&self, target: Target, dx: i32, dy: i32) -> OutputResult<()>;
    fn at_edge(
        &self,
        target: Target,
        anchor: POINT,
        margin: u32,
        delta: Vector,
    ) -> OutputResult<bool>;
}

impl DragOutput for InputSafety {
    fn warp_anchor(&self, target: Target, anchor: RelativePoint) -> OutputResult<POINT> {
        let position = target
            .client_rect()
            .and_then(|r| r.screen_point(anchor))
            .ok_or_else(|| failure("无法换算 Resolve 拖拽锚点"))?;
        if !target.hits_editing_client(position) {
            return Err(OutputError::PointerMiss);
        }
        self.warp(target, position)?;
        Ok(position)
    }

    fn press_at(&self, target: Target, anchor: POINT, button: MouseButton) -> OutputResult<()> {
        // A move within the same client during the handshake also cancels the grab.
        if cursor_position()
            .is_none_or(|p| p.x.abs_diff(anchor.x) > 2 || p.y.abs_diff(anchor.y) > 2)
        {
            return Err(OutputError::PointerMiss);
        }
        self.button(target, true, button, true)
    }

    fn release(&self, target: Target, button: MouseButton) -> OutputResult<()> {
        self.button(target, true, button, false)
    }

    fn move_pixels(&self, target: Target, dx: i32, dy: i32) -> OutputResult<()> {
        self.move_relative(target, true, dx, dy)
    }

    fn at_edge(
        &self,
        target: Target,
        anchor: POINT,
        margin: u32,
        delta: Vector,
    ) -> OutputResult<bool> {
        let cursor = cursor_position().ok_or_else(|| failure("无法读取拖拽光标"))?;
        let client = target
            .client_rect()
            .ok_or(OutputError::FocusChanged)?
            .bounds();
        // A Resolve frame can span monitors. Use the work area containing the anchor.
        let monitor = unsafe { MonitorFromPoint(anchor, MONITOR_DEFAULTTONEAREST) };
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
            return Err(failure("无法读取拖拽显示器工作区"));
        }
        if no_outward_travel(client, info.rcWork, cursor, anchor, delta) {
            return Err(OutputError::AnchorAtEdge);
        }
        Ok(reached_edge(client, info.rcWork, cursor, anchor, margin))
    }
}

fn no_outward_travel(
    client: RECT,
    work: RECT,
    cursor: POINT,
    anchor: POINT,
    delta: Vector,
) -> bool {
    let x_blocked = delta.x == 0.0
        || (cursor.x == anchor.x
            && ((delta.x < 0.0 && anchor.x <= client.left.max(work.left))
                || (delta.x > 0.0 && anchor.x >= client.right.min(work.right).saturating_sub(1))));
    let y_blocked = delta.y == 0.0
        || (cursor.y == anchor.y
            && ((delta.y < 0.0 && anchor.y <= client.top.max(work.top))
                || (delta.y > 0.0
                    && anchor.y >= client.bottom.min(work.bottom).saturating_sub(1))));
    delta != Vector::ZERO && x_blocked && y_blocked
}

fn reached_edge(client: RECT, work: RECT, cursor: POINT, anchor: POINT, margin: u32) -> bool {
    let margin = i64::from(margin);
    let left = i64::from(client.left.max(work.left));
    let right = i64::from(client.right.min(work.right)) - 1;
    let top = i64::from(client.top.max(work.top));
    let bottom = i64::from(client.bottom.min(work.bottom)) - 1;
    let distances = |p: POINT| {
        [
            i64::from(p.x) - left,
            right - i64::from(p.x),
            i64::from(p.y) - top,
            bottom - i64::from(p.y),
        ]
    };
    // An anchor already inside a margin needs real travel towards that edge.
    // This avoids repeated re-grabs at rest or while moving parallel to it.
    distances(cursor)
        .into_iter()
        .zip(distances(anchor))
        .any(|(now, start)| {
            now < margin && (start >= margin || start - now >= 8 || (now <= 0 && start > now))
        })
}

impl Drag {
    pub(super) fn new(target: Target, request: DragRequest, origin: POINT, now: Instant) -> Self {
        let delay = if request.panel_switch.is_some() {
            Duration::from_millis(12)
        } else {
            Duration::ZERO
        };
        Self {
            target,
            request,
            origin,
            phase: DragPhase::WarpAt(now + delay),
            motion: FractionalMotion::default(),
            pending: None,
        }
    }

    pub(super) fn button_down(&self) -> bool {
        matches!(self.phase, DragPhase::Active { .. })
    }

    pub(super) fn deadline(&self) -> Option<Instant> {
        match self.phase {
            DragPhase::Active { .. } => None,
            DragPhase::WarpAt(due) | DragPhase::Handshake { due, .. } => Some(due),
        }
    }

    pub(super) fn advance(
        &mut self,
        output: &impl DragOutput,
        clock: &impl Fn() -> Instant,
    ) -> OutputResult<()> {
        match self.phase {
            DragPhase::WarpAt(due) if clock() >= due => {
                let anchor = output.warp_anchor(self.target, self.request.anchor)?;
                self.phase = DragPhase::Handshake {
                    anchor,
                    due: after(
                        clock(),
                        Duration::from_millis(self.request.handshake_delay_ms),
                    )?,
                };
            }
            DragPhase::Handshake { due, anchor } if clock() >= due => {
                output.press_at(self.target, anchor, self.request.button)?;
                self.phase = DragPhase::Active { anchor };
            }
            _ => {}
        }
        Ok(())
    }

    pub(super) fn move_by(
        &mut self,
        output: &impl DragOutput,
        mut delta: Vector,
        now: Instant,
    ) -> OutputResult<Vector> {
        if self.request.horizontal_only {
            delta.y = 0.;
        }
        if let Some(pending) = &mut self.pending {
            pending.x += delta.x;
            pending.y += delta.y;
        }
        let DragPhase::Active { anchor } = self.phase else {
            return Ok(Vector::ZERO);
        };
        let delta = self.pending.take().unwrap_or(delta);
        if delta == Vector::ZERO {
            return Ok(Vector::ZERO);
        }
        if self.request.recenter.enabled
            && output.at_edge(
                self.target,
                anchor,
                self.request.recenter.edge_margin_px,
                delta,
            )?
        {
            output.release(self.target, self.request.button)?;
            self.phase = DragPhase::WarpAt(now + POLL_INTERVAL);
            self.pending = Some(delta);
            return Ok(Vector::ZERO);
        }
        let (x, y) = self.motion.push(delta);
        if x != 0 || y != 0 {
            output.move_pixels(self.target, x, y)?;
        }
        Ok(Vector {
            x: f64::from(x),
            y: f64::from(y),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Executor, InputSafety};
    use super::*;
    use std::{
        cell::{Cell, RefCell},
        sync::Arc,
    };

    const ANCHOR: POINT = POINT { x: 100, y: 200 };
    fn target() -> Target {
        Target {
            hwnd: Default::default(),
            pid: 123,
        }
    }

    #[derive(Default)]
    struct Pointer {
        edge: Cell<bool>,
        down: Cell<bool>,
        miss: Cell<bool>,
        events: RefCell<Vec<&'static str>>,
        travel: Cell<i32>,
    }

    impl DragOutput for Pointer {
        fn warp_anchor(&self, t: Target, _: RelativePoint) -> OutputResult<POINT> {
            assert_eq!(t, target());
            assert!(!self.down.get());
            self.edge.set(false);
            self.events.borrow_mut().push("warp");
            Ok(ANCHOR)
        }
        fn press_at(&self, t: Target, anchor: POINT, b: MouseButton) -> OutputResult<()> {
            assert_eq!((t, anchor, b), (target(), ANCHOR, MouseButton::Middle));
            if self.miss.get() {
                return Err(OutputError::PointerMiss);
            }
            assert!(!self.down.replace(true));
            self.events.borrow_mut().push("down");
            Ok(())
        }
        fn release(&self, t: Target, b: MouseButton) -> OutputResult<()> {
            assert_eq!((t, b), (target(), MouseButton::Middle));
            assert!(self.down.replace(false));
            self.events.borrow_mut().push("up");
            Ok(())
        }
        fn move_pixels(&self, t: Target, dx: i32, dy: i32) -> OutputResult<()> {
            assert_eq!(t, target());
            assert!(self.down.get());
            assert_eq!(dy, 0);
            self.travel.set(self.travel.get() + dx);
            self.events.borrow_mut().push("move");
            Ok(())
        }
        fn at_edge(&self, _: Target, anchor: POINT, margin: u32, _: Vector) -> OutputResult<bool> {
            assert_eq!((anchor, margin), (ANCHOR, 24));
            Ok(self.edge.get())
        }
    }

    fn active_drag(io: &Pointer, now: Instant) -> Drag {
        let req = DragRequest {
            owner: CursorLockOwner::RightStick,
            anchor: RelativePoint {
                rel_x: 0.4,
                rel_y: 0.5,
            },
            panel_switch: None,
            horizontal_only: true,
            button: MouseButton::Middle,
            handshake_delay_ms: 12,
            recenter: Default::default(),
        };
        let mut drag = Drag::new(
            target(),
            req,
            POINT::default(),
            now - Duration::from_millis(12),
        );
        drag.advance(io, &|| now - Duration::from_millis(12))
            .unwrap();
        drag.advance(io, &|| now).unwrap();
        assert!(drag.button_down());
        io.events.borrow_mut().clear();
        drag
    }

    #[test]
    fn edge_uses_client_and_work_area_with_strict_margin_and_anchor_guard() {
        let client = RECT {
            left: -1700,
            top: 0,
            right: -20,
            bottom: 920,
        };
        let work = RECT {
            left: -1920,
            top: 40,
            right: 0,
            bottom: 900,
        };
        let anchor = POINT { x: -1000, y: 400 };
        for cursor in [
            POINT { x: -1677, y: 400 },
            POINT { x: -44, y: 400 },
            POINT { x: -1000, y: 63 },
            POINT { x: -1000, y: 876 },
        ] {
            assert!(reached_edge(client, work, cursor, anchor, 24));
        }
        assert!(!reached_edge(
            client,
            work,
            POINT { x: -1676, y: 64 },
            anchor,
            24
        ));
        let near = POINT { x: -1680, y: 400 };
        assert!(!reached_edge(client, work, near, near, 24));
        assert!(!reached_edge(
            client,
            work,
            POINT { y: 200, ..near },
            near,
            24
        ));
        assert!(reached_edge(
            client,
            work,
            POINT { x: -1690, ..near },
            near,
            24
        ));
    }

    #[test]
    fn anchors_inside_last_seven_pixels_regrip_on_actual_edge() {
        let work = RECT {
            left: -100,
            right: 100,
            top: 0,
            bottom: 100,
        };
        for inset in 1..8 {
            for (anchor, edge) in [
                (
                    POINT {
                        x: -100 + inset,
                        y: 50,
                    },
                    POINT { x: -100, y: 50 },
                ),
                (
                    POINT {
                        x: 99 - inset,
                        y: 50,
                    },
                    POINT { x: 99, y: 50 },
                ),
                (POINT { x: 0, y: inset }, POINT { x: 0, y: 0 }),
                (
                    POINT {
                        x: 0,
                        y: 99 - inset,
                    },
                    POINT { x: 0, y: 99 },
                ),
            ] {
                assert!(reached_edge(work, work, edge, anchor, 24));
                assert!(!reached_edge(work, work, anchor, anchor, 24));
            }
        }
        let anchor = POINT { x: -100, y: 50 };
        assert!(no_outward_travel(
            work,
            work,
            anchor,
            anchor,
            Vector { x: -1., y: 0. }
        ));
        for delta in [
            Vector::ZERO,
            Vector { x: 1., y: 0. },
            Vector { x: 0., y: 2. },
        ] {
            assert!(!no_outward_travel(work, work, anchor, anchor, delta));
        }
    }

    #[test]
    fn regrip_releases_warps_waits_then_resumes_same_axis_and_fractional_motion() {
        let now = Instant::now();
        let io = Pointer::default();
        let mut drag = active_drag(&io, now);
        let delta = Vector { x: 2.5, y: 9.0 };
        drag.move_by(&io, delta, now).unwrap();
        io.edge.set(true);
        drag.move_by(&io, delta, now).unwrap(); // UP, keep this displacement for later
        let warp_at = now + POLL_INTERVAL;
        drag.advance(&io, &|| warp_at).unwrap();
        drag.move_by(&io, delta, warp_at).unwrap();
        drag.advance(&io, &|| warp_at + Duration::from_millis(11))
            .unwrap();
        assert!(!io.down.get());
        drag.advance(&io, &|| warp_at + Duration::from_millis(12))
            .unwrap();
        drag.move_by(&io, delta, warp_at + Duration::from_millis(16))
            .unwrap();
        assert_eq!(io.travel.get(), 10);
        assert_eq!(*io.events.borrow(), ["move", "up", "warp", "down", "move"]);
        assert_eq!(drag.request.owner, CursorLockOwner::RightStick);
        drag.request.recenter.enabled = false;
        io.edge.set(true);
        drag.move_by(&io, delta, warp_at + Duration::from_millis(20))
            .unwrap();
        assert!(io.down.get());
    }

    #[test]
    fn watchdog_discards_each_regrip_stage_and_preemption_cancels_pending_down() {
        let now = Instant::now();
        for (stage, preempt) in [
            (0, false),
            (1, false),
            (2, false),
            (3, false),
            (1, true),
            (2, true),
        ] {
            let io = Pointer::default();
            let mut drag = active_drag(&io, now);
            io.edge.set(true);
            if stage >= 1 {
                drag.move_by(&io, Vector { x: 2., y: 0. }, now).unwrap();
            }
            if stage >= 2 {
                drag.advance(&io, &|| now + POLL_INTERVAL).unwrap();
            }
            if stage >= 3 {
                drag.advance(&io, &|| now + POLL_INTERVAL + Duration::from_millis(12))
                    .unwrap();
            }
            let mut out = Executor::new(Arc::new(InputSafety::default()));
            out.drag = Some(drag);
            if preempt {
                // Both pending phases already sent UP; preempt without restoring the cursor.
                out.stop_drag(CursorLockOwner::RightStick, None, false)
                    .unwrap();
            } else {
                assert!(out.interrupt_with(false, || {
                    io.down.set(false);
                    true
                }));
            }
            assert!(out.drag.is_none());
            assert!(out.deadline().is_none());
            assert!(!io.down.get());
        }
    }

    #[test]
    fn missed_anchor_after_rewarp_cannot_press_again() {
        let now = Instant::now();
        let io = Pointer::default();
        let mut drag = active_drag(&io, now);
        io.edge.set(true);
        drag.move_by(&io, Vector { x: 4., y: 0. }, now).unwrap();
        drag.advance(&io, &|| now + POLL_INTERVAL).unwrap();
        io.miss.set(true);
        assert!(matches!(
            drag.advance(&io, &|| now + Duration::from_millis(20)),
            Err(OutputError::PointerMiss)
        ));
        assert!(!io.down.get());
        assert_eq!(*io.events.borrow(), ["up", "warp"]);
    }
}
