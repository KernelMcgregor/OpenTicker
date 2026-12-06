use std::path::PathBuf;

use super::*;

/// A valid manifest, as JSON, with `change` applied to it.
fn manifest(change: impl FnOnce(&mut serde_json::Value)) -> String {
    let mut json = serde_json::json!({
        "id": "yahoo-stocks",
        "name": "Stocks (Yahoo Finance)",
        "module": "stocks",
        "provider": "yahoo",
        "hosts": ["query1.finance.yahoo.com", "query2.finance.yahoo.com"],
        "needsKey": false,
        "refreshMs": 30000,
        "minRefreshMs": 15000,
        "configSchema": { "type": "object" }
    });
    change(&mut json);
    json.to_string()
}

#[test]
fn parses_a_valid_manifest() {
    let parsed = PluginManifest::parse(&manifest(|_| {})).unwrap();
    assert_eq!(parsed.id, "yahoo-stocks");
    assert_eq!(parsed.provider.as_deref(), Some("yahoo"));
    assert_eq!((parsed.refresh_ms, parsed.min_refresh_ms), (30_000, 15_000));
    // Optional fields may be left out.
    let bare = manifest(|m| {
        let m = m.as_object_mut().unwrap();
        m.remove("provider");
        m.remove("configSchema");
    });
    assert!(PluginManifest::parse(&bare).is_ok());
    // A channel label (ADR 0019).
    let labeled = manifest(|m| {
        m["channel"] = serde_json::json!({ "label": "STOCKS", "short": "MKT", "color": "#28E65A" })
    });
    let parsed = PluginManifest::parse(&labeled).unwrap();
    assert_eq!(
        parsed.channel,
        Some(ChannelLabel {
            label: "STOCKS".into(),
            short: "MKT".into(),
            color: "#28E65A".into(),
            groups: None,
        })
    );
    // A label per group: one channel per league (ADR 0032).
    let grouped = manifest(|m| {
        m["channel"] = serde_json::json!({
            "label": "SCORES", "short": "SCOR", "color": "#F0F0F5",
            "groups": [{ "group": "NCAAF", "label": "NCAAF", "short": "CFB", "color": "#FFD600" }]
        })
    });
    let parsed = PluginManifest::parse(&grouped).unwrap();
    assert_eq!(
        parsed.channel.and_then(|c| c.groups),
        Some(vec![GroupLabel {
            group: "NCAAF".into(),
            label: "NCAAF".into(),
            short: "CFB".into(),
            color: "#FFD600".into(),
        }])
    );
}

#[test]
fn every_plugin_in_the_repo_has_a_valid_manifest() {
    let plugins = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../plugins");
    let mut checked = 0;
    for dir in std::fs::read_dir(&plugins).unwrap().filter_map(Result::ok) {
        let path = dir.path().join("plugin.json");
        if !path.exists() {
            continue; // Not built yet: only a README.
        }
        let json = std::fs::read_to_string(&path).unwrap();
        let parsed =
            PluginManifest::parse(&json).unwrap_or_else(|err| panic!("{}: {err}", path.display()));
        assert_eq!(
            parsed.id,
            dir.file_name().to_string_lossy(),
            "{}: the id must match the folder",
            path.display()
        );
        checked += 1;
    }
    assert!(
        checked >= 1,
        "no plugin.json found under {}",
        plugins.display()
    );
}

