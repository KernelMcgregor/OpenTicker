//! The scheduler (ADR 0005; data-sources.md, "Refresh policy"): one task per enabled source, each
//! refreshing on the interval its source asks for, never below the source's minimum.
//!
//! - Cached items are published the moment a source starts, then refreshed (rule 1); every update
//!   says when its items turn stale (three intervals after fetching).
//! - Every wait gets ±10% jitter, so sources never fire together (rule 2).
//! - A failure doubles the wait in use, up to 10 minutes (or the source's own interval, if
//!   longer), and never retries before a 429's `Retry-After` (rule 3; spec, "retry with backoff").
//! - A restarted source still waits out its minimum, and sources starting together are staggered.
//! - One pace factor scales every wait: the refresh speed setting, and 4× slower when the ticker
//!   is hidden (rule 4). A change applies to the wait already under way.

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::sync::watch;
use tokio::task::JoinHandle;
use tokio::time::Instant;

use crate::cache::{Cache, now_ms};
use crate::model::item::TickerItem;
use crate::net::NetError;

/// A boxed future, so [`Source`] can be used as a trait object.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// The longest a failing source waits, unless its own interval is longer (rule 3).
pub const MAX_BACKOFF: Duration = Duration::from_secs(600);

/// The longest any wait may be, whatever a source asks for: a day.
const MAX_WAIT: Duration = Duration::from_secs(24 * 60 * 60);

/// The pace factor's range: from twice as fast (the Live setting; still never below a source's
/// minimum) to 100× slower.
const PACE_RANGE: (f64, f64) = (0.5, 100.0);

/// The most a source's first refresh is delayed when its cached items are already showing.
const MAX_STAGGER: Duration = Duration::from_secs(5);

/// Items turn stale this many intervals after they were fetched (rule 1).
const STALE_AFTER_INTERVALS: f64 = 3.0;

/// What a refresh returns.
#[derive(Debug, Clone, PartialEq)]
pub struct Refreshed {
    pub items: Vec<TickerItem>,
    /// When to refresh next, if not the source's usual interval: sooner for a live game, later
    /// for an idle one. Never honoured below the source's minimum.
    pub next: Option<Duration>,
}

/// Why a refresh failed. Every failure backs off.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceError {
    /// 429: wait at least `retry_after`, if the server said.
    RateLimited { retry_after: Option<Duration> },
    /// Anything else: offline, a 5xx, a response that didn't parse.
    Failed(String),
}

impl From<NetError> for SourceError {
    fn from(err: NetError) -> Self {
        match err {
            NetError::RateLimited { retry_after } => SourceError::RateLimited { retry_after },
            // Its URL may carry a key (ADR 0008): it never goes to a log.
            NetError::BadUrl(_) => SourceError::Failed("bad URL".into()),
            other => SourceError::Failed(other.to_string()),
        }
    }
}

impl std::fmt::Display for SourceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SourceError::RateLimited { .. } => write!(f, "rate limited"),
            SourceError::Failed(err) => write!(f, "{err}"),
        }
    }
}

/// A source the scheduler refreshes.
pub trait Source: Send + Sync + 'static {
    /// The source id, as in `TickerItem::source` and the cache.
    fn id(&self) -> &str;
    /// The usual refresh interval (data-sources.md's table).
    fn interval(&self) -> Duration;
    /// The fastest this source may ever be polled (the table's minimum).
    fn min_interval(&self) -> Duration;
    /// Fetches the source's items.
    fn refresh(&self) -> BoxFuture<'_, Result<Refreshed, SourceError>>;
}

/// A source's items, for the ticker: the `items:updated` event's payload (generated to TS as
/// `ItemsUpdate`, ADR 0010).
#[derive(Debug, Clone, PartialEq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename = "ItemsUpdate")]
pub struct Update {
    pub source: String,
    pub items: Vec<TickerItem>,
    /// When the items were fetched, in milliseconds since the Unix epoch.
    #[ts(type = "number")]
    pub fetched_at: i64,
    /// When they turn stale (rule 1), in milliseconds since the Unix epoch.
    #[ts(type = "number")]
    pub stale_after: i64,
    /// True for items from the disk cache at startup, before the first refresh.
    pub cached: bool,
    /// The order updates were published in, stamped by the board (`runtime::Board`). Newer always
    /// has a higher number, whatever the wall clock says (#164).
    #[ts(type = "number")]
    pub seq: u64,
}

/// Where updates go (the `items:updated` event, #31).
pub type Sink = Arc<dyn Fn(Update) + Send + Sync>;

