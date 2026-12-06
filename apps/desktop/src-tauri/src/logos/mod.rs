//! Logos (ADR 0018, `docs/logos.md`, #188): the core fetches a logo's bytes, checks them before
//! anything decodes them (#126), and keeps them in the disk cache for 30 days. The ticker turns
//! them into LED art (`ledLogo` in `packages/core`) and shows a placeholder until they arrive.
//!
//! A logo URL comes from a source, so it's untrusted (#212): before any fetch, [`check_url`]
//! refuses one that isn't http(s), carries credentials, is too long, or names a host the source's
//! `plugin.json` doesn't declare. A refused URL never reaches the network; the card keeps its
//! placeholder.
//!
//! One worker fetches logos one at a time: each waits for the host's image budget (2 a second,
//! [`net::IMAGE_PER_SECOND`]), then until no data request is in flight, so logos never delay
//! scores.
//! A card's request goes to the front of the queue; prefetches for the items on the board go to
//! the back.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::sync::{Notify, oneshot};

use crate::cache::{Cache, CachedResponse, now_ms};
use crate::model::item::{ItemContent, TickerItem};
use crate::net::{self, HttpClient, ImageFetch, ImageValidators, NetError, image};

/// The longest logo URL fetched; a longer one is refused, never truncated. The same cap as an
/// item's click URL.
pub const MAX_URL_LEN: usize = crate::plugins::validate::MAX_URL;

/// How long a cached logo is used before it's revalidated (`docs/logos.md`).
pub const REFRESH_MS: i64 = 30 * 24 * 60 * 60 * 1000;

/// How long after a failed fetch the same logo may be tried again.
const RETRY_MS: i64 = 6 * 60 * 60 * 1000;

/// The most logos waiting to be fetched; prefetches past this are dropped (a card asks again).
const MAX_QUEUED: usize = 256;

/// The most failures, and fresh logos, remembered in memory; the oldest is forgotten past this.
const MAX_REMEMBERED: usize = 1024;

/// The longest a card waits for a logo that isn't cached (a long queue, or a pause after a 429);
/// then it keeps its placeholder and asks again later.
const MAX_WAIT: Duration = Duration::from_secs(30);

/// How long the worker pauses after a 429 or 5xx that didn't say how long.
const BACK_OFF: Duration = Duration::from_secs(60);

/// Why a logo URL was refused before any fetch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UrlError {
    /// Over [`MAX_URL_LEN`] bytes.
    TooLong,
    /// Not an absolute `http` / `https` URL (`file:`, `data:`, `javascript:`, relative...).
    NotHttp,
    /// Has a user name or password in it.
    Credentials,
    /// The host isn't in the source's declared hosts.
    HostNotAllowed(String),
}

/// Checks a logo URL from `source`'s items before anything fetches it (#212).
pub fn check_url(url: &str, allowed_hosts: &[&str]) -> Result<(), UrlError> {
    if url.len() > MAX_URL_LEN {
        return Err(UrlError::TooLong);
    }
    let parsed = net::checked(url, allowed_hosts).map_err(|err| match err {
        NetError::HostNotAllowed(host) => UrlError::HostNotAllowed(host),
        _ => UrlError::NotHttp,
    })?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(UrlError::Credentials);
    }
    Ok(())
}

/// The logo URLs in `items`: both teams' of a game, a quote's. Each item kind is read the same way
/// whatever its source (ADR 0004). A quote's logo can be a key instead of a URL (`docs/logos.md`);
/// [`check_url`] refuses those until keys are mapped to URLs (Phase 7).
pub fn urls(items: &[TickerItem]) -> impl Iterator<Item = &str> {
    items.iter().flat_map(|item| {
        let (a, b) = match &item.content {
            ItemContent::Game(game) => (game.home.logo.as_deref(), game.away.logo.as_deref()),
            ItemContent::Quote(quote) => (quote.logo.as_deref(), None),
            _ => (None, None),
        };
        a.into_iter().chain(b)
    })
}

/// A logo's bytes, checked, with what their header says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Logo {
    pub body: Vec<u8>,
    pub info: image::ImageInfo,
}

impl Logo {
    /// The logo as the ticker reads it (`logo` command): the format (0 PNG, 1 JPEG, 2 GIF,
    /// 3 WebP), then width and height as big-endian `u32`s, then the file. Keep in step with
    /// `readLogo` in `src/ticker/logo-store.ts`.
    pub fn framed(&self) -> Vec<u8> {
        let format: u8 = match self.info.format {
            image::ImageFormat::Png => 0,
            image::ImageFormat::Jpeg => 1,
            image::ImageFormat::Gif => 2,
            image::ImageFormat::Webp => 3,
        };
        let mut out = Vec::with_capacity(9 + self.body.len());
        out.push(format);
        out.extend_from_slice(&self.info.width.to_be_bytes());
        out.extend_from_slice(&self.info.height.to_be_bytes());
        out.extend_from_slice(&self.body);
        out
    }
}

