use super::*;
use crate::model::item::{ClockItem, ItemContent};
use rusqlite::params;

fn clock(id: &str) -> TickerItem {
    TickerItem {
        id: id.into(),
        source: "clocks".into(),
        group: None,
        priority: None,
        url: None,
        updated_at: 1,
        content: ItemContent::Clock(ClockItem {
            label: "ROME".into(),
            tz: "Europe/Rome".into(),
            hour12: false,
            seconds: None,
        }),
    }
}

fn response(body: &str, at: i64) -> CachedResponse {
    CachedResponse {
        etag: Some("\"v1\"".into()),
        last_modified: None,
        body: body.as_bytes().to_vec(),
        fetched_at: at,
    }
}

#[test]
fn round_trips_responses_and_items() {
    let cache = Cache::in_memory();
    assert_eq!(cache.response("https://x/feed"), None);
    cache.put_response("https://x/feed", &response("hello", 10));
    assert_eq!(
        cache.response("https://x/feed"),
        Some(response("hello", 10))
    );
    cache.put_response("https://x/feed", &response("again", 20));
    assert_eq!(cache.response("https://x/feed").unwrap().body, b"again");
    cache.forget_response("https://x/feed");
    assert_eq!(cache.response("https://x/feed"), None);

    cache.put_items("clocks", &[clock("a"), clock("b")], 30);
    let got = cache.items("clocks").unwrap();
    assert_eq!((got.items.len(), got.fetched_at), (2, 30));
    assert_eq!(cache.all_items().len(), 1);
}

#[test]
fn survives_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    {
        let cache = Cache::open(&path);
        cache.put_items("clocks", &[clock("a")], 5);
        cache.put_response("https://x/a", &response("body", 5));
    }
    let reopened = Cache::open(&path);
    assert_eq!(reopened.items("clocks").unwrap().items, vec![clock("a")]);
    assert_eq!(reopened.response("https://x/a").unwrap().body, b"body");
}

#[test]
fn replaces_a_corrupt_file_instead_of_failing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    std::fs::write(&path, b"this is not a database").unwrap();
    let cache = Cache::open(&path);
    cache.put_items("clocks", &[clock("a")], 1);
    assert!(cache.items("clocks").is_some());
    // The bad file is kept aside, not deleted.
    let kept = std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(Result::ok)
        .any(|e| e.file_name().to_string_lossy().contains(".bad-"));
    assert!(kept);
}

#[test]
fn replaces_a_cache_from_a_newer_version() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    {
        let conn = Connection::open(&path).unwrap();
        conn.pragma_update(None, "user_version", 99).unwrap();
    }
    let cache = Cache::open(&path);
    cache.put_items("clocks", &[clock("a")], 1);
    assert!(cache.items("clocks").is_some());
}

#[test]
fn keeps_only_the_most_recent_responses() {
    let cache = Cache::in_memory();
    for i in 0..(MAX_RESPONSES + 10) {
        cache.put_response(&format!("https://x/{i}"), &response("b", i));
    }
    assert_eq!(cache.response("https://x/0"), None);
    assert!(
        cache
            .response(&format!("https://x/{}", MAX_RESPONSES + 9))
            .is_some()
    );
}

#[test]
fn reads_cached_items_one_by_one() {
    let cache = Cache::in_memory();
    // Written by a newer version: a kind this one doesn't know, a broken item, and a good one.
    let json = serde_json::json!([
        { "id": "h", "source": "s", "updatedAt": 1, "kind": "hologram", "title": "Future" },
        { "id": "b", "kind": "clock" },
        { "id": "c", "source": "s", "updatedAt": 1, "kind": "clock", "label": "ROME",
          "tz": "Europe/Rome", "hour12": false }
    ]);
    cache
        .conn()
        .execute(
            "INSERT INTO items (source, items, fetched_at) VALUES ('s', ?1, 1)",
            params![json.to_string()],
        )
        .unwrap();
    let items = cache.items("s").unwrap().items;
    let ids: Vec<&str> = items.iter().map(|i| i.id.as_str()).collect();
    assert_eq!(ids, ["h", "c"]);
    assert!(matches!(items[0].content, ItemContent::Text(_)));
    assert_eq!(cache.all_items().len(), 1);
    // Nothing readable: no cache (an empty list stays an empty list).
    cache.put_items("empty", &[], 1);
    assert_eq!(cache.items("empty").unwrap().items, []);
    cache
        .conn()
        .execute(
            "INSERT INTO items (source, items, fetched_at) VALUES ('broken', '[{\"id\":\"b\"}]', 1)",
            [],
        )
        .unwrap();
    assert_eq!(cache.items("broken"), None);
    // Not JSON at all: nothing.
    cache
        .conn()
        .execute(
            "INSERT INTO items (source, items, fetched_at) VALUES ('x', 'nope', 1)",
            [],
        )
        .unwrap();
    assert_eq!(cache.items("x"), None);
}

