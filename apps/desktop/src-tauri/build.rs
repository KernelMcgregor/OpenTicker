fn main() {
    // The app's own commands, so capabilities can grant them per window: only the ticker page
    // runs the plugin host (ADR 0014).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "ticker_paused",
            "items_snapshot",
            "display_config",
            "channels",
            "plugin_http",
            "plugin_result",
            "plugin_host_ready",
            "open_item",
            "logo",
        ]),
    ))
    .expect("failed to run tauri-build");
}
