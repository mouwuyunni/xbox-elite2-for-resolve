use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum RuntimeMode {
    #[default]
    Idle,
    Suspended,
    Anchor,
    Cursor,
    Calibrating,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum CursorLockOwner {
    #[default]
    None,
    #[serde(rename = "left_stick")]
    LeftStick,
    #[serde(rename = "right_stick")]
    RightStick,
    Trigger,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ActiveHint {
    pub key: String,
    pub label: String,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeState {
    #[serde(default)]
    pub is_virtual_mouse_down: bool,
    pub mode: RuntimeMode,
    pub is_resolve_focused: bool,
    pub controller_connected: bool,
    pub uipi_mismatch: bool,
    #[serde(default)]
    pub active_layout_id: String,
    #[serde(default)]
    pub active_layout_name: String,
    pub active_page_name: String,
    pub active_slot_id: String,
    pub active_slot_label: String,
    pub active_layer_id: Option<String>,
    pub active_layer_label: Option<String>,
    pub active_hints: Vec<ActiveHint>,
    pub cursor_lock_owner: CursorLockOwner,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TelemetryFrame {
    pub raw_lx: f64,
    pub raw_ly: f64,
    pub out_dx: f64,
    pub out_dy: f64,
    pub raw_rx: f64,
    pub raw_ry: f64,
    pub raw_lt: f64,
    pub raw_rt: f64,
    #[serde(default)]
    pub pressed_buttons: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CoordPickResult {
    pub target_id: String,
    pub rel_x: f64,
    pub rel_y: f64,
    pub client_width: u32,
    pub client_height: u32,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn serializes_runtime_and_event_payloads_as_specified() {
        let state = RuntimeState {
            mode: RuntimeMode::Anchor,
            is_resolve_focused: true,
            cursor_lock_owner: CursorLockOwner::LeftStick,
            ..RuntimeState::default()
        };
        assert_eq!(
            to_value(state).unwrap(),
            json!({
                "isVirtualMouseDown": false, "mode": "anchor", "isResolveFocused": true, "controllerConnected": false,
                "uipiMismatch": false, "activeLayoutId": "", "activeLayoutName": "", "activePageName": "", "activeSlotId": "",
                "activeSlotLabel": "", "activeLayerId": null, "activeLayerLabel": null,
                "activeHints": [], "cursorLockOwner": "left_stick"
            })
        );
        let mut legacy = to_value(RuntimeState::default()).unwrap();
        legacy.as_object_mut().unwrap().remove("isVirtualMouseDown");
        assert!(
            !serde_json::from_value::<RuntimeState>(legacy)
                .unwrap()
                .is_virtual_mouse_down
        );
        let frame = TelemetryFrame {
            raw_lx: 0.1,
            raw_ly: 0.2,
            out_dx: 3.0,
            out_dy: 4.0,
            raw_rx: 0.5,
            raw_ry: 0.6,
            raw_lt: 0.7,
            raw_rt: 0.8,
            pressed_buttons: vec!["LB".into(), "A".into()],
        };
        assert_eq!(
            to_value(&frame).unwrap(),
            json!({"rawLx": 0.1, "rawLy": 0.2, "outDx": 3.0, "outDy": 4.0,
                "rawRx": 0.5, "rawRy": 0.6, "rawLt": 0.7, "rawRt": 0.8,
                "pressedButtons": ["LB", "A"]})
        );
        let mut legacy = to_value(frame).unwrap();
        legacy.as_object_mut().unwrap().remove("pressedButtons");
        let restored: TelemetryFrame = serde_json::from_value(legacy).unwrap();
        assert_eq!(to_value(restored).unwrap()["pressedButtons"], json!([]));
        let pick = CoordPickResult {
            target_id: "primary_gamma".into(),
            rel_x: 0.25,
            rel_y: 0.5,
            client_width: 1920,
            client_height: 1080,
        };
        assert_eq!(
            to_value(pick).unwrap(),
            json!({"targetId": "primary_gamma", "relX": 0.25, "relY": 0.5,
                "clientWidth": 1920, "clientHeight": 1080})
        );
    }
}
