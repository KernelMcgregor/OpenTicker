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

#[test]
fn update_saves_a_change_and_the_watcher_sees_nothing_new() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    let store = ConfigStore::load(path.clone(), defaults_now());
    let saved = store
        .update(|c| c.window.always_on_top = false)
        .expect("saved");
    assert!(!saved.window.always_on_top);
    let on_disk = Config::parse(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert!(!on_disk.window.always_on_top);
    // The watcher's reload finds the file matching what the app already has.
    assert_eq!(store.reload(), None);
    // No change, no write.
    assert_eq!(store.update(|c| c.window.always_on_top = false), None);
    assert!(!dir.path().join("config.json.tmp").exists());
}

#[test]
fn update_never_overwrites_an_invalid_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    std::fs::write(&path, r#"{ "dispaly": {} }"#).unwrap();
    let store = ConfigStore::load(path.clone(), defaults_now());
    assert_eq!(store.update(|c| c.window.click_through = true), None);
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        r#"{ "dispaly": {} }"#
    );

    // Fixed by hand: saving works again. Broken again later: saving stops again.
    std::fs::write(&path, "{}").unwrap();
    store.reload().expect("valid again");
    assert!(store.update(|c| c.window.click_through = true).is_some());
    std::fs::write(&path, "{ broken").unwrap();
    assert_eq!(store.reload(), None);
    assert_eq!(store.update(|c| c.window.click_through = false), None);
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ broken");
}

#[test]
fn update_refuses_an_invalid_change() {
    let dir = tempfile::tempdir().unwrap();
    let store = ConfigStore::load(dir.path().join("config.json"), defaults_now());
    assert_eq!(store.update(|c| c.display.speed = 0), None);
    assert_eq!(store.current().display.speed, defaults_now().display.speed);
}

#[test]
fn update_builds_on_the_file_as_it_is_now() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    let store = ConfigStore::load(path.clone(), defaults_now());
    // The user saves an edit; the watcher hasn't reloaded yet.
    std::fs::write(&path, r#"{ "display": { "speed": 90 } }"#).unwrap();
    let saved = store.update(|c| c.window.click_through = true).unwrap();
    assert_eq!(saved.display.speed, 90, "the user's edit is kept");
    assert!(saved.window.click_through);
    // The watcher's reload still applies the edit (and the toggle) to the running app.
    let applied = store.reload().expect("the pending edit is applied");
    assert_eq!(applied.display.speed, 90);
    // And a mistake saved just before a tray click is never overwritten.
    std::fs::write(&path, "{ oops").unwrap();
    assert_eq!(store.update(|c| c.window.click_through = false), None);
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ oops");
}

#[test]
fn defaults_have_offered_every_built_in_module() {
    let config = defaults_now();
    let ids: Vec<&str> = config.modules.iter().map(|m| m.plugin.as_str()).collect();
    assert_eq!(config.offered_modules, ids);
}

#[test]
fn a_new_built_in_module_is_added_to_an_existing_file_once() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    // A file from before headlines: clocks only, nothing offered yet.
    std::fs::write(
        &path,
        r#"{ "modules": [ { "plugin": "clocks", "enabled": true, "config": null } ] }"#,
    )
    .unwrap();
    let store = ConfigStore::load(path.clone(), defaults_now());
    let plugins = plugins::built_in();
    let added = store.offer_new_modules(&plugins).expect("headlines added");
    let headlines = added.module("rss-headlines").unwrap();
    assert!(headlines.enabled);
    assert_eq!(headlines.config["feeds"][0]["tag"], "TOP");
    // Clocks is left as the user had it.
    assert!(added.module("clocks").unwrap().config.is_null());
    assert_eq!(
        added.offered_modules,
        ["clocks", "rss-headlines", "espn-scores", "yahoo-stocks"]
    );
    assert_eq!(
        Config::parse(&std::fs::read_to_string(&path).unwrap()).unwrap(),
        added
    );

    // Deleted by the user afterwards: it stays deleted.
    let removed = store
        .update(|c| c.modules.retain(|m| m.plugin != "rss-headlines"))
        .unwrap();
    assert!(removed.module("rss-headlines").is_none());
    assert_eq!(store.offer_new_modules(&plugins), None);
    assert!(store.current().module("rss-headlines").is_none());
}

#[test]
fn offering_never_touches_an_invalid_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.json");
    std::fs::write(&path, r#"{ "display": { "speed": 0 } }"#).unwrap();
    let store = ConfigStore::load(path.clone(), defaults_now());
    assert_eq!(store.offer_new_modules(&plugins::built_in()), None);
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        r#"{ "display": { "speed": 0 } }"#
    );
}