/// What the scheduler keeps per source id, across restarts of its task.
#[derive(Default)]
struct Slot {
    /// Bumped on every start and stop. A task publishes only while its generation is current, so
    /// a replaced task that hasn't stopped yet can't publish over its successor.
    generation: u64,
    /// When the source last refreshed, so a restarted source still waits out its minimum.
    last_refresh: Option<Instant>,
    task: Option<JoinHandle<()>>,
}

type Slots = Arc<Mutex<HashMap<String, Slot>>>;

fn lock(slots: &Slots) -> std::sync::MutexGuard<'_, HashMap<String, Slot>> {
    slots.lock().unwrap_or_else(|e| e.into_inner())
}

/// Runs every source's refresh loop. Dropping it stops them all.
pub struct Scheduler {
    cache: Arc<Cache>,
    sink: Sink,
    pace: watch::Sender<f64>,
    jitter: bool,
    slots: Slots,
}

impl Scheduler {
    /// A scheduler publishing to `sink`. The sink runs with the scheduler's lock held, so it must
    /// not call back into the scheduler.
    pub fn new(cache: Arc<Cache>, sink: Sink) -> Self {
        Scheduler {
            cache,
            sink,
            pace: watch::Sender::new(1.0),
            jitter: true,
            slots: Slots::default(),
        }
    }

    /// No jitter or stagger, so tests can check exact waits.
    #[cfg(test)]
    fn without_jitter(mut self) -> Self {
        self.jitter = false;
        self
    }

    /// Starts refreshing `source`, replacing any running source with the same id. The first
    /// refresh still waits out the source's minimum since its last one. Must be called within the
    /// tokio runtime.
    pub fn start(&self, source: Arc<dyn Source>) {
        let id = source.id().to_owned();
        let mut slots = lock(&self.slots);
        let slot = slots.entry(id.clone()).or_default();
        slot.generation += 1;
        if let Some(old) = slot.task.take() {
            old.abort();
        }
        let task = Task {
            id,
            generation: slot.generation,
            source,
            cache: Arc::clone(&self.cache),
            sink: Arc::clone(&self.sink),
            slots: Arc::clone(&self.slots),
            jitter: self.jitter,
        };
        slot.task = Some(tokio::spawn(run(task, self.pace.subscribe())));
    }

    /// Stops refreshing the source `id`, if it's running.
    pub fn stop(&self, id: &str) {
        if let Some(slot) = lock(&self.slots).get_mut(id) {
            slot.generation += 1;
            if let Some(task) = slot.task.take() {
                task.abort();
            }
        }
    }

    /// Scales every wait by `factor` (2.0 = half as often), clamped to [`PACE_RANGE`]. Ignored
    /// unless finite. A faster pace never hurries a backoff.
    pub fn set_pace(&self, factor: f64) {
        if factor.is_finite() {
            self.pace
                .send_replace(factor.clamp(PACE_RANGE.0, PACE_RANGE.1));
        }
    }
}

impl Drop for Scheduler {
    fn drop(&mut self) {
        for slot in lock(&self.slots).values_mut() {
            slot.generation += 1;
            if let Some(task) = slot.task.take() {
                task.abort();
            }
        }
    }
}

/// `wait` spread randomly by ±10% (rule 2).
fn jittered(wait: Duration) -> Duration {
    wait.mul_f64(0.9 + fastrand::f64() * 0.2)
}

/// A random delay before a source's first refresh when its cached items are already showing, so
/// sources started together don't all fire at once (rule 2): up to 10% of the interval, at most
/// [`MAX_STAGGER`].
fn stagger(interval: Duration) -> Duration {
    interval
        .mul_f64(0.1)
        .min(MAX_STAGGER)
        .mul_f64(fastrand::f64())
}

/// The wait after `failures` failures in a row: the interval doubled each time, capped at
/// [`MAX_BACKOFF`] or the interval itself, whichever is longer.
fn backoff(interval: Duration, failures: u32) -> Duration {
    let cap = MAX_BACKOFF.max(interval);
    interval
        .checked_mul(2u32.saturating_pow(failures))
        .map_or(cap, |wait| wait.min(cap))
}

/// When items fetched at `fetched_at` turn stale, given the wait between refreshes at the pace
/// when they were published.
fn stale_after(fetched_at: i64, wait: Duration) -> i64 {
    let ms = wait.mul_f64(STALE_AFTER_INTERVALS).as_millis();
    fetched_at.saturating_add(i64::try_from(ms).unwrap_or(i64::MAX))
}

/// Aborts a task when dropped.
struct AbortOnDrop(tokio::task::AbortHandle);

impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// One source's loop and what it needs.
struct Task {
    id: String,
    generation: u64,
    source: Arc<dyn Source>,
    cache: Arc<Cache>,
    sink: Sink,
    slots: Slots,
    jitter: bool,
}

impl Task {
    /// Runs `f` on this source's slot if this task is still its current one.
    fn if_current<T>(&self, f: impl FnOnce(&mut Slot) -> T) -> Option<T> {
        lock(&self.slots)
            .get_mut(&self.id)
            .filter(|slot| slot.generation == self.generation)
            .map(f)
    }

    fn publish(&self, update: Update) {
        self.if_current(|_| (self.sink)(update));
    }

    /// The source's refresh, on its own task: a panicking source counts as a failure instead of
    /// ending the loop, and stopping this task stops the refresh too.
    async fn refresh(&self) -> Result<Refreshed, SourceError> {
        let source = Arc::clone(&self.source);
        let handle = tokio::spawn(async move { source.refresh().await });
        let _abort = AbortOnDrop(handle.abort_handle());
        handle.await.unwrap_or_else(|err| {
            Err(SourceError::Failed(if err.is_panic() {
                "the source panicked".into()
            } else {
                "the refresh was cancelled".into()
            }))
        })
    }

    async fn write_cache(&self, items: Vec<TickerItem>, fetched_at: i64) {
        if self.if_current(|_| ()).is_none() {
            return;
        }
        let (cache, id) = (Arc::clone(&self.cache), self.id.clone());
        let _ = tokio::task::spawn_blocking(move || cache.put_items(&id, &items, fetched_at)).await;
    }
}

/// One source's loop: cached items, then refresh, publish, wait, forever.
async fn run(task: Task, mut pace: watch::Receiver<f64>) {
    let source = Arc::clone(&task.source);
    let min = source.min_interval().min(MAX_WAIT);
    let usual = source.interval().clamp(min, MAX_WAIT);
    let cached = {
        let (cache, id) = (Arc::clone(&task.cache), task.id.clone());
        tokio::task::spawn_blocking(move || cache.items(&id))
            .await
            .ok()
            .flatten()
    };
    let mut first = Instant::now();
    if let Some(cached) = cached {
        task.publish(Update {
            source: task.id.clone(),
            items: cached.items,
            fetched_at: cached.fetched_at,
            stale_after: stale_after(cached.fetched_at, usual.mul_f64(*pace.borrow())),
            cached: true,
            seq: 0,
        });
        if task.jitter {
            first += stagger(usual);
        }
    }
    // A restarted source still waits out its minimum since its last refresh.
    if let Some(last) = task.if_current(|slot| slot.last_refresh).flatten() {
        first = first.max(last + min);
    }
    tokio::time::sleep_until(first).await;

    let mut failures: u32 = 0;
    // The interval in use: the source's usual one, or what its last success asked for.
    let mut current = usual;
    loop {
        let started = Instant::now();
        task.if_current(|slot| slot.last_refresh = Some(started));
        // The wait before pace and jitter, a floor nothing may go below, and whether this is a
        // backoff (which a faster pace never hurries).
        let (base, floor, backing_off) = match task.refresh().await {
            Ok(refreshed) => {
                failures = 0;
                current = refreshed.next.unwrap_or(usual).clamp(min, MAX_WAIT);
                let fetched_at = now_ms();
                task.write_cache(refreshed.items.clone(), fetched_at).await;
                let wait = current.mul_f64(*pace.borrow()).max(min);
                task.publish(Update {
                    source: task.id.clone(),
                    items: refreshed.items,
                    fetched_at,
                    stale_after: stale_after(fetched_at, wait),
                    cached: false,
                    seq: 0,
                });
                (current, min, false)
            }
            Err(err) => {
                failures = failures.saturating_add(1);
                eprintln!("{}: refresh failed ({err}); backing off", task.id);
                let retry_after = match err {
                    SourceError::RateLimited { retry_after } => retry_after.unwrap_or_default(),
                    SourceError::Failed(_) => Duration::ZERO,
                };
                (backoff(current, failures), min.max(retry_after), true)
            }
        };
        let spread = if task.jitter { jittered(base) } else { base };
        // Wait, re-planning from the same start whenever the pace changes.
        loop {
            let mut factor = *pace.borrow_and_update();
            if backing_off {
                factor = factor.max(1.0);
            }
            let wait = spread.mul_f64(factor).max(floor).min(MAX_WAIT * 100);
            tokio::select! {
                () = tokio::time::sleep_until(started + wait) => break,
                changed = pace.changed() => {
                    if changed.is_err() {
                        return; // The scheduler is gone.
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
