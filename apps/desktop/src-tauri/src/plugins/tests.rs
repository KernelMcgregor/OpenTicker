use std::collections::HashMap;
use std::num::NonZeroU32;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::json;
use tokio::sync::mpsc;
use wiremock::matchers::path;
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::contract::{
    AuthHeader, FetchFailure, FetchRequest, FetchedItems, HttpAuth, HttpErrorKind, PluginResult,
    ReadAs,
};
use super::validate::{MAX_ITEMS, MAX_STRING};
use super::*;
use crate::scheduler::{Source, SourceError};

/// A manifest built directly, so tests can declare the mock server's address (which a real
/// `plugin.json` may not).
fn plugin(id: &str, hosts: &[&str]) -> Arc<PluginManifest> {
    Arc::new(PluginManifest {
        schema: None,
        id: id.into(),
        name: id.into(),
        module: "test".into(),
        provider: None,
        hosts: hosts.iter().map(|h| (*h).to_owned()).collect(),
        needs_key: false,
        refresh_ms: 60_000,
        min_refresh_ms: 10_000,
        config_schema: None,
        channel: None,
    })
}

/// A bridge whose fetch requests go to the returned channel, as they'd go to the worker.
fn bridge(server: Option<&MockServer>) -> (Arc<Bridge>, mpsc::UnboundedReceiver<FetchRequest>) {
    let mut http = crate::net::HttpClient::with_timeout(Duration::from_secs(2)).unwrap();
    if server.is_some() {
        http = http.with_budget("127.0.0.1", NonZeroU32::new(1000).unwrap());
    }
    let (tx, rx) = mpsc::unbounded_channel();
    let tx = Mutex::new(tx);
    let dispatch: Dispatch = Arc::new(move |request| {
        let _ = tx.lock().unwrap().send(request);
    });
    (Bridge::new(Arc::new(http), dispatch), rx)
}

fn clock(id: &str) -> serde_json::Value {
    json!({ "id": id, "source": "whoever", "updatedAt": 1, "kind": "clock",
            "label": "ROME", "tz": "Europe/Rome", "hour12": false })
}

fn items(values: Vec<serde_json::Value>, next: Option<f64>) -> PluginResult {
    PluginResult::Items(FetchedItems {
        items: values,
        next_refresh_ms: next,
    })
}

#[test]
fn loads_the_built_in_plugins() {
    let ids: Vec<String> = built_in().iter().map(|p| p.id.clone()).collect();
    assert_eq!(
        ids,
        ["clocks", "rss-headlines", "espn-scores", "yahoo-stocks"]
    );
}

#[tokio::test]
async fn a_refresh_runs_the_plugin_in_the_worker_and_returns_its_items() {
    let (bridge, mut requests) = bridge(None);
    let source = WorkerSource::new(
        plugin("clocks", &[]),
        json!({ "zones": [] }),
        Arc::clone(&bridge),
    );
    assert_eq!(
        (source.id(), source.interval(), source.min_interval()),
        ("clocks", Duration::from_secs(60), Duration::from_secs(10))
    );
    let refresh = tokio::spawn(async move { source.refresh().await });

    let request = requests.recv().await.unwrap();
    assert_eq!(request.plugin, "clocks");
    assert_eq!(request.config, json!({ "zones": [] }));
    assert_eq!(request.request_id.len(), 32);
    bridge
        .result(&request.request_id, items(vec![clock("a")], Some(20_000.0)))
        .unwrap();

    let refreshed = refresh.await.unwrap().unwrap();
    assert_eq!(refreshed.items.len(), 1);
    // The plugin can't claim another source.
    assert_eq!(refreshed.items[0].source, "clocks");
    assert_eq!(refreshed.next, Some(Duration::from_secs(20)));
    // Finished: the id no longer works.
    assert!(
        bridge
            .result(&request.request_id, items(vec![], None))
            .is_err()
    );
}

