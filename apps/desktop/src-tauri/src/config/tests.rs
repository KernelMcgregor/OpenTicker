use std::sync::mpsc;
use std::time::Duration;

use super::*;
use crate::plugins;

fn defaults_now() -> Config {
    defaults(&plugins::built_in())
}

#[test]
fn defaults_turn_every_built_in_plugin_on() {
    let config = defaults_now();
    let clocks = config.module("clocks").unwrap();
    assert!(clocks.enabled);
    assert_eq!(clocks.config["zones"][0]["label"], "NYC");
    assert!(config.validate().is_ok());
}

#[test]
fn a_missing_file_is_written_with_the_defaults() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("sub/config.json");
    let store = ConfigStore::load(path.clone(), defaults_now());
    assert_eq!(store.current(), defaults_now());
    let written = std::fs::read_to_string(&path).unwrap();
    assert_eq!(Config::parse(&written).unwrap(), defaults_now());
    assert!(written.contains("\n  "), "pretty-printed for people");
}

#[test]
fn an_invalid_file_is_left_alone_and_the_last_good_config_kept() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    std::fs::write(&path, r#"{ "display": { "speed": 0 } }"#).unwrap();
    let store = ConfigStore::load(path.clone(), defaults_now());
    assert_eq!(store.current(), defaults_now());
    // Never overwritten: the user's text is still there to fix.
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        r#"{ "display": { "speed": 0 } }"#
    );

    std::fs::write(&path, r#"{ "display": { "speed": 80 } }"#).unwrap();
    let fixed = store.reload().unwrap();
    assert_eq!(fixed.display.speed, 80);
    std::fs::write(&path, "{ not json").unwrap();
    assert_eq!(store.reload(), None);
    assert_eq!(
        store.current().display.speed,
        80,
        "the last good config stays"
    );
}

#[test]
fn reload_reports_only_real_changes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    let store = ConfigStore::load(path.clone(), defaults_now());
    // Same content, reformatted.
    let same = serde_json::to_string(&defaults_now()).unwrap();
    std::fs::write(&path, same).unwrap();
    assert_eq!(store.reload(), None);
}

#[test]
fn changes_to_the_file_are_seen_once_it_settles() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    std::fs::write(&path, "{}").unwrap();
    let (tx, rx) = mpsc::channel();
    let _watcher = watch(&path, move || {
        let _ = tx.send(());
    })
    .unwrap();
    // Some platforms report the watch starting; let that pass.
    std::thread::sleep(Duration::from_millis(200));
    while rx.try_recv().is_ok() {}

    // A burst of writes, like an editor saving.
    for speed in [50, 60, 70] {
        std::fs::write(&path, format!(r#"{{ "display": {{ "speed": {speed} }} }}"#)).unwrap();
        std::thread::sleep(Duration::from_millis(20));
    }
    rx.recv_timeout(Duration::from_secs(5))
        .expect("a change is reported");
    assert!(
        rx.recv_timeout(DEBOUNCE * 2).is_err(),
        "a burst is reported once"
    );
    // Another file in the folder is ignored.
    std::fs::write(dir.path().join("other.json"), "{}").unwrap();
    assert!(rx.recv_timeout(DEBOUNCE * 3).is_err());
}
