fn main() {
    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("app.manifest"));
    println!("cargo:rerun-if-changed=app.manifest");
    let manifest = tauri_build::AppManifest::new().commands(&[
        "get_runtime_state",
        "get_profile",
        "save_profile",
        "reset_default_profile",
        "set_suspended",
        "start_coord_pick",
        "cancel_coord_pick",
        "set_telemetry_enabled",
        "restart_as_admin",
        "check_for_updates",
        "open_external_url",
        "install_update",
        "open_logs_dir",
        "export_diagnostics",
    ]);
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .windows_attributes(windows)
            .app_manifest(manifest),
    )
    .expect("failed to prepare the Tauri app");
}
