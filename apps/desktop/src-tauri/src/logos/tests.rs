use std::num::NonZeroU32;
use std::time::Instant;

use serde_json::json;
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

/// A synthetic PNG header claiming `width` × `height`: enough for the check, never a real logo.
fn png(width: u32, height: u32) -> Vec<u8> {
    let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
    b.extend_from_slice(&width.to_be_bytes());
    b.extend_from_slice(&height.to_be_bytes());
    b.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
    b
}

fn host(server: &MockServer) -> String {
    url::Url::parse(&server.uri())
        .unwrap()
        .host_str()
        .unwrap()
        .to_owned()
}

/// A store on an in-memory cache, with fast budgets, its worker running.
fn logos(server: &MockServer) -> (Arc<Logos>, Arc<Cache>, Arc<HttpClient>) {
    let fast = NonZeroU32::new(1000).unwrap();
    let http = Arc::new(
        HttpClient::with_timeout(Duration::from_secs(2))
            .unwrap()
            .with_budget(&host(server), fast)
            .with_image_budget(fast),
    );
    let cache = Arc::new(Cache::in_memory());
    let logos = Logos::new(Arc::clone(&http), Arc::clone(&cache));
    logos.start();
    (logos, cache, http)
}

/// Serves a synthetic PNG at `at`, expecting `times` requests (any number if `None`).
async fn serve_png(server: &MockServer, at: &str, times: impl Into<Option<u64>>) {
    let mock = Mock::given(method("GET")).and(path(at)).respond_with(
        ResponseTemplate::new(200)
            .insert_header("content-type", "image/png")
            .insert_header("etag", "\"v1\"")
            .set_body_bytes(png(64, 32)),
    );
    match times.into() {
        Some(times) => mock.expect(times).mount(server).await,
        None => mock.mount(server).await,
    }
}

fn game(home_logo: &str, away_logo: Option<&str>) -> TickerItem {
    let team = |abbr: &str, logo: Option<&str>| {
        let mut t = json!({ "id": abbr, "abbreviation": abbr, "name": abbr });
        if let Some(logo) = logo {
            t["logo"] = json!(logo);
        }
        t
    };
    serde_json::from_value(json!({
        "id": "g", "source": "scores", "updatedAt": 0, "kind": "game", "league": "nfl",
        "state": "pre", "startTime": "2026-12-06T18:00:00Z",
        "home": team("NYG", Some(home_logo)), "away": team("DAL", away_logo),
    }))
    .unwrap()
}

fn quote(logo: &str) -> TickerItem {
    serde_json::from_value(json!({
        "id": "q", "source": "stocks", "updatedAt": 0, "kind": "quote", "symbol": "AAPL",
        "price": 1.0, "change": 0.0, "changePct": 0.0, "marketState": "open", "logo": logo,
    }))
    .unwrap()
}

#[test]
fn check_url_refuses_other_schemes_and_relative_urls() {
    let hosts = ["a.espncdn.com"];
    for url in [
        "file:///etc/passwd",
        "data:image/png;base64,iVBORw0KGgo=",
        "javascript:alert(1)",
        "ftp://a.espncdn.com/logo.png",
        "/i/teamlogos/nfl/500/nyg.png",
        "//a.espncdn.com/i/teamlogos/nfl/500/nyg.png",
        "a.espncdn.com/logo.png",
        "aapl",
        "",
    ] {
        assert_eq!(check_url(url, &hosts), Err(UrlError::NotHttp), "{url}");
    }
}

#[test]
fn check_url_refuses_an_over_long_url() {
    let base = "https://a.espncdn.com/i/";
    let long = format!("{base}{}", "a".repeat(MAX_URL_LEN - base.len() + 1));
    assert_eq!(check_url(&long, &["a.espncdn.com"]), Err(UrlError::TooLong));
    let longest = &long[..MAX_URL_LEN];
    assert_eq!(check_url(longest, &["a.espncdn.com"]), Ok(()));
}

