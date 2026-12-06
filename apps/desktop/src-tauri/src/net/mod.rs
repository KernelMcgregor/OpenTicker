//! The one way out to the network (ADR 0005): every source request goes through [`HttpClient`],
//! which checks the plugin's allowed hosts, keeps each host inside its rate budget, sends a
//! User-Agent, reuses `ETag` / `Last-Modified` validators, decodes gzip, and caps response sizes
//! (smaller for images, which are also checked before anything decodes them: [`image`]). Images
//! (logos) have their own per-host budget, and can wait until no data request is in flight
//! ([`HttpClient::data_idle`]), so they never delay scores.
//! Retrying, interval doubling and provider fallback are the scheduler's job (#29); this layer
//! reports 429 and 5xx as typed errors.

use std::collections::HashMap;
use std::num::NonZeroU32;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use reqwest::StatusCode;
use reqwest::header::{
    CONTENT_TYPE, ETAG, HeaderMap, HeaderValue, IF_MODIFIED_SINCE, IF_NONE_MATCH, LAST_MODIFIED,
    LOCATION, RETRY_AFTER,
};
use url::Url;

use crate::cache::{Cache, CachedResponse, now_ms};

pub mod feed;
pub mod image;

/// Sent with every request: sources ask to know who's calling (data-sources.md).
pub const USER_AGENT: &str = concat!(
    "OpenTicker/",
    env!("CARGO_PKG_VERSION"),
    " (+https://github.com/KernelMcgregor/OpenTicker)"
);

/// Responses larger than this are refused: source data is untrusted.
pub const MAX_BODY_BYTES: usize = 5 * 1024 * 1024;

/// Default per-host budget: 1 request a second (ESPN and NWS ask for at most that).
const DEFAULT_PER_SECOND: NonZeroU32 = NonZeroU32::MIN;

/// Per-host budget for images: at most 2 logo requests a second (docs/logos.md), counted apart from
/// the host's data budget.
pub const IMAGE_PER_SECOND: NonZeroU32 = NonZeroU32::new(2).unwrap();

/// Redirects followed per request; each hop is checked against the allowed hosts.
const MAX_REDIRECTS: usize = 5;

/// URLs whose validators are remembered; the oldest is dropped past this. The disk cache (#28)
/// takes over persisting them.
const MAX_REMEMBERED: usize = 256;

/// The longest `Retry-After` honoured: source data is untrusted (scheduler cap, rule 3).
const MAX_RETRY_AFTER: Duration = Duration::from_secs(600);

/// A fetched body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fetched {
    pub body: Vec<u8>,
    /// True when the server answered `304 Not Modified` and the body is the remembered one.
    pub not_modified: bool,
}

/// Why a request didn't produce a body. Never carries a full URL, which could hold a key
/// (ADR 0008): only hosts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NetError {
    /// The URL couldn't be parsed, isn't `http` / `https`, or redirected too many times.
    BadUrl(String),
    /// The host isn't in the plugin's declared hosts.
    HostNotAllowed(String),
    /// 429 Too Many Requests: back off, for `retry_after` if the server said.
    RateLimited { retry_after: Option<Duration> },
    /// Any other non-success status (5xx means back off too).
    Status(u16),
    /// The body was bigger than [`MAX_BODY_BYTES`] ([`image::MAX_IMAGE_BYTES`] for images).
    TooLarge,
    /// An image request got something other than an accepted image, or one too big to decode.
    BadImage(String),
    /// Connecting, timing out, or reading failed.
    Transport(String),
}

impl NetError {
    /// Whether the scheduler should back off this source (429 and 5xx; data-sources.md rule 3).
    pub fn should_back_off(&self) -> bool {
        match self {
            NetError::RateLimited { .. } => true,
            NetError::Status(code) => *code >= 500,
            _ => false,
        }
    }
}

impl std::fmt::Display for NetError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            NetError::BadUrl(url) => write!(f, "not an http(s) URL: {url}"),
            NetError::HostNotAllowed(host) => write!(f, "host not allowed: {host}"),
            NetError::RateLimited { .. } => write!(f, "rate limited (429)"),
            NetError::Status(code) => write!(f, "HTTP {code}"),
            NetError::TooLarge => write!(f, "response larger than the size cap"),
            NetError::BadImage(why) => write!(f, "bad image: {why}"),
            NetError::Transport(err) => write!(f, "network error: {err}"),
        }
    }
}

impl std::error::Error for NetError {}

