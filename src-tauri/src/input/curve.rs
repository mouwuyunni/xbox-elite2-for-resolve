use crate::state::profile::{CurveControlPoint, StickCurveConfig};

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub(crate) struct Vector {
    pub x: f64,
    pub y: f64,
}

impl Vector {
    pub(crate) const ZERO: Self = Self { x: 0.0, y: 0.0 };

    fn magnitude(self) -> f64 {
        self.x.hypot(self.y)
    }

    fn dot(self, other: Self) -> f64 {
        self.x * other.x + self.y * other.y
    }

    fn scale(self, factor: f64) -> Self {
        Self {
            x: self.x * factor,
            y: self.y * factor,
        }
    }

    fn bounded(self) -> Self {
        if !self.x.is_finite() || !self.y.is_finite() {
            return Self::ZERO;
        }
        let input = Self {
            x: self.x.clamp(-1.0, 1.0),
            y: self.y.clamp(-1.0, 1.0),
        };
        input.scale(1.0 / input.magnitude().max(1.0))
    }
}

/// Normalize the usable range radially, keeping direction and a circular deadzone.
pub(crate) fn normalize_deadzone(input: Vector, deadzone: f64) -> Vector {
    let input = input.bounded();
    let magnitude = input.magnitude();
    if magnitude <= deadzone || magnitude == 0.0 {
        return Vector::ZERO;
    }
    input.scale((magnitude - deadzone) / ((1.0 - deadzone) * magnitude))
}

// Fritsch-Carlson tangents on at most six knots, including the implicit endpoints.
fn interpolate(u: f64, points: &[CurveControlPoint]) -> f64 {
    let mut knots = [CurveControlPoint { x: 0.0, y: 0.0 }; 6];
    let last = points.len() + 1;
    knots[1..last].copy_from_slice(points);
    knots[last] = CurveControlPoint { x: 1.0, y: 1.0 };
    let mut slopes = [0.0; 5];
    let mut tangents = [0.0; 6];
    for i in 0..last {
        slopes[i] = (knots[i + 1].y - knots[i].y) / (knots[i + 1].x - knots[i].x);
    }
    tangents[0] = slopes[0];
    tangents[last] = slopes[last - 1];
    for i in 1..last {
        tangents[i] = (slopes[i - 1] + slopes[i]) * 0.5;
    }
    for (i, &slope) in slopes[..last].iter().enumerate() {
        if slope == 0.0 {
            tangents[i] = 0.0;
            tangents[i + 1] = 0.0;
        } else {
            let norm = tangents[i].hypot(tangents[i + 1]);
            if norm > 3.0 * slope {
                let factor = 3.0 * slope / norm;
                tangents[i] *= factor;
                tangents[i + 1] *= factor;
            }
        }
    }
    let i = knots[1..last].partition_point(|point| point.x < u);
    let (a, b) = (knots[i], knots[i + 1]);
    let width = b.x - a.x;
    let t = ((u - a.x) / width).clamp(0.0, 1.0);
    let v = 1.0 - t;
    (a.y * v * v * (1.0 + 2.0 * t)
        + b.y * t * t * (3.0 - 2.0 * t)
        + width * t * v * (v * tangents[i] - t * tangents[i + 1]))
        .clamp(a.y, b.y)
}

pub(crate) fn response_ratio(magnitude: f64, config: &StickCurveConfig) -> f64 {
    match config.control_points.as_deref() {
        None | Some([]) => magnitude.powf(config.exponent),
        Some(points) => interpolate(magnitude, points),
    }
}

pub(crate) fn curved_velocity(input: Vector, config: &StickCurveConfig, scale: f64) -> Vector {
    let normalized = normalize_deadzone(input, config.deadzone);
    let magnitude = normalized.magnitude();
    let max_speed = (config.max_speed_px_per_sec * scale).min(10_000.0);
    if let Some(points) = config.control_points.as_deref().filter(|p| !p.is_empty()) {
        if magnitude == 0.0 {
            return Vector::ZERO;
        }
        return normalized.scale(interpolate(magnitude, points) / magnitude * max_speed);
    }
    normalized.scale(magnitude.powf(config.exponent - 1.0) * max_speed)
}

