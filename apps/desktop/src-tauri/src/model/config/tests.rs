use serde_json::json;

use super::*;

/// The example under "The config file" in docs/spec.md, so the spec and the parser can't drift.
fn spec_example() -> String {
    let spec = include_str!("../../../../../../docs/spec.md");
    let section = &spec[spec.find("### The config file").expect("the section")..];
    // Line endings vary by checkout (CRLF on Windows): start after the fence's line, whatever ends it.
    let fence = section.find("```json").expect("a json block");
    let start = fence + section[fence..].find('\n').expect("a line after the fence") + 1;
    let end = start + section[start..].find("```").expect("its end");
    section[start..end].to_owned()
}

#[test]
fn the_spec_example_parses() {
    let config = Config::parse(&spec_example()).unwrap();
    assert!(config.modules.len() >= 2);
    assert_eq!(
        config.module("clocks").unwrap().config["zones"][1]["label"],
        "LONDON"
    );
    let headlines = config.module("rss-headlines").unwrap();
    assert_eq!(headlines.config["feeds"][1]["tag"], "BBC");
    assert!(config.modules.iter().any(|m| !m.fallback.is_empty()));
}

#[test]
fn a_partial_or_empty_file_fills_in_defaults() {
    assert_eq!(Config::parse("{}").unwrap(), Config::default());
    let config =
        Config::parse(r#"{ "display": { "speed": 80 }, "modules": [{ "plugin": "clocks" }] }"#)
            .unwrap();
    assert_eq!(config.display.speed, 80);
    assert_eq!(config.display.led_rows, 32);
    assert!(config.window.always_on_top);
    // As the ticker window starts in tauri.conf.json.
    assert!(config.window.all_spaces);
    assert!(!config.window.click_through);
    let clocks = config.module("clocks").unwrap();
    assert!(
        clocks.enabled,
        "a listed module is on unless it says otherwise"
    );
    assert_eq!(clocks.config, serde_json::Value::Null);
}

#[test]
fn defaults_are_the_full_color_board() {
    // ADR 0017: 32 rows, full RGB, flat square dots with a 22% gap, unlit at 5%, 32 LEDs a second.
    let display = Config::default().display;
    assert_eq!(display.led_rows, 32);
    assert_eq!(display.speed, 32);
    assert_eq!(display.led.color, LedColor::Rgb);
    assert_eq!(display.led.dot, Dot::Square);
    assert_eq!(display.led.gap, 0.22);
    assert_eq!(display.led.unlit, 0.05);
    assert_eq!(display.led.glow, 0.0);
    assert_eq!(display.led.brightness, 1.0);
}

#[test]
fn every_board_height_parses() {
    for rows in [8, 16, 32, 64] {
        let config = Config::parse(&json!({ "display": { "ledRows": rows } }).to_string()).unwrap();
        assert_eq!(config.display.led_rows, rows);
    }
}

#[test]
fn rejects_bad_configs_with_a_reason() {
    let cases = [
        ("a typo", json!({ "dispaly": {} }), "dispaly"),
        ("a nested typo", json!({ "display": { "sped": 1 } }), "sped"),
        (
            "an unknown style",
            json!({ "display": { "style": "neon" } }),
            "neon",
        ),
        ("speed zero", json!({ "display": { "speed": 0 } }), "speed"),
        (
            "speed too high",
            json!({ "display": { "speed": 401 } }),
            "speed",
        ),
        (
            "too few rows",
            json!({ "display": { "ledRows": 4 } }),
            "ledRows",
        ),
        (
            "rows the renderer can't draw",
            json!({ "display": { "ledRows": 24 } }),
            "ledRows",
        ),
        (
            "too many rows",
            json!({ "display": { "ledRows": 128 } }),
            "ledRows",
        ),
        (
            "glow over 1",
            json!({ "display": { "led": { "glow": 1.5 } } }),
            "glow",
        ),
        (
            "negative unlit",
            json!({ "display": { "led": { "unlit": -0.1 } } }),
            "unlit",
        ),
        (
            "a bad preset",
            json!({ "window": { "preset": "middle" } }),
            "middle",
        ),
        (
            "a bad plugin id",
            json!({ "modules": [{ "plugin": "Clocks" }] }),
            "Clocks",
        ),
        (
            "a module without a plugin",
            json!({ "modules": [{ "enabled": true }] }),
            "plugin",
        ),
        (
            "a duplicate module",
            json!({ "modules": [{ "plugin": "clocks" }, { "plugin": "clocks" }] }),
            "twice",
        ),
        (
            "an empty profile",
            json!({ "profiles": { "active": " " } }),
            "profiles",
        ),
        (
            "a key in the config",
            json!({ "modules": [{ "plugin": "x", "apiKey": "s" }] }),
            "apiKey",
        ),
    ];
    for (what, json, mentions) in cases {
        let err = Config::parse(&json.to_string()).expect_err(what);
        assert!(err.to_string().contains(mentions), "{what}: {err}");
    }
}

#[test]
fn round_trips_through_json() {
    let mut config = Config::default();
    config.modules.push(ModuleConfig {
        plugin: "clocks".into(),
        enabled: false,
        provider: None,
        fallback: Vec::new(),
        config: json!({ "zones": [] }),
    });
    let json = serde_json::to_string_pretty(&config).unwrap();
    assert_eq!(Config::parse(&json).unwrap(), config);
}

#[test]
fn refresh_speed_defaults_to_normal_and_rejects_others() {
    assert_eq!(
        Config::parse("{}").unwrap().refresh_speed,
        RefreshSpeed::Normal
    );
    for (name, speed) in [
        ("live", RefreshSpeed::Live),
        ("normal", RefreshSpeed::Normal),
        ("saver", RefreshSpeed::Saver),
    ] {
        let config = Config::parse(&json!({ "refreshSpeed": name }).to_string()).unwrap();
        assert_eq!(config.refresh_speed, speed);
        assert_eq!(serde_json::to_value(speed).unwrap(), json!(name));
    }
    assert!(Config::parse(&json!({ "refreshSpeed": "fast" }).to_string()).is_err());
}

/// Writes the config's JSON Schema next to the ts-rs output, for editors.
#[test]
fn export_bindings_config_schema() {
    let dir = std::path::PathBuf::from(
        std::env::var("TS_RS_EXPORT_DIR").expect("TS_RS_EXPORT_DIR is set in .cargo/config.toml"),
    );
    std::fs::create_dir_all(&dir).unwrap();
    let schema = schemars::schema_for!(Config);
    let json = serde_json::to_string_pretty(&schema).unwrap();
    std::fs::write(dir.join("config.schema.json"), json + "\n").unwrap();
}