#[test]
fn rejects_malformed_manifests() {
    use serde_json::json;
    let cases: Vec<(&str, String)> = vec![
        ("not JSON", "{".into()),
        (
            "a missing field",
            manifest(|m| {
                m.as_object_mut().unwrap().remove("hosts");
            }),
        ),
        (
            "an unknown field",
            manifest(|m| m["fetchUrl"] = json!("https://evil.example")),
        ),
        (
            "an id with capitals",
            manifest(|m| m["id"] = json!("Yahoo")),
        ),
        (
            "an id with a slash",
            manifest(|m| m["id"] = json!("yahoo/stocks")),
        ),
        (
            "an id with a double hyphen",
            manifest(|m| m["id"] = json!("yahoo--stocks")),
        ),
        ("an empty name", manifest(|m| m["name"] = json!(""))),
        ("a bad module", manifest(|m| m["module"] = json!("Stocks!"))),
        (
            "a host with a scheme",
            manifest(|m| m["hosts"] = json!(["https://query1.finance.yahoo.com"])),
        ),
        (
            "a host with a port",
            manifest(|m| m["hosts"] = json!(["query1.finance.yahoo.com:443"])),
        ),
        (
            "a host with a path",
            manifest(|m| m["hosts"] = json!(["query1.finance.yahoo.com/v8"])),
        ),
        (
            "a wildcard host",
            manifest(|m| m["hosts"] = json!(["*.yahoo.com"])),
        ),
        (
            "a bare name",
            manifest(|m| m["hosts"] = json!(["localhost"])),
        ),
        (
            "an IP address",
            manifest(|m| m["hosts"] = json!(["127.0.0.1"])),
        ),
        (
            "an IPv4 address in hex",
            manifest(|m| m["hosts"] = json!(["127.0.0.0x1"])),
        ),
        (
            "a hex top-level label",
            manifest(|m| m["hosts"] = json!(["a.0x7f"])),
        ),
        (
            "a trailing dot",
            manifest(|m| m["hosts"] = json!(["a.example."])),
        ),
        (
            "an IPv6 address",
            manifest(|m| m["hosts"] = json!(["[::1]"])),
        ),
        (
            "a name with a newline",
            manifest(|m| m["name"] = json!("Stocks\nEvil")),
        ),
        ("a blank name", manifest(|m| m["name"] = json!("   "))),
        (
            "an uppercase host",
            manifest(|m| m["hosts"] = json!(["Query1.Finance.Yahoo.com"])),
        ),
        (
            "a duplicate host",
            manifest(|m| m["hosts"] = json!(["a.example", "a.example"])),
        ),
        (
            "too many hosts",
            manifest(|m| {
                m["hosts"] = json!((0..17).map(|i| format!("h{i}.example")).collect::<Vec<_>>())
            }),
        ),
        (
            "a minimum under a second",
            manifest(|m| m["minRefreshMs"] = json!(500)),
        ),
        (
            "a usual interval under the minimum",
            manifest(|m| m["refreshMs"] = json!(10000)),
        ),
        (
            "a usual interval over a day",
            manifest(|m| m["refreshMs"] = json!(90_000_000)),
        ),
        (
            "a negative interval",
            manifest(|m| m["refreshMs"] = json!(-1)),
        ),
        (
            "a config schema that isn't an object",
            manifest(|m| m["configSchema"] = json!(true)),
        ),
        (
            "a channel label in lowercase",
            manifest(|m| {
                m["channel"] = json!({ "label": "Stocks", "short": "MKT", "color": "#28E65A" })
            }),
        ),
        (
            "a channel label too long for the side label",
            manifest(|m| {
                m["channel"] = json!({ "label": "MARKETPLACE", "short": "MKT", "color": "#28E65A" })
            }),
        ),
        (
            "a short name over 4 letters",
            manifest(|m| {
                m["channel"] = json!({ "label": "STOCKS", "short": "STOCK", "color": "#28E65A" })
            }),
        ),
        (
            "a blank channel label",
            manifest(|m| {
                m["channel"] = json!({ "label": "  ", "short": "MKT", "color": "#28E65A" })
            }),
        ),
        (
            "a channel color that isn't #rrggbb",
            manifest(|m| {
                m["channel"] = json!({ "label": "STOCKS", "short": "MKT", "color": "green" })
            }),
        ),
        (
            "a channel with an unknown field",
            manifest(|m| {
                m["channel"] =
                    json!({ "label": "STOCKS", "short": "MKT", "color": "#28E65A", "html": "<b>" })
            }),
        ),
        (
            "a group label too long for the side label",
            manifest(|m| {
                m["channel"] = json!({ "label": "SCORES", "short": "SCOR", "color": "#F0F0F5",
                    "groups": [{ "group": "NCAAF", "label": "NCAA FOOTBALL", "short": "CFB", "color": "#FFD600" }] })
            }),
        ),
        (
            "a group color that isn't #rrggbb",
            manifest(|m| {
                m["channel"] = json!({ "label": "SCORES", "short": "SCOR", "color": "#F0F0F5",
                    "groups": [{ "group": "NFL", "label": "NFL", "short": "NFL", "color": "red" }] })
            }),
        ),
        (
            "an empty group",
            manifest(|m| {
                m["channel"] = json!({ "label": "SCORES", "short": "SCOR", "color": "#F0F0F5",
                    "groups": [{ "group": "", "label": "NFL", "short": "NFL", "color": "#FF463C" }] })
            }),
        ),
        (
            "a group listed twice",
            manifest(|m| {
                let nfl =
                    json!({ "group": "NFL", "label": "NFL", "short": "NFL", "color": "#FF463C" });
                m["channel"] = json!({ "label": "SCORES", "short": "SCOR", "color": "#F0F0F5",
                    "groups": [nfl.clone(), nfl] })
            }),
        ),
        (
            "too many groups",
            manifest(|m| {
                let groups: Vec<_> = (0..=MAX_GROUPS)
                    .map(|i| json!({ "group": format!("G{i}"), "label": "G", "short": "G", "color": "#FF463C" }))
                    .collect();
                m["channel"] = json!({ "label": "SCORES", "short": "SCOR", "color": "#F0F0F5", "groups": groups })
            }),
        ),
        (
            "a group with an unknown field",
            manifest(|m| {
                m["channel"] = json!({ "label": "SCORES", "short": "SCOR", "color": "#F0F0F5",
                    "groups": [{ "group": "NFL", "label": "NFL", "short": "NFL", "color": "#FF463C", "html": "<b>" }] })
            }),
        ),
    ];
    for (what, json) in cases {
        assert!(PluginManifest::parse(&json).is_err(), "accepted {what}");
    }
}