#[test]
fn check_url_refuses_undeclared_hosts_and_credentials() {
    let hosts = ["a.espncdn.com"];
    assert_eq!(
        check_url("https://evil.example/nyg.png", &hosts),
        Err(UrlError::HostNotAllowed("evil.example".into()))
    );
    // A declared host as a subdomain or user name of another isn't that host.
    assert_eq!(
        check_url("https://a.espncdn.com.evil.example/nyg.png", &hosts),
        Err(UrlError::HostNotAllowed(
            "a.espncdn.com.evil.example".into()
        ))
    );
    assert_eq!(
        check_url("https://a.espncdn.com@evil.example/nyg.png", &hosts),
        Err(UrlError::HostNotAllowed("evil.example".into()))
    );
    assert_eq!(
        check_url("https://user:pw@a.espncdn.com/nyg.png", &hosts),
        Err(UrlError::Credentials)
    );
    // No hosts declared: nothing is allowed.
    assert!(matches!(
        check_url("https://a.espncdn.com/nyg.png", &[]),
        Err(UrlError::HostNotAllowed(_))
    ));
    assert_eq!(check_url("HTTPS://A.ESPNCDN.COM/nyg.png", &hosts), Ok(()));
    assert_eq!(check_url("http://a.espncdn.com/nyg.png", &hosts), Ok(()));
}

#[test]
fn finds_the_logo_urls_of_games_and_quotes() {
    let items = [
        game("https://x/nyg.png", Some("https://x/dal.png")),
        quote("aapl"),
    ];
    let found: Vec<&str> = urls(&items).collect();
    assert_eq!(found, ["https://x/nyg.png", "https://x/dal.png", "aapl"]);
}

#[test]
fn frames_the_format_and_size_before_the_bytes() {
    let body = png(500, 300);
    let logo = Logo {
        info: image::check(&body).unwrap(),
        body: body.clone(),
    };
    let framed = logo.framed();
    assert_eq!(framed[0], 0);
    assert_eq!(framed[1..5], 500u32.to_be_bytes());
    assert_eq!(framed[5..9], 300u32.to_be_bytes());
    assert_eq!(framed[9..], body[..]);
}

#[tokio::test]
async fn fetches_a_logo_once_then_serves_it_from_the_cache() {
    let server = MockServer::start().await;
    serve_png(&server, "/nyg.png", 1).await;
    let (logos, cache, _) = logos(&server);
    let url = format!("{}/nyg.png", server.uri());
    let hosts = [host(&server)];
    let hosts = [hosts[0].as_str()];
    let logo = logos.get(&url, &hosts).await.unwrap();
    assert_eq!((logo.info.width, logo.info.height), (64, 32));
    assert_eq!(logos.get(&url, &hosts).await, Some(logo));
    let row = cache.logo(&url).unwrap();
    assert_eq!(row.etag.as_deref(), Some("\"v1\""));
}

#[tokio::test]
async fn never_fetches_a_refused_url() {
    let server = MockServer::start().await;
    serve_png(&server, "/nyg.png", 0).await;
    let (logos, _, _) = logos(&server);
    let url = format!("{}/nyg.png", server.uri());
    // The mock server's host isn't declared.
    assert_eq!(logos.get(&url, &["a.espncdn.com"]).await, None);
    logos.prefetch(&[game(&url, None)], &["a.espncdn.com"]);
    tokio::time::sleep(Duration::from_millis(100)).await;
}