/// Validators and the body from the last 200, per URL. The body is shared, not copied, until a
/// 304 needs it.
#[derive(Debug, Clone)]
struct Validators {
    etag: Option<HeaderValue>,
    last_modified: Option<HeaderValue>,
    body: Arc<[u8]>,
    /// Insertion order, for dropping the oldest past [`MAX_REMEMBERED`].
    seq: u64,
}

/// Validators the caller keeps for an image (the logo cache, #188), sent so an unchanged image
/// comes back as a bodiless 304.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ImageValidators {
    pub etag: Option<String>,
    pub last_modified: Option<String>,
}

/// What [`HttpClient::get_image`] got.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImageFetch {
    /// `304 Not Modified`: the caller's copy is still current.
    NotModified,
    /// A new image, checked by [`image::check`], with its validators.
    Fresh {
        body: Vec<u8>,
        info: image::ImageInfo,
        validators: ImageValidators,
    },
}

/// Which budget a request waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Budget {
    Data,
    Image,
}

/// Counts a data request as in flight until dropped.
struct InFlight<'a>(&'a tokio::sync::watch::Sender<usize>);

impl<'a> InFlight<'a> {
    fn start(count: &'a tokio::sync::watch::Sender<usize>) -> Self {
        count.send_modify(|n| *n += 1);
        InFlight(count)
    }
}

impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        self.0.send_modify(|n| *n = n.saturating_sub(1));
    }
}

/// The HTTP client every source shares.
pub struct HttpClient {
    client: reqwest::Client,
    limiters: Mutex<HashMap<String, Arc<DefaultDirectRateLimiter>>>,
    /// Per-host limiters for images, apart from the data ones.
    image_limiters: Mutex<HashMap<String, Arc<DefaultDirectRateLimiter>>>,
    image_per_second: NonZeroU32,
    /// Data requests in flight (not images), for [`data_idle`](Self::data_idle).
    data_in_flight: tokio::sync::watch::Sender<usize>,
    budgets: HashMap<String, NonZeroU32>,
    validators: Mutex<HashMap<String, Validators>>,
    seq: std::sync::atomic::AtomicU64,
    /// The disk cache: validators survive a restart, so the first request revalidates.
    cache: Option<Arc<Cache>>,
}

impl HttpClient {
    pub fn new() -> Result<Self, NetError> {
        Self::with_timeout(Duration::from_secs(10))
    }

    /// A client with a custom request timeout (tests use a short one).
    pub fn with_timeout(timeout: Duration) -> Result<Self, NetError> {
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .gzip(true)
            // Redirects are followed by hand in `get`, so every hop is checked (ADR 0005).
            .redirect(reqwest::redirect::Policy::none())
            .timeout(timeout)
            .connect_timeout(Duration::from_secs(5).min(timeout))
            .build()
            .map_err(|err| NetError::Transport(err.to_string()))?;
        Ok(HttpClient {
            client,
            limiters: Mutex::default(),
            image_limiters: Mutex::default(),
            image_per_second: IMAGE_PER_SECOND,
            data_in_flight: tokio::sync::watch::Sender::new(0),
            budgets: HashMap::new(),
            validators: Mutex::default(),
            seq: std::sync::atomic::AtomicU64::new(0),
            cache: None,
        })
    }

    /// Keeps validators and bodies in `cache` too, so they survive a restart (#28).
    pub fn with_cache(mut self, cache: Arc<Cache>) -> Self {
        self.cache = Some(cache);
        self
    }

