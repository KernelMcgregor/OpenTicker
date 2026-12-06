use std::num::NonZeroU32;
use std::time::Duration;

use wiremock::matchers::path;
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

fn plugin(hosts: &[&str], needs_key: bool) -> PluginManifest {
    PluginManifest {
        schema: None,
        id: "news".into(),
        name: "News".into(),
        module: "headlines".into(),
        provider: None,
        hosts: hosts.iter().map(|h| (*h).to_owned()).collect(),
        needs_key,
        refresh_ms: 600_000,
        min_refresh_ms: 300_000,
        config_schema: None,
        channel: None,
    }
}

fn http() -> HttpClient {
    HttpClient::with_timeout(Duration::from_secs(2))
        .unwrap()
        .with_budget("127.0.0.1", NonZeroU32::new(1000).unwrap())
}

#[test]
fn cases_are_checked() {
    let ok = parse_cases(r#"[{ "name": "top", "url": "https://a.example/" }]"#).unwrap();
    assert_eq!(ok[0].name, "top");
    for bad in [
        r#"[{ "name": "Top", "url": "u" }]"#,
        r#"[{ "name": "a", "url": "u" }, { "name": "a", "url": "v" }]"#,
        r#"[{ "name": "a", "url": "u", "ext": "exe" }]"#,
        r#"[{ "name": "a", "url": "u", "apiKey": "x" }]"#,
        r#"{ "name": "a" }"#,
    ] {
        assert!(parse_cases(bad).is_err(), "{bad}");
    }
}

#[test]
fn extensions_are_sniffed_or_taken_from_the_case() {
    let case = |ext: Option<&str>| Case {
        name: "a".into(),
        url: "u".into(),
        ext: ext.map(str::to_owned),
    };
    assert_eq!(extension(&case(None), b"  {\"a\":1}"), "json");
    assert_eq!(extension(&case(None), b"[1]"), "json");
    assert_eq!(
        extension(&case(None), b"<?xml version=\"1.0\"?><rss/>"),
        "xml"
    );
    assert_eq!(extension(&case(None), b"46201234"), "json");
    assert_eq!(extension(&case(None), b"hello"), "txt");
    assert_eq!(extension(&case(None), b"{ broken"), "txt");
    assert_eq!(extension(&case(Some("xml")), b"{}"), "xml");
}

#[test]
fn dates_are_civil() {
    assert_eq!(date(0), "1970-01-01");
    assert_eq!(date(20_427), "2025-12-05");
    assert_eq!(date(19_782), "2024-02-29");
    assert_eq!(date(-1), "1969-12-31");
    assert_eq!(today().len(), 10);
}

#[tokio::test]
async fn records_each_case_through_the_core_client() {
    let server = MockServer::start().await;
    Mock::given(path("/top"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"{"items":[]}"#))
        .mount(&server)
        .await;
    Mock::given(path("/feed"))
        .respond_with(ResponseTemplate::new(200).set_body_string("<rss/>"))
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let cases = parse_cases(&format!(
        r#"[{{ "name": "top", "url": "{0}/top" }}, {{ "name": "feed", "url": "{0}/feed" }}]"#,
        server.uri()
    ))
    .unwrap();
    let written = record(
        &plugin(&["127.0.0.1"], false),
        &cases,
        dir.path(),
        "2026-12-05",
        &http(),
    )
    .await
    .unwrap();
    let names: Vec<String> = written
        .iter()
        .map(|r| r.path.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, ["top-2026-12-05.json", "feed-2026-12-05.xml"]);
    assert_eq!(written[1].status, 200);
    assert_eq!(std::fs::read_to_string(&written[1].path).unwrap(), "<rss/>");

    // The same day again: never overwritten.
    let again = record(
        &plugin(&["127.0.0.1"], false),
        &cases,
        dir.path(),
        "2026-12-05",
        &http(),
    )
    .await
    .unwrap_err();
    assert!(again.0.contains("already exists"), "{again}");
}

#[tokio::test]
async fn records_error_bodies_with_their_status() {
    let server = MockServer::start().await;
    Mock::given(path("/missing"))
        .respond_with(ResponseTemplate::new(404).set_body_string(r#"{"error":"not found"}"#))
        .mount(&server)
        .await;
    Mock::given(path("/broken"))
        .respond_with(ResponseTemplate::new(503).set_body_string("<html>down</html>"))
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let cases = parse_cases(&format!(
        r#"[{{ "name": "missing", "url": "{0}/missing" }},
            {{ "name": "broken", "url": "{0}/broken", "ext": "txt" }}]"#,
        server.uri()
    ))
    .unwrap();
    let written = record(
        &plugin(&["127.0.0.1"], false),
        &cases,
        dir.path(),
        "2026-12-05",
        &http(),
    )
    .await
    .unwrap();
    assert_eq!(
        written.iter().map(|r| r.status).collect::<Vec<_>>(),
        [404, 503]
    );
    assert!(written[0].path.ends_with("missing-2026-12-05.json"));
    assert_eq!(
        std::fs::read_to_string(&written[1].path).unwrap(),
        "<html>down</html>"
    );
}

#[tokio::test]
async fn only_the_plugins_hosts_and_no_keys() {
    let dir = tempfile::tempdir().unwrap();
    let cases = parse_cases(r#"[{ "name": "x", "url": "http://127.0.0.1:1/x" }]"#).unwrap();
    let elsewhere = record(
        &plugin(&["a.example"], false),
        &cases,
        dir.path(),
        "d",
        &http(),
    )
    .await
    .unwrap_err();
    assert!(elsewhere.0.contains("not allowed"), "{elsewhere}");
    let keyed = record(
        &plugin(&["127.0.0.1"], true),
        &cases,
        dir.path(),
        "d",
        &http(),
    )
    .await
    .unwrap_err();
    assert!(keyed.0.contains("key"), "{keyed}");
    let offline = record(&plugin(&[], false), &cases, dir.path(), "d", &http())
        .await
        .unwrap_err();
    assert!(offline.0.contains("no hosts"), "{offline}");
    assert_eq!(
        std::fs::read_dir(dir.path()).unwrap().count(),
        0,
        "nothing written"
    );
}