#[test]
fn errors_say_what_is_wrong() {
    let err = PluginManifest::parse(&manifest(|m| {
        m["hosts"] = serde_json::json!(["*.yahoo.com"])
    }))
    .unwrap_err();
    assert!(err.to_string().contains("*.yahoo.com"), "{err}");
}

#[test]
fn allows_only_declared_hosts() {
    let parsed = PluginManifest::parse(&manifest(|_| {})).unwrap();
    assert!(parsed.allows_host("query1.finance.yahoo.com"));
    assert!(parsed.allows_host("QUERY1.finance.yahoo.com"));
    assert!(!parsed.allows_host("finance.yahoo.com"));
    assert!(!parsed.allows_host("query1.finance.yahoo.com.evil.example"));
}

#[test]
fn the_schema_matches_the_rust_limits() {
    let schema = serde_json::to_value(schemars::schema_for!(PluginManifest)).unwrap();
    let props = &schema["properties"];
    assert_eq!(props["hosts"]["maxItems"], MAX_HOSTS);
    for field in ["refreshMs", "minRefreshMs"] {
        assert_eq!(props[field]["minimum"], MIN_REFRESH_MS, "{field}");
        assert_eq!(props[field]["maximum"], MAX_REFRESH_MS, "{field}");
    }
    // The schema's host pattern agrees with the Rust check.
    let pattern = props["hosts"]["items"]["pattern"].as_str().unwrap();
    assert!(pattern.contains("[a-z]("), "{pattern}");
}

/// Writes the manifest's JSON Schema next to the ts-rs output, for editors and plugin authors.
#[test]
fn export_bindings_plugin_manifest_schema() {
    let dir = PathBuf::from(
        std::env::var("TS_RS_EXPORT_DIR").expect("TS_RS_EXPORT_DIR is set in .cargo/config.toml"),
    );
    std::fs::create_dir_all(&dir).unwrap();
    let schema = schemars::schema_for!(PluginManifest);
    let json = serde_json::to_string_pretty(&schema).unwrap();
    std::fs::write(dir.join("plugin-manifest.schema.json"), json + "\n").unwrap();
}