#[tokio::test]
async fn revalidates_a_logo_over_30_days_old_and_serves_it_meanwhile() {
    let server = MockServer::start().await;
    Mock::given(path("/nyg.png"))
        .and(header("if-none-match", "\"v1\""))
        .respond_with(ResponseTemplate::new(304))
        .expect(1)
        .mount(&server)
        .await;
    let (logos, cache, _) = logos(&server);
    let url = format!("{}/nyg.png", server.uri());
    let old = now_ms() - REFRESH_MS - 1;
    cache.put_logo(
        &url,
        &CachedResponse {
            etag: Some("\"v1\"".into()),
            last_modified: None,
            body: png(64, 32),
            fetched_at: old,
        },
    );
    let hosts = [host(&server)];
    assert!(logos.get(&url, &[&hosts[0]]).await.is_some());
    // The 304 marks it fresh for another 30 days.
    let deadline = Instant::now() + Duration::from_secs(2);
    while cache.logo(&url).unwrap().fetched_at == old {
        assert!(Instant::now() < deadline, "never revalidated");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[tokio::test]
async fn a_failed_logo_is_not_retried_for_a_while() {
    let server = MockServer::start().await;
    Mock::given(path("/missing.png"))
        .respond_with(ResponseTemplate::new(404))
        .expect(1)
        .mount(&server)
        .await;
    let (logos, _, _) = logos(&server);
    let url = format!("{}/missing.png", server.uri());
    let hosts = [host(&server)];
    assert_eq!(logos.get(&url, &[&hosts[0]]).await, None);
    assert_eq!(logos.get(&url, &[&hosts[0]]).await, None);
    logos.prefetch(&[game(&url, None)], &[&hosts[0]]);
    tokio::time::sleep(Duration::from_millis(100)).await;
}

#[tokio::test]
async fn a_cached_copy_that_fails_the_image_check_is_refetched() {
    let server = MockServer::start().await;
    serve_png(&server, "/nyg.png", 1).await;
    let (logos, cache, _) = logos(&server);
    let url = format!("{}/nyg.png", server.uri());
    cache.put_logo(
        &url,
        &CachedResponse {
            etag: None,
            last_modified: None,
            body: png(20_000, 20_000),
            fetched_at: now_ms(),
        },
    );
    let hosts = [host(&server)];
    let logo = logos.get(&url, &[&hosts[0]]).await.unwrap();
    assert_eq!(logo.info.width, 64);
}

#[tokio::test]
async fn prefetches_the_logos_of_new_items_once() {
    let server = MockServer::start().await;
    serve_png(&server, "/nyg.png", 1).await;
    serve_png(&server, "/dal.png", 1).await;
    let (logos, cache, _) = logos(&server);
    let (nyg, dal) = (
        format!("{}/nyg.png", server.uri()),
        format!("{}/dal.png", server.uri()),
    );
    let hosts = [host(&server)];
    let items = [game(&nyg, Some(&dal)), quote("aapl")];
    // Twice, as two refreshes would: each logo is still fetched once.
    logos.prefetch(&items, &[&hosts[0]]);
    logos.prefetch(&items, &[&hosts[0]]);
    let deadline = Instant::now() + Duration::from_secs(2);
    while cache.logo(&nyg).is_none() || cache.logo(&dal).is_none() {
        assert!(Instant::now() < deadline, "never prefetched");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    // Known fresh now: another refresh queues nothing.
    logos.prefetch(&items, &[&hosts[0]]);
    assert!(logos.state().queue.is_empty());
}

#[tokio::test]
async fn logos_wait_for_data_requests_in_flight() {
    let server = MockServer::start().await;
    Mock::given(path("/scores"))
        .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_millis(300)))
        .mount(&server)
        .await;
    serve_png(&server, "/nyg.png", 1).await;
    let (logos, _, http) = logos(&server);
    let hosts = [host(&server)];
    let data = {
        let (http, url, hosts) = (
            Arc::clone(&http),
            format!("{}/scores", server.uri()),
            hosts.clone(),
        );
        tokio::spawn(async move { http.get(&url, &[&hosts[0]]).await.map(|_| Instant::now()) })
    };
    tokio::time::sleep(Duration::from_millis(50)).await;
    let url = format!("{}/nyg.png", server.uri());
    assert!(logos.get(&url, &[&hosts[0]]).await.is_some());
    let logo_done = Instant::now();
    let data_done = data.await.unwrap().unwrap();
    assert!(
        logo_done >= data_done,
        "the logo went before the data request"
    );
}

#[tokio::test]
async fn a_card_goes_ahead_of_prefetches() {
    let server = MockServer::start().await;
    for i in 0..5 {
        serve_png(&server, &format!("/{i}.png"), None).await;
    }
    serve_png(&server, "/card.png", 1).await;
    // Slow logos: 10 a second, so the queue is still busy when the card asks.
    let http = Arc::new(
        HttpClient::with_timeout(Duration::from_secs(2))
            .unwrap()
            .with_image_budget(NonZeroU32::new(10).unwrap()),
    );
    let logos = Logos::new(http, Arc::new(Cache::in_memory()));
    logos.start();
    let hosts = [host(&server)];
    let items: Vec<TickerItem> = (0..5)
        .map(|i| game(&format!("{}/{i}.png", server.uri()), None))
        .collect();
    logos.prefetch(&items, &[&hosts[0]]);
    let start = Instant::now();
    let card = format!("{}/card.png", server.uri());
    assert!(logos.get(&card, &[&hosts[0]]).await.is_some());
    // Behind at most the one prefetch already in flight, not all five.
    assert!(
        start.elapsed() < Duration::from_millis(350),
        "{:?}",
        start.elapsed()
    );
}