    /// Runs `f` on the disk cache, if there is one, on a blocking thread: SQLite calls are
    /// synchronous, and a response body can be megabytes.
    async fn on_cache<T: Send + 'static>(
        &self,
        f: impl FnOnce(&Cache) -> T + Send + 'static,
    ) -> Option<T> {
        let cache = Arc::clone(self.cache.as_ref()?);
        tokio::task::spawn_blocking(move || f(&cache)).await.ok()
    }

    /// Validators for `url`: from memory, else from the disk cache.
    async fn remembered(&self, url: &str) -> Option<Validators> {
        let in_memory = self
            .validators
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(url)
            .cloned();
        if in_memory.is_some() {
            return in_memory;
        }
        let url = url.to_owned();
        let cached = self.on_cache(move |c| c.response(&url)).await??;
        let header = |v: Option<String>| v.and_then(|v| HeaderValue::from_str(&v).ok());
        Some(Validators {
            etag: header(cached.etag),
            last_modified: header(cached.last_modified),
            body: Arc::from(cached.body.as_slice()),
            seq: 0,
        })
    }

    /// Keeps `v` in memory as the newest entry, dropping the oldest past [`MAX_REMEMBERED`].
    fn remember(&self, key: String, mut v: Validators) {
        v.seq = self.seq.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let mut validators = self.validators.lock().unwrap_or_else(|e| e.into_inner());
        validators.insert(key, v);
        if validators.len() > MAX_REMEMBERED
            && let Some(oldest) = validators
                .iter()
                .min_by_key(|(_, v)| v.seq)
                .map(|(k, _)| k.clone())
        {
            validators.remove(&oldest);
        }
    }

    #[cfg(test)]
    fn remembered_len(&self) -> usize {
        self.validators
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .len()
    }

    /// Sets `host`'s budget to `per_second` requests a second (default 1). Daily budgets
    /// (Open-Meteo's 10,000 a day) are kept by the scheduler's intervals (#29), not here.
    pub fn with_budget(mut self, host: &str, per_second: NonZeroU32) -> Self {
        self.budgets.insert(host.to_ascii_lowercase(), per_second);
        self
    }

    /// Sets every host's image budget (default [`IMAGE_PER_SECOND`]); tests raise it.
    pub fn with_image_budget(mut self, per_second: NonZeroU32) -> Self {
        self.image_per_second = per_second;
        self
    }

    /// Waits until no data request is in flight, so an image fetched next doesn't compete with
    /// one (logos queue behind data requests, docs/logos.md). Data requests are spaced by their
    /// budgets, so there is always a gap.
    pub async fn data_idle(&self) {
        let mut count = self.data_in_flight.subscribe();
        // The sender lives as long as `self`, so this can't fail while we're borrowed.
        let _ = count.wait_for(|n| *n == 0).await;
    }

    fn limiter(&self, host: &str, budget: Budget) -> Arc<DefaultDirectRateLimiter> {
        let (limiters, per_second) = match budget {
            Budget::Data => (
                &self.limiters,
                self.budgets
                    .get(host)
                    .copied()
                    .unwrap_or(DEFAULT_PER_SECOND),
            ),
            Budget::Image => (&self.image_limiters, self.image_per_second),
        };
        let mut limiters = limiters.lock().unwrap_or_else(|e| e.into_inner());
        Arc::clone(limiters.entry(host.to_owned()).or_insert_with(|| {
            // No bursts: "1 a second" means requests are spaced, not let through in a clump.
            Arc::new(RateLimiter::direct(
                Quota::per_second(per_second).allow_burst(NonZeroU32::MIN),
            ))
        }))
    }

    /// GETs `url` if its host is in `allowed_hosts`, waiting for the host's rate budget.
    /// Redirects are followed (up to [`MAX_REDIRECTS`]) only to allowed hosts, each hop waiting
    /// for its own host's budget.
    pub async fn get(&self, url: &str, allowed_hosts: &[&str]) -> Result<Fetched, NetError> {
        let _in_flight = InFlight::start(&self.data_in_flight);
        let (response, key, remembered) = self.send(url, allowed_hosts, How::Remembered).await?;
        self.finish(response, key, remembered, MAX_BODY_BYTES).await
    }

    /// GETs an image such as a logo (#126, #188), on the image budget ([`IMAGE_PER_SECOND`] per
    /// host), each hop only once no data request is in flight ([`data_idle`](Self::data_idle)). A
    /// 200 must say it's PNG, JPEG, GIF or WebP, the body is cut off past
    /// [`image::MAX_IMAGE_BYTES`], and the header must pass [`image::check`], so nothing oversized
    /// reaches a decoder. The caller keeps the image and its validators (`since`), so images never
    /// crowd data responses out of the shared validator store.
    pub async fn get_image(
        &self,
        url: &str,
        allowed_hosts: &[&str],
        since: Option<&ImageValidators>,
    ) -> Result<ImageFetch, NetError> {
        let (response, _, _) = self.send(url, allowed_hosts, How::Image(since)).await?;
        let status = response.status();
        if status == StatusCode::NOT_MODIFIED {
            // A 304 to a request without validators only comes from a misbehaving server.
            return if since.is_some() {
                Ok(ImageFetch::NotModified)
            } else {
                Err(NetError::Status(304))
            };
        }
        if let Some(err) = error_status(&response) {
            return Err(err);
        }
        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();
        if !image::ImageFormat::is_accepted_mime(content_type) {
            return Err(NetError::BadImage(format!(
                "content type {:?}",
                content_type.chars().take(64).collect::<String>()
            )));
        }
        let text = |name| {
            response
                .headers()
                .get(name)
                .and_then(|v: &HeaderValue| v.to_str().ok())
                .map(str::to_owned)
        };
        let validators = ImageValidators {
            etag: text(ETAG),
            last_modified: text(LAST_MODIFIED),
        };
        let body = read_body(response, image::MAX_IMAGE_BYTES).await?;
        match image::check(&body) {
            Ok(info) => Ok(ImageFetch::Fresh {
                body,
                info,
                validators,
            }),
            Err(image::ImageError::TooLarge) => Err(NetError::TooLarge),
            Err(err) => Err(NetError::BadImage(err.to_string())),
        }
    }

    /// Like [`get`](Self::get), but returns the final status and body whatever the status, so
    /// the fixture recorder can save error responses (#178). Sends no validators and caches
    /// nothing. For recording only: plugins never reach it.
    pub(crate) async fn get_any(
        &self,
        url: &str,
        allowed_hosts: &[&str],
    ) -> Result<(u16, Vec<u8>), NetError> {
        let _in_flight = InFlight::start(&self.data_in_flight);
        let (response, _, _) = self.send(url, allowed_hosts, How::Plain).await?;
        let status = response.status().as_u16();
        Ok((status, read_body(response, MAX_BODY_BYTES).await?))
    }

    /// Sends the request, following redirects to allowed hosts, and returns the first response
    /// that isn't a redirect, with its cache key and (for [`How::Remembered`]) the remembered
    /// validators it sent.
    async fn send(
        &self,
        url: &str,
        allowed_hosts: &[&str],
        how: How<'_>,
    ) -> Result<(reqwest::Response, String, Option<Validators>), NetError> {
        let mut current = checked(url, allowed_hosts)?;
        let budget = match how {
            How::Image(_) => Budget::Image,
            How::Plain | How::Remembered => Budget::Data,
        };
        for _ in 0..=MAX_REDIRECTS {
            let host = current.host_str().unwrap_or_default().to_owned();
            self.limiter(&host, budget).until_ready().await;
            if budget == Budget::Image {
                // After the image budget, so no data request starts while this one waited for it.
                self.data_idle().await;
            }
            let key = current.as_str().to_owned();
            let remembered = match how {
                How::Remembered => self.remembered(&key).await,
                How::Plain | How::Image(_) => None,
            };
            let mut headers = HeaderMap::new();
            let header =
                |v: &Option<String>| v.as_deref().and_then(|v| HeaderValue::from_str(v).ok());
            let (etag, modified) = match (&remembered, how) {
                (Some(v), _) => (v.etag.clone(), v.last_modified.clone()),
                (None, How::Image(Some(given))) => {
                    (header(&given.etag), header(&given.last_modified))
                }
                _ => (None, None),
            };
            if let Some(etag) = etag {
                headers.insert(IF_NONE_MATCH, etag);
            }
            if let Some(modified) = modified {
                headers.insert(IF_MODIFIED_SINCE, modified);
            }
            let response = self
                .client
                .get(current.clone())
                .headers(headers)
                .send()
                .await
                .map_err(|err| NetError::Transport(err.without_url().to_string()))?;
            let status = response.status();
            if status.is_redirection() && status != StatusCode::NOT_MODIFIED {
                let location = response
                    .headers()
                    .get(LOCATION)
                    .and_then(|v| v.to_str().ok())
                    .ok_or(NetError::Status(status.as_u16()))?;
                let next = current
                    .join(location)
                    .map_err(|_| NetError::BadUrl(host.clone()))?;
                current = checked(next.as_str(), allowed_hosts)?;
                continue;
            }
            return Ok((response, key, remembered));
        }
        Err(NetError::BadUrl(format!(
            "too many redirects from {}",
            host_of(url)
        )))
    }

    /// Turns a non-redirect response into a body or an error, remembering validators.
    async fn finish(
        &self,
        response: reqwest::Response,
        key: String,
        remembered: Option<Validators>,
        max_bytes: usize,
    ) -> Result<Fetched, NetError> {
        let status = response.status();
        if status == StatusCode::NOT_MODIFIED {
            // A 304 without a remembered body only comes from a misbehaving server.
            let Some(v) = remembered else {
                return Err(NetError::Status(304));
            };
            let touched = key.clone();
            self.on_cache(move |c| c.touch_response(&touched, now_ms()))
                .await;
            let body = v.body.to_vec();
            // Now the newest; a disk hit goes into memory, so later requests skip the disk.
            self.remember(key, v);
            return Ok(Fetched {
                body,
                not_modified: true,
            });
        }
        if let Some(err) = error_status(&response) {
            return Err(err);
        }

        let etag = response.headers().get(ETAG).cloned();
        let last_modified = response.headers().get(LAST_MODIFIED).cloned();
        let body = read_body(response, max_bytes).await?;

        if etag.is_some() || last_modified.is_some() {
            let text = |v: &Option<HeaderValue>| {
                v.as_ref().and_then(|v| v.to_str().ok()).map(str::to_owned)
            };
            let cached = CachedResponse {
                etag: text(&etag),
                last_modified: text(&last_modified),
                body: body.clone(),
                fetched_at: now_ms(),
            };
            let url = key.clone();
            self.on_cache(move |c| c.put_response(&url, &cached)).await;
            let v = Validators {
                etag,
                last_modified,
                body: Arc::from(body.as_slice()),
                seq: 0,
            };
            self.remember(key, v);
        } else if remembered.is_some() {
            // A 200 without validators: forget the old ones, or a later 304 would serve stale
            // data. Only when something was remembered: most sources never send validators.
            self.validators
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&key);
            self.on_cache(move |c| c.forget_response(&key)).await;
        }
        Ok(Fetched {
            body,
            not_modified: false,
        })
    }
}