#[test]
fn never_writes_a_url_or_its_key_to_disk() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    {
        let cache = Cache::open(&path);
        cache.put_response("https://api.example/q?apikey=SECRET123", &response("ok", 1));
        assert!(
            cache
                .response("https://api.example/q?apikey=SECRET123")
                .is_some()
        );
    }
    for entry in std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(Result::ok)
    {
        let bytes = std::fs::read(entry.path()).unwrap();
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains("SECRET123"), "{:?}", entry.file_name());
        assert!(!text.contains("api.example"), "{:?}", entry.file_name());
    }
}

#[test]
fn a_new_cache_never_pairs_with_the_old_wal() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    std::fs::write(&path, b"not a database").unwrap();
    std::fs::write(dir.path().join("cache.sqlite-wal"), b"old wal").unwrap();
    std::fs::write(dir.path().join("cache.sqlite-shm"), b"old shm").unwrap();
    let cache = Cache::open(&path);
    cache.put_items("clocks", &[clock("a")], 1);
    assert!(cache.items("clocks").is_some());
    let names: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(Result::ok)
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    assert!(
        names.iter().any(|n| n.starts_with("cache.sqlite.bad-")),
        "{names:?}"
    );
    // Moved aside with the bad file, or discarded by SQLite: either way not the new WAL.
    for side in ["cache.sqlite-wal", "cache.sqlite-shm"] {
        let bytes = std::fs::read(dir.path().join(side)).unwrap_or_default();
        assert!(
            !String::from_utf8_lossy(&bytes).starts_with("old"),
            "{side}"
        );
    }
}

#[test]
fn a_touched_response_survives_trimming() {
    let cache = Cache::in_memory();
    cache.put_response("https://x/busy", &response("b", 0));
    for i in 1..MAX_RESPONSES {
        cache.put_response(&format!("https://x/{i}"), &response("b", i));
    }
    // A 304 confirmed it just now, so it's the newest, not the oldest.
    cache.touch_response("https://x/busy", 1_000_000);
    cache.put_response("https://x/one-more", &response("b", MAX_RESPONSES));
    assert!(cache.response("https://x/busy").is_some());
    assert_eq!(cache.response("https://x/1"), None);
}

#[test]
fn replaces_a_file_with_tables_but_no_version() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    rusqlite::Connection::open(&path)
        .unwrap()
        .execute_batch("CREATE TABLE responses (x INTEGER);")
        .unwrap();
    let cache = Cache::open(&path);
    cache.put_items("clocks", &[clock("a")], 1);
    assert!(cache.items("clocks").is_some());
    drop(cache);
    // On disk, not the in-memory fallback.
    assert!(Cache::open(&path).items("clocks").is_some());
}

#[test]
fn round_trips_logos_apart_from_responses() {
    let cache = Cache::in_memory();
    cache.put_logo("https://x/logo.png", &response("png", 1));
    assert_eq!(cache.logo("https://x/logo.png"), Some(response("png", 1)));
    // Logos and responses are separate stores: one never crowds out the other.
    assert_eq!(cache.response("https://x/logo.png"), None);
    cache.touch_logo("https://x/logo.png", 9);
    assert_eq!(cache.logo("https://x/logo.png").unwrap().fetched_at, 9);
}

#[test]
fn keeps_only_the_most_recent_logos() {
    let cache = Cache::in_memory();
    for i in 0..(MAX_LOGOS + 3) {
        cache.put_logo(&format!("https://x/{i}.png"), &response("b", i));
    }
    assert_eq!(cache.logo("https://x/0.png"), None);
    assert!(
        cache
            .logo(&format!("https://x/{}.png", MAX_LOGOS + 2))
            .is_some()
    );
}

#[test]
fn upgrades_a_version_1_cache_in_place() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    {
        // Version 1's schema, with an item in it.
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE responses (url TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL,
               etag TEXT, last_modified TEXT, body BLOB NOT NULL);
             CREATE INDEX responses_fetched_at ON responses (fetched_at);
             CREATE TABLE items (source TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL,
               items TEXT NOT NULL);
             PRAGMA user_version = 1;",
        )
        .unwrap();
        let items = serde_json::to_string(&[clock("a")]).unwrap();
        conn.execute(
            "INSERT INTO items VALUES ('clocks', 1, ?1)",
            rusqlite::params![items],
        )
        .unwrap();
    }
    let cache = Cache::open(&path);
    assert_eq!(cache.items("clocks").unwrap().items, vec![clock("a")]);
    cache.put_logo("https://x/logo.png", &response("png", 1));
    assert!(cache.logo("https://x/logo.png").is_some());
    let conn = Connection::open(&path).unwrap();
    let version: i64 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert_eq!(version, SCHEMA_VERSION);
}
