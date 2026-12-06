use std::io::Write;
use std::time::{Duration, Instant};

use wiremock::matchers::{header, header_exists, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use std::num::NonZeroU32;

use super::*;

/// The mock server's host (127.0.0.1), as a plugin would declare it.
fn host(server: &MockServer) -> String {
    Url::parse(&server.uri())
        .unwrap()
        .host_str()
        .unwrap()
        .to_owned()
}

/// A client whose budget for the mock server is generous, so tests run fast.
fn client(server: &MockServer) -> HttpClient {
    HttpClient::with_timeout(Duration::from_secs(2))
        .unwrap()
        .with_budget(&host(server), FAST)
}

/// A budget high enough not to slow tests down.
const FAST: NonZeroU32 = NonZeroU32::new(1000).unwrap();

#[tokio::test]
async fn sends_the_user_agent_and_returns_the_body() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/feed"))
        .and(header("user-agent", USER_AGENT))
        .respond_with(ResponseTemplate::new(200).set_body_string("hello"))
        .mount(&server)
        .await;
    let fetched = client(&server)
        .get(&format!("{}/feed", server.uri()), &[&host(&server)])
        .await
        .unwrap();
    assert_eq!(fetched.body, b"hello");
    assert!(!fetched.not_modified);
}

#[tokio::test]
async fn decodes_gzip() {
    let server = MockServer::start().await;
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    gz.write_all(b"compressed").unwrap();
    Mock::given(path("/gz"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-encoding", "gzip")
                .set_body_bytes(gz.finish().unwrap()),
        )
        .mount(&server)
        .await;
    let fetched = client(&server)
        .get(&format!("{}/gz", server.uri()), &[&host(&server)])
        .await
        .unwrap();
    assert_eq!(fetched.body, b"compressed");
}

#[tokio::test]
async fn reuses_the_etag_and_returns_the_remembered_body_on_304() {
    let server = MockServer::start().await;
    Mock::given(path("/news"))
        .and(header("if-none-match", "\"v1\""))
        .respond_with(ResponseTemplate::new(304))
        .mount(&server)
        .await;
    Mock::given(path("/news"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("etag", "\"v1\"")
                .set_body_string("first"),
        )
        .mount(&server)
        .await;
    let c = client(&server);
    let url = format!("{}/news", server.uri());
    let first = c.get(&url, &[&host(&server)]).await.unwrap();
    let second = c.get(&url, &[&host(&server)]).await.unwrap();
    assert_eq!(
        (first.body.as_slice(), first.not_modified),
        (&b"first"[..], false)
    );
    assert_eq!(
        (second.body.as_slice(), second.not_modified),
        (&b"first"[..], true)
    );
}

#[tokio::test]
async fn sends_if_modified_since_from_last_modified() {
    let server = MockServer::start().await;
    let stamp = "Sat, 05 Dec 2026 12:00:00 GMT";
    Mock::given(path("/rss"))
        // Matched on presence: the mock's header matcher splits values on commas, as in dates.
        .and(header_exists("if-modified-since"))
        .respond_with(ResponseTemplate::new(304))
        .mount(&server)
        .await;
    Mock::given(path("/rss"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("last-modified", stamp)
                .set_body_string("<rss/>"),
        )
        .mount(&server)
        .await;
    let c = client(&server);
    let url = format!("{}/rss", server.uri());
    c.get(&url, &[&host(&server)]).await.unwrap();
    assert!(c.get(&url, &[&host(&server)]).await.unwrap().not_modified);
}

#[tokio::test]
async fn reports_429_with_retry_after_and_5xx_as_back_off() {
    let server = MockServer::start().await;
    Mock::given(path("/busy"))
        .respond_with(ResponseTemplate::new(429).insert_header("retry-after", "30"))
        .mount(&server)
        .await;
    Mock::given(path("/down"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    Mock::given(path("/gone"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    let c = client(&server);
    let h = host(&server);
    let busy = c
        .get(&format!("{}/busy", server.uri()), &[&h])
        .await
        .unwrap_err();
    assert_eq!(
        busy,
        NetError::RateLimited {
            retry_after: Some(Duration::from_secs(30))
        }
    );
    assert!(busy.should_back_off());
    let down = c
        .get(&format!("{}/down", server.uri()), &[&h])
        .await
        .unwrap_err();
    assert_eq!(down, NetError::Status(503));
    assert!(down.should_back_off());
    let gone = c
        .get(&format!("{}/gone", server.uri()), &[&h])
        .await
        .unwrap_err();
    assert!(!gone.should_back_off());
}

#[tokio::test]
async fn refuses_hosts_and_schemes_the_plugin_did_not_declare() {
    let c = HttpClient::new().unwrap();
    assert_eq!(
        c.get("https://evil.example/x", &["site.api.espn.com"])
            .await,
        Err(NetError::HostNotAllowed("evil.example".into()))
    );
    for bad in [
        "file:///etc/passwd",
        "ftp://site.api.espn.com/",
        "not a url",
    ] {
        assert!(matches!(
            c.get(bad, &["site.api.espn.com"]).await,
            Err(NetError::BadUrl(_))
        ));
    }
}

#[tokio::test]
async fn matches_hosts_regardless_of_case() {
    // Against the local mock only: tests never reach the real network.
    let server = MockServer::start().await;
    Mock::given(path("/x"))
        .respond_with(ResponseTemplate::new(200).set_body_string("ok"))
        .mount(&server)
        .await;
    let port = Url::parse(&server.uri()).unwrap().port().unwrap();
    let c = HttpClient::new().unwrap().with_budget("localhost", FAST);
    let fetched = c
        .get(&format!("http://LOCALHOST:{port}/x"), &["LocalHost"])
        .await
        .unwrap();
    assert_eq!(fetched.body, b"ok");
}

#[tokio::test]
async fn refuses_bodies_over_the_cap() {
    let server = MockServer::start().await;
    Mock::given(path("/big"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![b'x'; MAX_BODY_BYTES + 1]))
        .mount(&server)
        .await;
    let err = client(&server)
        .get(&format!("{}/big", server.uri()), &[&host(&server)])
        .await
        .unwrap_err();
    assert_eq!(err, NetError::TooLarge);
}

#[tokio::test]
async fn keeps_each_host_inside_its_rate_budget() {
    let server = MockServer::start().await;
    Mock::given(path("/tick"))
        .and(header_exists("user-agent"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    // 10 a second: three requests need at least ~200 ms (the first is free).
    let c = HttpClient::new()
        .unwrap()
        .with_budget(&host(&server), NonZeroU32::new(10).unwrap());
    let url = format!("{}/tick", server.uri());
    let start = Instant::now();
    for _ in 0..3 {
        c.get(&url, &[&host(&server)]).await.unwrap();
    }
    assert!(
        start.elapsed() >= Duration::from_millis(180),
        "{:?}",
        start.elapsed()
    );
}

#[tokio::test]
async fn times_out_a_slow_server() {
    let server = MockServer::start().await;
    Mock::given(path("/slow"))
        .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_secs(5)))
        .mount(&server)
        .await;
    let c = HttpClient::with_timeout(Duration::from_millis(300))
        .unwrap()
        .with_budget(&host(&server), FAST);
    let err = c
        .get(&format!("{}/slow", server.uri()), &[&host(&server)])
        .await
        .unwrap_err();
    assert!(matches!(err, NetError::Transport(_)), "{err:?}");
}

#[tokio::test]
async fn never_follows_a_redirect_to_an_undeclared_host() {
    let server = MockServer::start().await;
    let port = Url::parse(&server.uri()).unwrap().port().unwrap();
    // 127.0.0.1 is declared; the redirect points at "localhost", the same server but undeclared.
    Mock::given(path("/hop"))
        .respond_with(ResponseTemplate::new(302).insert_header(
            "location",
            format!("http://localhost:{port}/secret").as_str(),
        ))
        .mount(&server)
        .await;
    Mock::given(path("/secret"))
        .respond_with(ResponseTemplate::new(200))
        .expect(0)
        .mount(&server)
        .await;
    let err = client(&server)
        .get(&format!("{}/hop", server.uri()), &[&host(&server)])
        .await
        .unwrap_err();
    assert_eq!(err, NetError::HostNotAllowed("localhost".into()));
}

#[tokio::test]
async fn follows_a_redirect_on_a_declared_host() {
    let server = MockServer::start().await;
    Mock::given(path("/old"))
        .respond_with(ResponseTemplate::new(301).insert_header("location", "/new"))
        .mount(&server)
        .await;
    Mock::given(path("/new"))
        .respond_with(ResponseTemplate::new(200).set_body_string("moved"))
        .mount(&server)
        .await;
    let fetched = client(&server)
        .get(&format!("{}/old", server.uri()), &[&host(&server)])
        .await
        .unwrap();
    assert_eq!(fetched.body, b"moved");
}

#[tokio::test]
async fn caps_the_decoded_size_of_a_small_gzip_body() {
    let server = MockServer::start().await;
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
    gz.write_all(&vec![b'a'; MAX_BODY_BYTES + 1]).unwrap();
    let small = gz.finish().unwrap();
    assert!(small.len() < 100_000);
    Mock::given(path("/bomb"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-encoding", "gzip")
                .set_body_bytes(small),
        )
        .mount(&server)
        .await;
    let err = client(&server)
        .get(&format!("{}/bomb", server.uri()), &[&host(&server)])
        .await
        .unwrap_err();
    assert_eq!(err, NetError::TooLarge);
}

#[tokio::test]
async fn forgets_validators_when_a_later_200_has_none() {
    let server = MockServer::start().await;
    // 2nd request (sends If-None-Match): a 200 *without* an ETag.
    Mock::given(path("/v"))
        .and(header_exists("if-none-match"))
        .respond_with(ResponseTemplate::new(200).set_body_string("2"))
        .up_to_n_times(1)
        .with_priority(1)
        .mount(&server)
        .await;
    // Any later If-None-Match would get a 304 (serving the stale "1"): it mustn't be sent.
    Mock::given(path("/v"))
        .and(header_exists("if-none-match"))
        .respond_with(ResponseTemplate::new(304))
        .with_priority(2)
        .mount(&server)
        .await;
    // 1st request: a 200 with an ETag.
    Mock::given(path("/v"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("etag", "\"a\"")
                .set_body_string("1"),
        )
        .up_to_n_times(1)
        .with_priority(3)
        .mount(&server)
        .await;
    Mock::given(path("/v"))
        .respond_with(ResponseTemplate::new(200).set_body_string("3"))
        .with_priority(4)
        .mount(&server)
        .await;
    let c = client(&server);
    let url = format!("{}/v", server.uri());
    let h = host(&server);
    assert_eq!(c.get(&url, &[&h]).await.unwrap().body, b"1");
    assert_eq!(c.get(&url, &[&h]).await.unwrap().body, b"2");
    let third = c.get(&url, &[&h]).await.unwrap();
    assert_eq!(
        (third.body.as_slice(), third.not_modified),
        (&b"3"[..], false)
    );
}

#[test]
fn parses_retry_after_seconds_and_dates_and_clamps_them() {
    let now = std::time::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    assert_eq!(retry_after("30", now), Some(Duration::from_secs(30)));
    assert_eq!(retry_after("99999", now), Some(MAX_RETRY_AFTER));
    let later = httpdate::fmt_http_date(now + Duration::from_secs(90));
    assert_eq!(retry_after(&later, now), Some(Duration::from_secs(90)));
    let past = httpdate::fmt_http_date(now - Duration::from_secs(90));
    assert_eq!(retry_after(&past, now), Some(Duration::ZERO));
    assert_eq!(retry_after("soon", now), None);
}

#[test]
fn errors_name_only_the_host() {
    let err = checked(
        "ftp://site.api.espn.com/?key=SECRET",
        &["site.api.espn.com"],
    )
    .unwrap_err();
    assert!(!err.to_string().contains("SECRET"), "{err}");
}

#[tokio::test]
async fn revalidates_from_the_disk_cache_after_a_restart() {
    let server = MockServer::start().await;
    Mock::given(path("/feed"))
        .and(header("if-none-match", "\"v9\""))
        .respond_with(ResponseTemplate::new(304))
        .with_priority(1)
        .mount(&server)
        .await;
    Mock::given(path("/feed"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("etag", "\"v9\"")
                .set_body_string("news"),
        )
        .with_priority(2)
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let url = format!("{}/feed", server.uri());
    let h = host(&server);
    {
        let cache = Arc::new(Cache::open(&dir.path().join("cache.sqlite")));
        let first = client(&server)
            .with_cache(cache)
            .get(&url, &[&h])
            .await
            .unwrap();
        assert!(!first.not_modified);
    }
    // A new client and cache handle: the app restarted.
    let cache = Arc::new(Cache::open(&dir.path().join("cache.sqlite")));
    let again = client(&server)
        .with_cache(cache)
        .get(&url, &[&h])
        .await
        .unwrap();
    assert_eq!(
        (again.body.as_slice(), again.not_modified),
        (&b"news"[..], true)
    );
}

#[tokio::test]
async fn drops_the_disk_row_when_a_later_200_has_no_validators() {
    let server = MockServer::start().await;
    Mock::given(path("/d"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("etag", "\"a\"")
                .set_body_string("1"),
        )
        .up_to_n_times(1)
        .with_priority(1)
        .mount(&server)
        .await;
    Mock::given(path("/d"))
        .respond_with(ResponseTemplate::new(200).set_body_string("2"))
        .with_priority(2)
        .mount(&server)
        .await;
    let cache = Arc::new(Cache::in_memory());
    let c = client(&server).with_cache(Arc::clone(&cache));
    let url = format!("{}/d", server.uri());
    c.get(&url, &[&host(&server)]).await.unwrap();
    assert!(cache.response(&url).is_some());
    c.get(&url, &[&host(&server)]).await.unwrap();
    assert_eq!(cache.response(&url), None);
}

#[tokio::test]
async fn replaces_the_disk_row_when_the_etag_changes() {
    let server = MockServer::start().await;
    Mock::given(path("/e"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("etag", "\"new\"")
                .set_body_string("fresh"),
        )
        .mount(&server)
        .await;
    let cache = Arc::new(Cache::in_memory());
    let url = format!("{}/e", server.uri());
    cache.put_response(
        &url,
        &CachedResponse {
            etag: Some("\"old\"".into()),
            last_modified: None,
            body: b"stale".to_vec(),
            fetched_at: 1,
        },
    );
    let fetched = client(&server)
        .with_cache(Arc::clone(&cache))
        .get(&url, &[&host(&server)])
        .await
        .unwrap();
    assert_eq!(fetched.body, b"fresh");
    let row = cache.response(&url).unwrap();
    assert_eq!(
        (row.etag.as_deref(), row.body.as_slice()),
        (Some("\"new\""), &b"fresh"[..])
    );
}

#[tokio::test]
async fn disk_hits_stay_within_the_memory_cap() {
    let server = MockServer::start().await;
    Mock::given(header_exists("if-none-match"))
        .respond_with(ResponseTemplate::new(304))
        .mount(&server)
        .await;
    let cache = Arc::new(Cache::in_memory());
    let urls: Vec<String> = (0..MAX_REMEMBERED + 5)
        .map(|i| format!("{}/u{i}", server.uri()))
        .collect();
    for url in &urls {
        let row = CachedResponse {
            etag: Some("\"e\"".into()),
            last_modified: None,
            body: b"b".to_vec(),
            fetched_at: 1,
        };
        cache.put_response(url, &row);
    }
    let c = client(&server).with_cache(cache);
    for url in &urls {
        assert!(c.get(url, &[&host(&server)]).await.unwrap().not_modified);
    }
    assert_eq!(c.remembered_len(), MAX_REMEMBERED);
}

#[tokio::test]
async fn get_any_returns_the_status_and_body_of_an_error() {
    let server = MockServer::start().await;
    Mock::given(path("/gone"))
        .respond_with(ResponseTemplate::new(404).set_body_string("<error>no such feed</error>"))
        .mount(&server)
        .await;
    Mock::given(path("/busy"))
        .respond_with(
            ResponseTemplate::new(429)
                .insert_header("retry-after", "30")
                .set_body_string("slow down"),
        )
        .mount(&server)
        .await;
    Mock::given(path("/old"))
        .respond_with(ResponseTemplate::new(301).insert_header("location", "/ok"))
        .mount(&server)
        .await;
    Mock::given(path("/ok"))
        .respond_with(ResponseTemplate::new(200).set_body_string("fine"))
        .mount(&server)
        .await;
    let http = client(&server);
    let hosts = [host(&server)];
    let hosts: Vec<&str> = hosts.iter().map(String::as_str).collect();
    let url = |p: &str| format!("{}{p}", server.uri());
    assert_eq!(
        http.get_any(&url("/gone"), &hosts).await.unwrap(),
        (404, b"<error>no such feed</error>".to_vec())
    );
    assert_eq!(
        http.get_any(&url("/busy"), &hosts).await.unwrap(),
        (429, b"slow down".to_vec())
    );
    assert_eq!(
        http.get_any(&url("/old"), &hosts).await.unwrap(),
        (200, b"fine".to_vec())
    );
}

#[tokio::test]
async fn get_any_keeps_the_host_check_and_the_size_cap() {
    let server = MockServer::start().await;
    Mock::given(path("/big"))
        .respond_with(ResponseTemplate::new(500).set_body_bytes(vec![b'x'; MAX_BODY_BYTES + 1]))
        .mount(&server)
        .await;
    let http = client(&server);
    let url = format!("{}/big", server.uri());
    assert_eq!(
        http.get_any(&url, &["a.example"]).await.unwrap_err(),
        NetError::HostNotAllowed(host(&server))
    );
    assert_eq!(
        http.get_any(&url, &[&host(&server)]).await.unwrap_err(),
        NetError::TooLarge
    );
}

/// A synthetic PNG header claiming `width` × `height`: enough for the check, nothing to decode.
fn png_header(width: u32, height: u32) -> Vec<u8> {
    let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
    b.extend_from_slice(&width.to_be_bytes());
    b.extend_from_slice(&height.to_be_bytes());
    b.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
    b
}

/// Mounts `body` at `/logo.png` with `content_type`, and returns what `get_image` makes of it.
async fn get_image_of(content_type: &str, body: Vec<u8>) -> Result<ImageFetch, NetError> {
    let server = MockServer::start().await;
    Mock::given(path("/logo.png"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-type", content_type)
                .set_body_bytes(body),
        )
        .mount(&server)
        .await;
    client(&server)
        .get_image(
            &format!("{}/logo.png", server.uri()),
            &[&host(&server)],
            None,
        )
        .await
}

#[tokio::test]
async fn get_image_returns_the_body_and_its_size() {
    let body = png_header(500, 500);
    let ImageFetch::Fresh {
        body: got, info, ..
    } = get_image_of("image/png", body.clone()).await.unwrap()
    else {
        panic!("expected a fresh image");
    };
    assert_eq!(got, body);
    assert_eq!(
        (info.format, info.width, info.height),
        (image::ImageFormat::Png, 500, 500)
    );
}

#[tokio::test]
async fn get_image_refuses_huge_dimensions_before_anything_decodes() {
    let err = get_image_of("image/png", png_header(20_000, 20_000))
        .await
        .unwrap_err();
    assert!(matches!(err, NetError::BadImage(_)), "{err:?}");
}

#[tokio::test]
async fn get_image_caps_bytes_below_the_general_cap() {
    let mut body = png_header(64, 64);
    body.resize(image::MAX_IMAGE_BYTES + 1, 0);
    assert!(body.len() < MAX_BODY_BYTES);
    let err = get_image_of("image/png", body).await.unwrap_err();
    assert_eq!(err, NetError::TooLarge);
}

#[tokio::test]
async fn get_image_refuses_other_content_types_and_non_images() {
    for content_type in ["image/svg+xml", "text/html", "application/octet-stream"] {
        let err = get_image_of(content_type, png_header(64, 64))
            .await
            .unwrap_err();
        assert!(
            matches!(err, NetError::BadImage(_)),
            "{content_type}: {err:?}"
        );
    }
    // A body that claims to be a PNG but isn't one.
    let err = get_image_of("image/png", b"<html>Not found</html>".to_vec())
        .await
        .unwrap_err();
    assert!(matches!(err, NetError::BadImage(_)), "{err:?}");
}

#[tokio::test]
async fn get_image_keeps_the_host_check() {
    let server = MockServer::start().await;
    let err = client(&server)
        .get_image(
            &format!("{}/logo.png", server.uri()),
            &["a.espncdn.com"],
            None,
        )
        .await
        .unwrap_err();
    assert!(matches!(err, NetError::HostNotAllowed(_)), "{err:?}");
}

#[tokio::test]
async fn get_image_revalidates_with_the_callers_validators() {
    let server = MockServer::start().await;
    Mock::given(path("/logo.png"))
        .and(header("if-none-match", "\"v1\""))
        // Not matched by value: wiremock splits header values on commas, as in an HTTP date.
        .and(header_exists("if-modified-since"))
        .respond_with(ResponseTemplate::new(304))
        .mount(&server)
        .await;
    Mock::given(path("/logo.png"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-type", "image/png")
                .insert_header("etag", "\"v1\"")
                .insert_header("last-modified", "Sat, 05 Dec 2026 10:00:00 GMT")
                .set_body_bytes(png_header(64, 64)),
        )
        .mount(&server)
        .await;
    let c = client(&server);
    let url = format!("{}/logo.png", server.uri());
    let ImageFetch::Fresh { validators, .. } =
        c.get_image(&url, &[&host(&server)], None).await.unwrap()
    else {
        panic!("expected a fresh image");
    };
    assert_eq!(validators.etag.as_deref(), Some("\"v1\""));
    let again = c
        .get_image(&url, &[&host(&server)], Some(&validators))
        .await
        .unwrap();
    assert_eq!(again, ImageFetch::NotModified);
    // The image's validators stay with the caller: data responses keep the shared store.
    assert_eq!(c.remembered_len(), 0);
}

#[tokio::test]
async fn get_image_refuses_a_304_it_did_not_ask_for() {
    let server = MockServer::start().await;
    Mock::given(path("/logo.png"))
        .respond_with(ResponseTemplate::new(304))
        .mount(&server)
        .await;
    let url = format!("{}/logo.png", server.uri());
    let err = client(&server)
        .get_image(&url, &[&host(&server)], None)
        .await
        .unwrap_err();
    assert_eq!(err, NetError::Status(304));
}

#[tokio::test]
async fn images_have_their_own_budget_of_two_a_second_per_host() {
    let server = MockServer::start().await;
    Mock::given(path("/logo.png"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-type", "image/png")
                .set_body_bytes(png_header(64, 64)),
        )
        .mount(&server)
        .await;
    Mock::given(path("/data"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    // A generous data budget: only the image budget can slow this down.
    let c = client(&server);
    let hosts = [host(&server)];
    let hosts: Vec<&str> = hosts.iter().map(String::as_str).collect();
    let url = format!("{}/logo.png", server.uri());
    let start = Instant::now();
    for _ in 0..3 {
        c.get_image(&url, &hosts, None).await.unwrap();
    }
    // 2 a second, no burst: the third waits ~1 s.
    let images = start.elapsed();
    assert!(images >= Duration::from_millis(950), "{images:?}");
    assert!(images < Duration::from_millis(1900), "{images:?}");
    // Data requests don't wait for the image budget.
    let start = Instant::now();
    c.get(&format!("{}/data", server.uri()), &hosts)
        .await
        .unwrap();
    assert!(start.elapsed() < Duration::from_millis(300));
}

#[tokio::test]
async fn data_idle_waits_for_data_requests_in_flight() {
    let server = MockServer::start().await;
    Mock::given(path("/slow"))
        .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_millis(300)))
        .mount(&server)
        .await;
    let c = Arc::new(client(&server));
    // Idle at first.
    tokio::time::timeout(Duration::from_millis(50), c.data_idle())
        .await
        .unwrap();
    let url = format!("{}/slow", server.uri());
    let data = {
        let (c, hosts) = (Arc::clone(&c), [host(&server)]);
        tokio::spawn(async move { c.get(&url, &[&hosts[0]]).await })
    };
    tokio::time::sleep(Duration::from_millis(100)).await;
    let start = Instant::now();
    c.data_idle().await;
    assert!(
        start.elapsed() >= Duration::from_millis(100),
        "{:?}",
        start.elapsed()
    );
    data.await.unwrap().unwrap();
}