/// A cached copy, if it still passes the image check (the disk is not trusted more than the
/// network).
fn usable(cached: CachedResponse) -> Option<(Logo, CachedResponse)> {
    let info = image::check(&cached.body).ok()?;
    let logo = Logo {
        body: cached.body.clone(),
        info,
    };
    Some((logo, cached))
}

/// A logo waiting to be fetched.
struct Job {
    url: String,
    hosts: Vec<String>,
}

#[derive(Default)]
struct State {
    queue: VecDeque<Job>,
    queued: HashSet<String>,
    /// Who's waiting for each URL: cards, through the `logo` command.
    waiters: HashMap<String, Vec<oneshot::Sender<Option<Logo>>>>,
    /// When each failed URL may be tried again.
    failed: HashMap<String, i64>,
    /// When each logo known to be cached was fetched, so prefetching what's already fresh costs
    /// no disk read.
    fresh: HashMap<String, i64>,
}

impl State {
    /// Whether `url` shouldn't be queued again yet: it failed recently, or is cached and fresh.
    fn settled(&self, url: &str, now: i64) -> bool {
        self.failed.get(url).is_some_and(|&at| now < at)
            || self.fresh.get(url).is_some_and(|&at| now - at < REFRESH_MS)
    }
}

/// Puts `url` in `map` with `value`, forgetting the entry with the smallest value past `cap`.
fn remember(map: &mut HashMap<String, i64>, url: &str, value: i64, cap: usize) {
    if map.len() >= cap
        && !map.contains_key(url)
        && let Some(oldest) = map.iter().min_by_key(|(_, v)| **v).map(|(k, _)| k.clone())
    {
        map.remove(&oldest);
    }
    map.insert(url.to_owned(), value);
}

/// Fetches and caches logos. Built once with the core; [`Logos::start`] runs its worker.
pub struct Logos {
    http: Arc<HttpClient>,
    cache: Arc<Cache>,
    state: Mutex<State>,
    wake: Notify,
}