pub(crate) fn displacement(velocity: Vector, elapsed_ms: u64) -> Vector {
    velocity.scale(elapsed_ms as f64 / 1000.0)
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct FilteredSample {
    pub input: Vector,
    pub end_drag: bool,
}

#[derive(Debug, Clone, Copy)]
struct DirectionWindow {
    direction: Vector,
    until_ms: u64,
}

const LARGE_DEFLECTION: f64 = 0.55;
const CENTER_RADIUS: f64 = 0.18;
const MAX_OVERSHOOT: f64 = 0.35;
const MIN_MAGNITUDE_DROP: f64 = 0.10;
const MIN_RETURN_PER_MS: f64 = 0.035;
const RETURN_TRACK_MS: u64 = 20;

/// Per-axis filter. Samples use a monotonic millisecond clock.
#[derive(Debug, Default)]
pub(crate) struct SnapbackFilter {
    previous: Option<(u64, Vector)>,
    returning: Option<DirectionWindow>,
    blocking: Option<DirectionWindow>,
}

impl SnapbackFilter {
    pub(crate) fn reset(&mut self) {
        *self = Self::default();
    }

    pub(crate) fn sample(&mut self, raw: Vector, now_ms: u64, window_ms: u64) -> FilteredSample {
        let input = raw.bounded();
        let raw_sample = FilteredSample {
            input,
            end_drag: false,
        };
        let previous = self.previous.replace((now_ms, input));
        if window_ms == 0 {
            self.returning = None;
            self.blocking = None;
            return raw_sample;
        }
        let magnitude = input.magnitude();
        if let Some(block) = self.blocking.take().filter(|block| now_ms < block.until_ms) {
            // A fresh push in the original direction can resume during the window.
            if magnitude <= CENTER_RADIUS || input.dot(block.direction) <= 0.0 {
                self.blocking = Some(block);
                return FilteredSample {
                    input: Vector::ZERO,
                    end_drag: false,
                };
            }
            self.blocking = Some(block);
            return raw_sample;
        }
        let Some((previous_ms, previous_input)) = previous else {
            return raw_sample;
        };
        let elapsed_ms = now_ms.saturating_sub(previous_ms);
        let previous_magnitude = previous_input.magnitude();
        let drop = previous_magnitude - magnitude;
        if (1..=RETURN_TRACK_MS).contains(&elapsed_ms)
            && previous_magnitude >= LARGE_DEFLECTION
            && drop >= MIN_MAGNITUDE_DROP
            && drop / elapsed_ms as f64 >= MIN_RETURN_PER_MS
        {
            self.returning = Some(DirectionWindow {
                direction: previous_input,
                until_ms: now_ms.saturating_add(RETURN_TRACK_MS),
            });
        }

        if let Some(returning) = self
            .returning
            .filter(|returning| now_ms < returning.until_ms)
        {
            let crossed = input.dot(returning.direction) < 0.0;
            if magnitude <= CENTER_RADIUS || (crossed && magnitude <= MAX_OVERSHOOT) {
                self.returning = None;
                self.blocking = Some(DirectionWindow {
                    direction: returning.direction,
                    until_ms: now_ms.saturating_add(window_ms),
                });
                return FilteredSample {
                    input: Vector::ZERO,
                    end_drag: true,
                };
            }
            if magnitude > previous_magnitude || crossed {
                self.returning = None;
            }
        } else {
            self.returning = None;
        }
        raw_sample
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn horizontal(x: f64) -> Vector {
        Vector { x, y: 0.0 }
    }

    fn assert_close(actual: f64, expected: f64) {
        assert!((actual - expected).abs() < 1e-10, "{actual} != {expected}");
    }

    #[test]
    fn custom_curve_interpolates_knots_without_overshoot_and_has_shared_tangents() {
        let points = [(0.02, 0.4), (0.70, 0.4), (0.72, 0.98), (0.98, 0.99)]
            .map(|(x, y)| CurveControlPoint { x, y });
        let mut previous = interpolate(0.0, &points);
        assert_eq!(previous, 0.0);
        for i in 1..=10000 {
            let y = interpolate(i as f64 / 10000.0, &points);
            assert!(y >= previous && y <= 1.0);
            previous = y;
        }
        assert_eq!(previous, 1.0);
        for p in points {
            assert_close(interpolate(p.x, &points), p.y);
            let h = 1e-7;
            let left = (p.y - interpolate(p.x - h, &points)) / h;
            let right = (interpolate(p.x + h, &points) - p.y) / h;
            assert!((left - right).abs() < 0.001);
        }
    }

    #[test]
    fn high_combined_scale_preserves_neutral_and_caps_speed() {
        let mut curve = StickCurveConfig {
            max_speed_px_per_sec: 10_000.,
            ..Default::default()
        };
        for points in [None, Some(vec![CurveControlPoint { x: 0.4, y: 0.7 }])] {
            curve.control_points = points;
            assert_eq!(
                curved_velocity(Vector::ZERO, &curve, 16f64.powi(17)),
                Vector::ZERO
            );
            assert_close(
                curved_velocity(horizontal(1.), &curve, 16f64.powi(17)).x,
                10_000.,
            );
        }
    }

    #[test]
    fn custom_velocity_preserves_direction_and_empty_curve_preserves_legacy_bits() {
        let input = Vector { x: 0.3, y: -0.4 };
        let mut curve = StickCurveConfig::default();
        let original = curved_velocity(input, &curve, 0.3);
        curve.control_points = Some(vec![]);
        assert_eq!(curved_velocity(input, &curve, 0.3), original);
        curve.control_points = Some(vec![CurveControlPoint {
            x: (0.5 - curve.deadzone) / (1.0 - curve.deadzone),
            y: 0.8,
        }]);
        let speed = curved_velocity(input, &curve, 0.3);
        assert_close(speed.x, 0.6 * 0.8 * 650.0 * 0.3);
        assert_close(speed.y, -0.8 * 0.8 * 650.0 * 0.3);
        assert_eq!(curved_velocity(Vector::ZERO, &curve, 1.0), Vector::ZERO);
    }

    #[test]
    fn radial_deadzone_remaps_remaining_range_and_preserves_direction() {
        assert_eq!(
            normalize_deadzone(Vector { x: 0.06, y: 0.08 }, 0.12),
            Vector::ZERO
        );
        assert_close(normalize_deadzone(horizontal(0.56), 0.12).x, 0.5);
        let diagonal = normalize_deadzone(Vector { x: -1.0, y: 1.0 }, 0.12);
        assert_close(diagonal.magnitude(), 1.0);
        assert_close(diagonal.x, -diagonal.y);
        assert_eq!(normalize_deadzone(horizontal(f64::NAN), 0.12), Vector::ZERO);
    }

    #[test]
    fn exponent_and_speed_calculate_fractional_pixel_displacement() {
        let config = StickCurveConfig::default();
        let half = curved_velocity(horizontal(-0.56), &config, 1.0);
        assert_close(half.x, -0.5_f64.powf(2.4) * 650.0);
        let full = curved_velocity(horizontal(1.0), &config, 0.30);
        assert_close(full.x, 195.0);
        assert_close(displacement(full, 4).x, 0.78);
        assert_eq!(curved_velocity(Vector::ZERO, &config, 1.0), Vector::ZERO);
    }

    #[test]
    fn fast_return_ends_drag_once_and_blocks_opposite_overshoot_for_45_ms() {
        let mut filter = SnapbackFilter::default();
        assert_eq!(filter.sample(horizontal(0.9), 0, 45).input, horizontal(0.9));
        assert!(!filter.sample(horizontal(0.5), 4, 45).end_drag);
        assert_eq!(
            filter.sample(horizontal(-0.24), 8, 45),
            FilteredSample {
                input: Vector::ZERO,
                end_drag: true,
            }
        );
        assert_eq!(
            filter.sample(horizontal(-0.35), 52, 45),
            FilteredSample {
                input: Vector::ZERO,
                end_drag: false,
            }
        );
        assert_eq!(
            filter.sample(horizontal(-0.35), 53, 45).input,
            horizontal(-0.35)
        );
    }

    #[test]
    fn filter_passes_slow_or_deliberate_reversals_and_can_be_disabled() {
        let mut filter = SnapbackFilter::default();
        filter.sample(horizontal(0.8), 0, 45);
        filter.sample(horizontal(0.4), 25, 45);
        assert_eq!(
            filter.sample(horizontal(-0.25), 50, 45).input,
            horizontal(-0.25)
        );
        filter.reset();
        filter.sample(horizontal(0.8), 0, 45);
        assert_eq!(
            filter.sample(horizontal(-0.8), 4, 45).input,
            horizontal(-0.8)
        );
        filter.reset();
        filter.sample(horizontal(0.8), 0, 0);
        assert_eq!(
            filter.sample(horizontal(-0.25), 4, 0).input,
            horizontal(-0.25)
        );
    }

    #[test]
    fn center_sample_stops_drag_before_a_rebound_is_seen() {
        let mut filter = SnapbackFilter::default();
        filter.sample(horizontal(0.8), 0, 45);
        assert!(filter.sample(horizontal(0.1), 4, 45).end_drag);
        assert_eq!(filter.sample(horizontal(-0.3), 8, 45).input, Vector::ZERO);
        assert_eq!(
            filter.sample(horizontal(0.6), 12, 45).input,
            horizontal(0.6)
        );
    }
}