/// How [`HttpClient::send`] sends a request.
#[derive(Debug, Clone, Copy)]
enum How<'a> {
    /// No validators (the fixture recorder).
    Plain,
    /// With the validators remembered for the URL (data requests).
    Remembered,
    /// On the image budget, with the caller's validators, if any.
    Image(Option<&'a ImageValidators>),
}

/// The error for a 429 or any other non-success status that isn't a 304, if it's one.
fn error_status(response: &reqwest::Response) -> Option<NetError> {
    let status = response.status();
    if status == StatusCode::TOO_MANY_REQUESTS {
        let retry_after = response
            .headers()
            .get(RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| retry_after(v, std::time::SystemTime::now()));
        return Some(NetError::RateLimited { retry_after });
    }
    (!status.is_success()).then(|| NetError::Status(status.as_u16()))
}

/// Reads a response's body, at most `max_bytes`.
async fn read_body(mut response: reqwest::Response, max_bytes: usize) -> Result<Vec<u8>, NetError> {
    if response
        .content_length()
        .is_some_and(|n| n > max_bytes as u64)
    {
        return Err(NetError::TooLarge);
    }
    // Read in chunks (decoded), so a server that lies about or omits its length, or a small
    // gzip body that inflates, still can't overrun the cap.
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| NetError::Transport(err.without_url().to_string()))?
    {
        if body.len() + chunk.len() > max_bytes {
            return Err(NetError::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// Parses `url` and checks it's http(s) on an allowed host.
pub(crate) fn checked(url: &str, allowed_hosts: &[&str]) -> Result<Url, NetError> {
    let parsed = Url::parse(url).map_err(|_| NetError::BadUrl(host_of(url)))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(NetError::BadUrl(host_of(url)));
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| NetError::BadUrl(host_of(url)))?
        .to_ascii_lowercase();
    if !allowed_hosts.iter().any(|h| h.eq_ignore_ascii_case(&host)) {
        return Err(NetError::HostNotAllowed(host));
    }
    Ok(parsed)
}

/// Just the host of `url` for errors and logs (never the path or query, which may hold a key).
fn host_of(url: &str) -> String {
    Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .unwrap_or_else(|| "<invalid URL>".to_owned())
}

/// A `Retry-After` value (seconds or an HTTP date) as a delay from `now`, at most 10 minutes.
fn retry_after(value: &str, now: std::time::SystemTime) -> Option<Duration> {
    let value = value.trim();
    let delay = match value.parse::<u64>() {
        Ok(seconds) => Duration::from_secs(seconds),
        Err(_) => httpdate::parse_http_date(value)
            .ok()?
            .duration_since(now)
            .unwrap_or(Duration::ZERO),
    };
    Some(delay.min(MAX_RETRY_AFTER))
}

#[cfg(test)]
mod tests;