#[tokio::test]
async fn next_refresh_is_clamped_to_the_manifest_minimum() {
    let (bridge, mut requests) = bridge(None);
    let source = WorkerSource::new(plugin("p", &[]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let request = requests.recv().await.unwrap();
    bridge
        .result(&request.request_id, items(vec![], Some(5.0)))
        .unwrap();
    assert_eq!(
        refresh.await.unwrap().unwrap().next,
        Some(Duration::from_secs(10))
    );

    for bad in [f64::NAN, f64::INFINITY, -1.0, 0.0] {
        let source = WorkerSource::new(plugin("p", &[]), json!({}), Arc::clone(&bridge));
        let refresh = tokio::spawn(async move { source.refresh().await });
        let request = requests.recv().await.unwrap();
        bridge
            .result(&request.request_id, items(vec![], Some(bad)))
            .unwrap();
        assert_eq!(refresh.await.unwrap().unwrap().next, None, "{bad}");
    }
}

#[tokio::test]
async fn a_plugin_error_becomes_a_source_error() {
    let (bridge, mut requests) = bridge(None);
    for (failure, expected) in [
        (
            FetchFailure {
                message: "slow down".into(),
                kind: Some(HttpErrorKind::RateLimited),
                retry_after_ms: Some(30_000),
            },
            SourceError::RateLimited {
                retry_after: Some(Duration::from_secs(30)),
            },
        ),
        (
            FetchFailure {
                message: "x".repeat(1000),
                kind: None,
                retry_after_ms: None,
            },
            SourceError::Failed("x".repeat(200)),
        ),
    ] {
        let source = WorkerSource::new(plugin("p", &[]), json!({}), Arc::clone(&bridge));
        let refresh = tokio::spawn(async move { source.refresh().await });
        let request = requests.recv().await.unwrap();
        bridge
            .result(&request.request_id, PluginResult::Error(failure))
            .unwrap();
        assert_eq!(refresh.await.unwrap().unwrap_err(), expected);
    }
}

#[tokio::test(start_paused = true)]
async fn a_silent_worker_times_out_and_its_id_expires() {
    let (bridge, mut requests) = bridge(None);
    let source = WorkerSource::new(plugin("p", &[]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let request = requests.recv().await.unwrap();
    let err = refresh.await.unwrap().unwrap_err();
    assert!(
        matches!(err, SourceError::Failed(ref m) if m.contains("didn't answer")),
        "{err:?}"
    );
    assert!(
        bridge
            .result(&request.request_id, items(vec![], None))
            .is_err()
    );
    let http = bridge
        .http(
            &request.request_id,
            "https://a.example/",
            ReadAs::Json,
            None,
        )
        .await
        .unwrap_err();
    assert_eq!(http.kind, HttpErrorKind::NotAllowed);
}

#[tokio::test]
async fn a_cancelled_refresh_forgets_its_id() {
    let (bridge, mut requests) = bridge(None);
    let source = WorkerSource::new(plugin("p", &[]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let request = requests.recv().await.unwrap();
    refresh.abort();
    let _ = refresh.await;
    assert!(
        bridge
            .result(&request.request_id, items(vec![], None))
            .is_err()
    );
}

#[tokio::test]
async fn http_reaches_only_the_requesting_plugins_hosts() {
    let server = MockServer::start().await;
    Mock::given(path("/data"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"{"n":1}"#))
        .mount(&server)
        .await;
    let url = format!("{}/data", server.uri());
    let (bridge, mut requests) = bridge(Some(&server));

    // Two plugins fetching at once: one may reach the server, the other may not.
    let allowed = WorkerSource::new(
        plugin("allowed", &["127.0.0.1"]),
        json!({}),
        Arc::clone(&bridge),
    );
    let other = WorkerSource::new(
        plugin("other", &["b.example"]),
        json!({}),
        Arc::clone(&bridge),
    );
    let a = tokio::spawn(async move { allowed.refresh().await });
    let o = tokio::spawn(async move { other.refresh().await });
    let mut ids = HashMap::new();
    for _ in 0..2 {
        let request = requests.recv().await.unwrap();
        ids.insert(request.plugin, request.request_id);
    }

    let json = bridge
        .http(&ids["allowed"], &url, ReadAs::Json, None)
        .await
        .unwrap();
    assert_eq!(json, json!({ "n": 1 }));
    let text = bridge
        .http(&ids["allowed"], &url, ReadAs::Text, None)
        .await
        .unwrap();
    assert_eq!(text, json!(r#"{"n":1}"#));

    // The other plugin's id doesn't carry the first one's hosts.
    let err = bridge
        .http(&ids["other"], &url, ReadAs::Json, None)
        .await
        .unwrap_err();
    assert_eq!(err.kind, HttpErrorKind::NotAllowed);
    assert!(!err.message.contains("/data"), "no URLs in errors: {err:?}");
    // Nor does a made-up one.
    let err = bridge
        .http("0123456789abcdef0123456789abcdef", &url, ReadAs::Json, None)
        .await
        .unwrap_err();
    assert_eq!(err.kind, HttpErrorKind::NotAllowed);

    for id in ids.values() {
        bridge.result(id, items(vec![], None)).unwrap();
    }
    a.await.unwrap().unwrap();
    o.await.unwrap().unwrap();
}

#[tokio::test]
async fn http_parses_feeds_in_the_core() {
    let server = MockServer::start().await;
    Mock::given(path("/rss"))
        .respond_with(ResponseTemplate::new(200).set_body_string(
            r#"<rss version="2.0"><channel><title>T</title>
               <item><title>&lt;b&gt;Hi&lt;/b&gt;</title><link>https://a.example/1</link>
               <guid>1</guid></item></channel></rss>"#,
        ))
        .mount(&server)
        .await;
    Mock::given(path("/json"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"{"n":1}"#))
        .mount(&server)
        .await;
    let (bridge, mut requests) = bridge(Some(&server));
    let source = WorkerSource::new(
        plugin("news", &["127.0.0.1"]),
        json!({}),
        Arc::clone(&bridge),
    );
    let run = tokio::spawn(async move { source.refresh().await });
    let id = requests.recv().await.unwrap().request_id;

    let feed = bridge
        .http(&id, &format!("{}/rss", server.uri()), ReadAs::Feed, None)
        .await
        .unwrap();
    assert_eq!(
        feed,
        json!({ "title": "T", "entries": [{ "id": "1", "title": "Hi", "link": "https://a.example/1" }] })
    );
    let err = bridge
        .http(&id, &format!("{}/json", server.uri()), ReadAs::Feed, None)
        .await
        .unwrap_err();
    assert_eq!(err.kind, HttpErrorKind::InvalidResponse);

    bridge.result(&id, items(vec![], None)).unwrap();
    run.await.unwrap().unwrap();
}

#[tokio::test]
async fn http_maps_failures_to_the_sdk_error_kinds() {
    let server = MockServer::start().await;
    Mock::given(path("/html"))
        .respond_with(ResponseTemplate::new(200).set_body_string("<html>"))
        .mount(&server)
        .await;
    Mock::given(path("/busy"))
        .respond_with(ResponseTemplate::new(429).insert_header("retry-after", "7"))
        .mount(&server)
        .await;
    Mock::given(path("/down"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    let (bridge, mut requests) = bridge(Some(&server));
    let source = WorkerSource::new(plugin("p", &["127.0.0.1"]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let id = requests.recv().await.unwrap().request_id;
    let base = server.uri();
    let get = |p: &str| {
        let (bridge, id, url) = (Arc::clone(&bridge), id.clone(), format!("{base}{p}"));
        async move { bridge.http(&id, &url, ReadAs::Json, None).await }
    };

    assert_eq!(
        get("/html").await.unwrap_err().kind,
        HttpErrorKind::InvalidResponse
    );
    let busy = get("/busy").await.unwrap_err();
    assert_eq!(
        (busy.kind, busy.status, busy.retry_after_ms),
        (HttpErrorKind::RateLimited, Some(429), Some(7_000))
    );
    let down = get("/down").await.unwrap_err();
    assert_eq!((down.kind, down.status), (HttpErrorKind::Status, Some(503)));
    let ftp = bridge
        .http(&id, "ftp://127.0.0.1/x", ReadAs::Text, None)
        .await
        .unwrap_err();
    assert_eq!(ftp.kind, HttpErrorKind::NotAllowed);

    bridge.result(&id, items(vec![], None)).unwrap();
    refresh.await.unwrap().unwrap();
}

#[tokio::test]
async fn keys_are_refused_until_injection_exists() {
    let (bridge, mut requests) = bridge(None);
    let source = WorkerSource::new(plugin("p", &["a.example"]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let id = requests.recv().await.unwrap().request_id;
    let auth = HttpAuth::Header(AuthHeader {
        secret: "apiKey".into(),
        header: "X-Api-Key".into(),
    });
    let err = bridge
        .http(&id, "https://a.example/", ReadAs::Json, Some(auth))
        .await
        .unwrap_err();
    assert_eq!(err.kind, HttpErrorKind::NotAllowed);
    bridge.result(&id, items(vec![], None)).unwrap();
    refresh.await.unwrap().unwrap();
}

#[test]
fn auth_takes_a_header_or_a_query_never_both() {
    let parse = |v: serde_json::Value| serde_json::from_value::<HttpAuth>(v);
    assert!(matches!(
        parse(json!({ "secret": "k", "header": "X-Key" })),
        Ok(HttpAuth::Header(_))
    ));
    assert!(matches!(
        parse(json!({ "secret": "k", "query": "token" })),
        Ok(HttpAuth::Query(_))
    ));
    assert!(parse(json!({ "secret": "k", "header": "X-Key", "query": "token" })).is_err());
    assert!(parse(json!({ "secret": "k" })).is_err());
}

#[test]
fn invalid_items_are_dropped_one_by_one() {
    let kept = validate::items(
        "p",
        vec![
            clock("good"),
            json!({ "id": "unknown", "updatedAt": 1, "kind": "hologram" }),
            json!({ "id": "missing-fields", "kind": "clock" }),
            json!("not an object"),
            clock("also-good"),
        ],
    );
    let ids: Vec<&str> = kept.iter().map(|i| i.id.as_str()).collect();
    assert_eq!(ids, ["good", "also-good"]);
}

#[test]
fn item_strings_urls_and_counts_are_capped() {
    let mut long = clock("long");
    long["label"] = json!("é".repeat(MAX_STRING + 50));
    let mut js = clock("js");
    js["url"] = json!("javascript:alert(1)");
    let mut web = clock("web");
    web["url"] = json!("https://example.com/story");
    let kept = validate::items("p", vec![long, js, web]);
    let crate::model::item::ItemContent::Clock(first) = &kept[0].content else {
        panic!("a clock");
    };
    assert_eq!(first.label.chars().count(), MAX_STRING);
    assert_eq!(kept[1].url, None);
    assert_eq!(kept[2].url.as_deref(), Some("https://example.com/story"));

    let many = (0..MAX_ITEMS + 20).map(|i| clock(&i.to_string())).collect();
    assert_eq!(validate::items("p", many).len(), MAX_ITEMS);
}

#[test]
fn every_plugin_with_a_manifest_is_built_in() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../plugins");
    let mut on_disk: Vec<String> = std::fs::read_dir(root)
        .unwrap()
        .filter_map(Result::ok)
        .filter(|dir| dir.path().join("plugin.json").exists())
        .map(|dir| dir.file_name().to_string_lossy().into_owned())
        .collect();
    on_disk.sort();
    let mut built: Vec<String> = built_in().iter().map(|p| p.id.clone()).collect();
    built.sort();
    assert_eq!(built, on_disk, "add new plugins to BUILT_IN");
}

#[test]
fn nested_strings_are_capped_and_cleaned_too() {
    let game = json!({
        "id": "g", "updatedAt": 1, "kind": "game", "league": "NFL", "state": "pre",
        "startTime": "2026-12-05T18:00:00Z",
        "home": { "id": "h", "abbreviation": "NYG", "name": "x".repeat(MAX_STRING + 10) },
        "away": { "id": "a", "abbreviation": "DAL", "name": "Dallas\n\u{202E}Cowboys" }
    });
    let kept = validate::items("p", vec![game]);
    let crate::model::item::ItemContent::Game(game) = &kept[0].content else {
        panic!("a game");
    };
    assert_eq!(game.home.name.chars().count(), MAX_STRING);
    assert_eq!(game.away.name, "Dallas  Cowboys");
}

#[test]
fn long_urls_are_dropped_never_truncated() {
    let mut long = clock("long");
    long["url"] = json!(format!(
        "https://example.com/{}",
        "a".repeat(validate::MAX_URL)
    ));
    let mut ok = clock("ok");
    let url = format!("https://example.com/{}", "a".repeat(1000));
    ok["url"] = json!(url);
    let mut not_text = clock("not-text");
    not_text["url"] = json!(42);
    let kept = validate::items("p", vec![long, ok, not_text]);
    assert_eq!(kept[0].url, None);
    assert_eq!(kept[1].url.as_deref(), Some(url.as_str()));
    assert_eq!(kept[2].url, None);
}

#[test]
fn logo_urls_are_kept_whole_or_dropped_never_truncated() {
    use crate::model::item::ItemContent;
    let fits = format!("https://example.com/{}", "a".repeat(600 - 20));
    let long = format!("https://example.com/{}", "a".repeat(3000 - 20));
    let game = |id: &str, home: &str, away: &str| {
        json!({
            "id": id, "updatedAt": 1, "kind": "game", "league": "NFL", "state": "pre",
            "startTime": "2026-12-05T18:00:00Z",
            "home": { "id": "h", "abbreviation": "NYG", "name": "Giants", "logo": home },
            "away": { "id": "a", "abbreviation": "DAL", "name": "Cowboys", "logo": away }
        })
    };
    let quote = |id: &str, logo: &str| {
        json!({ "id": id, "updatedAt": 1, "kind": "quote", "symbol": "AAPL", "price": 1.0,
                "change": 0.0, "changePct": 0.0, "marketState": "open", "logo": logo })
    };
    let kept = validate::items(
        "p",
        vec![
            game("g1", &fits, &long),
            game("g2", "javascript:alert(1)", &fits),
            quote("q-fits", &fits),
            quote("q-long", &long),
            quote("q-js", "javascript:alert(1)"),
            quote("q-key", "aapl"),
        ],
    );
    let logos: Vec<(Option<&str>, Option<&str>)> = kept
        .iter()
        .map(|item| match &item.content {
            ItemContent::Game(g) => (g.home.logo.as_deref(), g.away.logo.as_deref()),
            ItemContent::Quote(q) => (q.logo.as_deref(), None),
            _ => panic!("a game or a quote"),
        })
        .collect();
    assert_eq!(fits.chars().count(), 600);
    assert_eq!(
        logos,
        [
            (Some(fits.as_str()), None),
            (None, Some(fits.as_str())),
            (Some(fits.as_str()), None),
            (None, None),
            (None, None),
            (Some("aapl"), None),
        ]
    );
}

#[test]
fn priority_group_and_ids_are_kept_in_bounds() {
    let mut loud = clock("loud");
    loud["priority"] = json!(i32::MAX);
    loud["group"] = json!("G".repeat(100));
    let mut quiet = clock("quiet");
    quiet["priority"] = json!(i32::MIN);
    let kept = validate::items(
        "p",
        vec![loud, quiet, clock("loud"), clock(""), clock("  ")],
    );
    let ids: Vec<&str> = kept.iter().map(|i| i.id.as_str()).collect();
    assert_eq!(ids, ["loud", "quiet"], "empty and repeated ids dropped");
    assert_eq!(kept[0].priority, Some(validate::PRIORITY_RANGE.1));
    assert_eq!(kept[1].priority, Some(validate::PRIORITY_RANGE.0));
    assert_eq!(
        kept[0].group.as_deref().map(|g| g.chars().count()),
        Some(validate::MAX_GROUP)
    );
}

#[tokio::test]
async fn one_fetch_may_make_only_so_many_requests() {
    let server = MockServer::start().await;
    Mock::given(path("/n"))
        .respond_with(ResponseTemplate::new(200).set_body_string("1"))
        .mount(&server)
        .await;
    let (bridge, mut requests) = bridge(Some(&server));
    let source = WorkerSource::new(plugin("p", &["127.0.0.1"]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let id = requests.recv().await.unwrap().request_id;
    let url = format!("{}/n", server.uri());
    for _ in 0..bridge::MAX_HTTP_CALLS {
        bridge.http(&id, &url, ReadAs::Json, None).await.unwrap();
    }
    let err = bridge
        .http(&id, &url, ReadAs::Json, None)
        .await
        .unwrap_err();
    assert_eq!(err.kind, HttpErrorKind::NotAllowed);
    bridge.result(&id, items(vec![], None)).unwrap();
    refresh.await.unwrap().unwrap();
}

#[tokio::test]
async fn a_call_that_outlives_its_fetch_gets_nothing() {
    let server = MockServer::start().await;
    Mock::given(path("/slow"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_string("1")
                .set_delay(Duration::from_millis(300)),
        )
        .mount(&server)
        .await;
    let (bridge, mut requests) = bridge(Some(&server));
    let source = WorkerSource::new(plugin("p", &["127.0.0.1"]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let id = requests.recv().await.unwrap().request_id;
    let call = {
        let (bridge, id, url) = (
            Arc::clone(&bridge),
            id.clone(),
            format!("{}/slow", server.uri()),
        );
        tokio::spawn(async move { bridge.http(&id, &url, ReadAs::Json, None).await })
    };
    tokio::time::sleep(Duration::from_millis(50)).await;
    bridge.result(&id, items(vec![], None)).unwrap();
    refresh.await.unwrap().unwrap();
    assert_eq!(
        call.await.unwrap().unwrap_err().kind,
        HttpErrorKind::NotAllowed
    );
}

#[tokio::test]
async fn too_large_and_unreachable_map_to_their_kinds() {
    let server = MockServer::start().await;
    Mock::given(path("/huge"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![b'a'; 6 * 1024 * 1024]))
        .mount(&server)
        .await;
    let (bridge, mut requests) = bridge(Some(&server));
    let source = WorkerSource::new(plugin("p", &["127.0.0.1"]), json!({}), Arc::clone(&bridge));
    let refresh = tokio::spawn(async move { source.refresh().await });
    let id = requests.recv().await.unwrap().request_id;
    let huge = bridge
        .http(&id, &format!("{}/huge", server.uri()), ReadAs::Text, None)
        .await
        .unwrap_err();
    assert_eq!(huge.kind, HttpErrorKind::TooLarge);
    // Nothing listens on port 1.
    let down = bridge
        .http(&id, "http://127.0.0.1:1/", ReadAs::Text, None)
        .await
        .unwrap_err();
    assert_eq!(down.kind, HttpErrorKind::Network);
    assert!(
        !down.message.contains("127.0.0.1:1"),
        "no URLs in errors: {down:?}"
    );
    bridge.result(&id, items(vec![], None)).unwrap();
    refresh.await.unwrap().unwrap();
}

#[test]
fn an_unknown_kind_from_a_plugin_becomes_text() {
    let kept = validate::items(
        "p",
        vec![
            clock("a"),
            json!({ "id": "f", "updatedAt": 1, "kind": "hologram", "title": "From the future" }),
        ],
    );
    assert_eq!(kept.len(), 2);
    let crate::model::item::ItemContent::Text(text) = &kept[1].content else {
        panic!("text");
    };
    assert_eq!(text.text, "From the future");
    assert_eq!(kept[1].source, "p");
}