impl Logos {
    pub fn new(http: Arc<HttpClient>, cache: Arc<Cache>) -> Arc<Self> {
        Arc::new(Logos {
            http,
            cache,
            state: Mutex::default(),
            wake: Notify::new(),
        })
    }

    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Runs the worker, for as long as the app runs. Must be called within the tokio runtime.
    pub fn start(self: &Arc<Self>) {
        let logos = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                let job = logos.state().queue.pop_front();
                let Some(job) = job else {
                    // A notify sent before this waits leaves a permit, so none is missed.
                    logos.wake.notified().await;
                    continue;
                };
                if let Some(pause) = logos.run(job).await {
                    tokio::time::sleep(pause).await;
                }
            }
        });
    }

    /// The logo at `url` for a card from a source that declares `allowed_hosts`: from the cache if
    /// it's there (a copy over 30 days old is served and revalidated in the background), else
    /// fetched ahead of any prefetch. `None` if the URL is refused, failed recently, or can't be
    /// fetched: the card keeps its placeholder.
    pub async fn get(&self, url: &str, allowed_hosts: &[&str]) -> Option<Logo> {
        check_url(url, allowed_hosts).ok()?;
        let cached = self.cached(url).await;
        if let Some((logo, cached)) = cached {
            if now_ms() - cached.fetched_at >= REFRESH_MS {
                self.enqueue(url, allowed_hosts, false);
            }
            return Some(logo);
        }
        let (tx, rx) = oneshot::channel();
        {
            let mut state = self.state();
            if state.failed.get(url).is_some_and(|&at| now_ms() < at) {
                return None;
            }
            state.waiters.entry(url.to_owned()).or_default().push(tx);
        }
        self.enqueue(url, allowed_hosts, true);
        tokio::time::timeout(MAX_WAIT, rx)
            .await
            .ok()?
            .ok()
            .flatten()
    }

    /// Queues the logos of `items` from a source that declares `allowed_hosts`, behind any card's
    /// request: the items on the board are what the user follows. Cheap (no disk, no network), so
    /// it's safe where new items are published; the worker skips logos already cached.
    pub fn prefetch(&self, items: &[TickerItem], allowed_hosts: &[&str]) {
        for url in urls(items) {
            if check_url(url, allowed_hosts).is_ok() {
                self.enqueue(url, allowed_hosts, false);
            }
        }
    }

    /// Adds `url` to the queue (to the front if `urgent`, moving it there if already queued).
    fn enqueue(&self, url: &str, allowed_hosts: &[&str], urgent: bool) {
        let mut state = self.state();
        if !urgent && state.settled(url, now_ms()) {
            return;
        }
        if state.queued.contains(url) {
            if urgent
                && let Some(i) = state.queue.iter().position(|job| job.url == url)
                && let Some(job) = state.queue.remove(i)
            {
                state.queue.push_front(job);
            }
            return;
        }
        if !urgent && state.queue.len() >= MAX_QUEUED {
            return;
        }
        let job = Job {
            url: url.to_owned(),
            hosts: allowed_hosts.iter().map(|h| (*h).to_owned()).collect(),
        };
        state.queued.insert(job.url.clone());
        if urgent {
            state.queue.push_front(job);
        } else {
            state.queue.push_back(job);
        }
        drop(state);
        self.wake.notify_one();
    }

    /// The cached copy of `url`, if any and still valid.
    async fn cached(&self, url: &str) -> Option<(Logo, CachedResponse)> {
        let (cache, url) = (Arc::clone(&self.cache), url.to_owned());
        tokio::task::spawn_blocking(move || cache.logo(&url))
            .await
            .ok()
            .flatten()
            .and_then(usable)
    }

    /// Fetches one queued logo (unless a fresh copy is cached), stores it, and hands it to whoever
    /// waits. Returns how long to pause after a 429 or 5xx.
    async fn run(&self, job: Job) -> Option<Duration> {
        let cached = self.cached(&job.url).await;
        let outcome = match cached {
            Some((logo, cached)) if now_ms() - cached.fetched_at < REFRESH_MS => Outcome {
                logo: Some(logo),
                fetched_at: Some(cached.fetched_at),
                pause: None,
            },
            cached => self.fetch(&job, cached).await,
        };
        let Outcome {
            logo: result,
            fetched_at,
            pause,
        } = outcome;
        let mut state = self.state();
        state.queued.remove(&job.url);
        match fetched_at {
            Some(at) => remember(&mut state.fresh, &job.url, at, MAX_REMEMBERED),
            None => {
                state.fresh.remove(&job.url);
                remember(
                    &mut state.failed,
                    &job.url,
                    now_ms() + RETRY_MS,
                    MAX_REMEMBERED,
                );
            }
        }
        for waiter in state.waiters.remove(&job.url).unwrap_or_default() {
            let _ = waiter.send(result.clone());
        }
        pause
    }

    /// Fetches `job` (behind data requests: [`HttpClient::get_image`]), revalidating `cached` if
    /// there is one. A failure keeps serving the stale copy (offline, cached logos keep working).
    async fn fetch(&self, job: &Job, cached: Option<(Logo, CachedResponse)>) -> Outcome {
        let hosts: Vec<&str> = job.hosts.iter().map(String::as_str).collect();
        let since = cached.as_ref().map(|(_, c)| ImageValidators {
            etag: c.etag.clone(),
            last_modified: c.last_modified.clone(),
        });
        let fetched = self.http.get_image(&job.url, &hosts, since.as_ref()).await;
        let cache = Arc::clone(&self.cache);
        let url = job.url.clone();
        let now = now_ms();
        match fetched {
            Ok(ImageFetch::NotModified) => {
                let _ = tokio::task::spawn_blocking(move || cache.touch_logo(&url, now)).await;
                Outcome {
                    fetched_at: cached.is_some().then_some(now),
                    logo: cached.map(|(logo, _)| logo),
                    pause: None,
                }
            }
            Ok(ImageFetch::Fresh {
                body,
                info,
                validators,
            }) => {
                let row = CachedResponse {
                    etag: validators.etag,
                    last_modified: validators.last_modified,
                    body: body.clone(),
                    fetched_at: now,
                };
                let _ = tokio::task::spawn_blocking(move || cache.put_logo(&url, &row)).await;
                Outcome {
                    logo: Some(Logo { body, info }),
                    fetched_at: Some(now),
                    pause: None,
                }
            }
            Err(err) => {
                // Only the host, never the URL (ADR 0008).
                eprintln!("logo from {} failed: {err}", host_of(&job.url));
                let pause = match err {
                    NetError::RateLimited { retry_after } => Some(retry_after.unwrap_or(BACK_OFF)),
                    err if err.should_back_off() => Some(BACK_OFF),
                    _ => None,
                };
                // Counted as a failure even when a stale copy is served, so it isn't retried
                // at every refresh.
                Outcome {
                    logo: cached.map(|(logo, _)| logo),
                    fetched_at: None,
                    pause,
                }
            }
        }
    }
}

/// What one queued logo came to.
struct Outcome {
    /// For whoever waits: fresh, revalidated, or stale after a failure.
    logo: Option<Logo>,
    /// When the cached copy was last confirmed; `None` after a failure.
    fetched_at: Option<i64>,
    /// How long to pause after a 429 or 5xx.
    pause: Option<Duration>,
}

fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests;
