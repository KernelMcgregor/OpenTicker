/// Label of the ticker window, as declared in `tauri.conf.json`.
pub const TICKER_WINDOW: &str = "ticker";
/// Label of the settings window, as declared in `tauri.conf.json`.
pub const SETTINGS_WINDOW: &str = "settings";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Open Ticker");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_declares_ticker_and_settings_windows() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let labels: Vec<&str> = conf["app"]["windows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|w| w["label"].as_str().unwrap())
            .collect();
        assert_eq!(labels, [TICKER_WINDOW, SETTINGS_WINDOW]);
    }
}
