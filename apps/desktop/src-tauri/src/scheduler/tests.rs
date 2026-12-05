use std::collections::VecDeque;

use tokio::sync::mpsc;

use super::*;
use crate::model::item::{ClockItem, ItemContent};

fn item(id: &str) -> TickerItem {
    TickerItem {
        id: id.into(),
        source: "fake".into(),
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

const SEC: Duration = Duration::from_secs(1);

/// A source that answers from a script (then with one item, forever) and records when it ran.
struct Fake {
    interval: Duration,
    min: Duration,
    script: Mutex<VecDeque<Result<Refreshed, SourceError>>>,
    calls: Mutex<Vec<Instant>>,
    /// The number of refreshes so far, for waiting on.
    count: watch::Sender<usize>,
}

impl Fake {
    fn new(interval: Duration, min: Duration) -> Arc<Self> {
        Arc::new(Fake {
            interval,
            min,
            script: Mutex::default(),
            calls: Mutex::default(),
            count: watch::Sender::new(0),
        })
    }

    fn then(self: &Arc<Self>, result: Result<Refreshed, SourceError>) -> &Arc<Self> {
        self.script.lock().unwrap().push_back(result);
        self
    }

    /// Seconds between consecutive refreshes.
    fn gaps(&self) -> Vec<u64> {
        let calls = self.calls.lock().unwrap();
        calls.windows(2).map(|w| (w[1] - w[0]).as_secs()).collect()
    }
}

impl Source for Fake {
    fn id(&self) -> &str {
        "fake"
    }
    fn interval(&self) -> Duration {
        self.interval
    }
    fn min_interval(&self) -> Duration {
        self.min
    }
    fn refresh(&self) -> BoxFuture<'_, Result<Refreshed, SourceError>> {
        self.calls.lock().unwrap().push(Instant::now());
        self.count.send_modify(|n| *n += 1);
        let next = self.script.lock().unwrap().pop_front();
        Box::pin(async move {
            next.unwrap_or_else(|| {
                Ok(Refreshed {
                    items: vec![item("a")],
                    next: None,
                })
            })
        })
    }
}

fn ok(next: Option<Duration>) -> Result<Refreshed, SourceError> {
    Ok(Refreshed {
        items: vec![item("a")],
        next,
    })
}

fn failed() -> Result<Refreshed, SourceError> {
    Err(SourceError::Failed("offline".into()))
}

/// A scheduler without jitter and the channel its updates go to.
fn scheduler(cache: Arc<Cache>) -> (Scheduler, mpsc::UnboundedReceiver<Update>) {
    let (tx, rx) = mpsc::unbounded_channel();
    let sink: Sink = Arc::new(move |update| {
        let _ = tx.send(update);
    });
    (Scheduler::new(cache, sink).without_jitter(), rx)
}

/// Lets the scheduler run until `n` refreshes have happened. The clock is paused, so it jumps
/// straight to each due refresh: instant and exact.
async fn until_calls(source: &Fake, n: usize) {
    let mut count = source.count.subscribe();
    count.wait_for(|calls| *calls >= n).await.unwrap();
}

#[tokio::test(start_paused = true)]
async fn publishes_cached_items_before_the_first_refresh() {
    let cache = Arc::new(Cache::in_memory());
    cache.put_items("fake", &[item("old")], 1_000);
    let (scheduler, mut rx) = scheduler(Arc::clone(&cache));
    scheduler.start(Fake::new(60 * SEC, 10 * SEC));

    let first = rx.recv().await.unwrap();
    assert!(first.cached);
    assert_eq!(first.items[0].id, "old");
    assert_eq!(first.fetched_at, 1_000);
    // Stale after three intervals.
    assert_eq!(first.stale_after, 1_000 + 3 * 60_000);

    let second = rx.recv().await.unwrap();
    assert!(!second.cached);
    assert_eq!(second.items[0].id, "a");
}

#[tokio::test(start_paused = true)]
async fn a_refresh_is_published_and_cached() {
    let cache = Arc::new(Cache::in_memory());
    let (scheduler, mut rx) = scheduler(Arc::clone(&cache));
    scheduler.start(Fake::new(60 * SEC, 10 * SEC));

    let update = rx.recv().await.unwrap();
    assert_eq!((update.source.as_str(), update.cached), ("fake", false));
    assert_eq!(update.stale_after - update.fetched_at, 3 * 60_000);
    // Written through before it was published.
    let cached = cache.items("fake").unwrap();
    assert_eq!(
        (cached.items, cached.fetched_at),
        (update.items, update.fetched_at)
    );
}

#[tokio::test(start_paused = true)]
async fn refreshes_on_the_interval_the_source_asks_for_but_never_below_its_minimum() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    // A live game speeds up, then asks for less than the minimum, then goes idle.
    source
        .then(ok(Some(15 * SEC)))
        .then(ok(Some(SEC)))
        .then(ok(None))
        .then(ok(Some(600 * SEC)));
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 5).await;
    assert_eq!(source.gaps(), [15, 10, 60, 600]);
}

#[tokio::test(start_paused = true)]
async fn backs_off_on_failures_and_recovers() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    for _ in 0..6 {
        source.then(failed());
    }
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 9).await;
    // Doubling from the interval, capped at 10 minutes; success goes back to the interval.
    assert_eq!(source.gaps(), [120, 240, 480, 600, 600, 600, 60, 60]);
}

#[tokio::test(start_paused = true)]
async fn the_backoff_cap_never_shortens_a_long_interval() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    // Stocks with the market closed: 30 minutes.
    let source = Fake::new(1800 * SEC, 15 * SEC);
    source.then(failed()).then(failed());
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 3).await;
    assert_eq!(source.gaps(), [1800, 1800]);
}

#[tokio::test(start_paused = true)]
async fn waits_at_least_as_long_as_retry_after() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    source.then(Err(SourceError::RateLimited {
        retry_after: Some(900 * SEC),
    }));
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 2).await;
    assert_eq!(source.gaps(), [900]);
}

#[tokio::test(start_paused = true)]
async fn pace_scales_waits_and_a_change_applies_to_the_current_wait() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    scheduler.set_pace(4.0); // Hidden: four times slower.
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 2).await;
    assert_eq!(source.gaps(), [240]);

    // Shown again 100 s into a 240 s wait: due at once, since 60 s have passed.
    tokio::time::sleep(100 * SEC).await;
    scheduler.set_pace(1.0);
    until_calls(&source, 3).await;
    assert_eq!(source.gaps(), [240, 100]);

    // Faster than Live: clamped to twice as fast.
    scheduler.set_pace(0.1);
    until_calls(&source, 4).await;
    assert_eq!(source.gaps(), [240, 100, 30]);
}

#[tokio::test(start_paused = true)]
async fn stop_ends_a_source_and_start_replaces_one() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let first = Fake::new(60 * SEC, 10 * SEC);
    scheduler.start(Arc::clone(&first) as Arc<dyn Source>);
    until_calls(&first, 1).await;

    let second = Fake::new(60 * SEC, 10 * SEC);
    scheduler.start(Arc::clone(&second) as Arc<dyn Source>);
    until_calls(&second, 1).await;
    tokio::time::sleep(300 * SEC).await;
    assert_eq!(first.calls.lock().unwrap().len(), 1, "replaced");

    scheduler.stop("fake");
    let before = second.calls.lock().unwrap().len();
    tokio::time::sleep(300 * SEC).await;
    assert_eq!(second.calls.lock().unwrap().len(), before, "stopped");
}

#[test]
fn jitter_stays_within_ten_percent() {
    let wait = Duration::from_secs(100);
    let mut seen = (Duration::MAX, Duration::ZERO);
    for _ in 0..10_000 {
        let w = jittered(wait);
        seen = (seen.0.min(w), seen.1.max(w));
    }
    assert!(seen.0 >= Duration::from_secs(90) && seen.1 <= Duration::from_secs(110));
    // And it actually spreads.
    assert!(seen.0 < Duration::from_secs(92) && seen.1 > Duration::from_secs(108));
}

#[test]
fn net_errors_map_to_source_errors() {
    let retry_after = Some(Duration::from_secs(5));
    assert_eq!(
        SourceError::from(NetError::RateLimited { retry_after }),
        SourceError::RateLimited { retry_after }
    );
    assert_eq!(
        SourceError::from(NetError::Status(503)),
        SourceError::Failed("HTTP 503".into())
    );
}

#[tokio::test(start_paused = true)]
async fn absurd_intervals_and_paces_are_bounded_not_fatal() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    source.then(ok(Some(Duration::MAX)));
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 2).await;
    assert_eq!(source.gaps(), [24 * 60 * 60]);

    scheduler.set_pace(f64::MAX); // Clamped to 100× slower.
    until_calls(&source, 3).await;
    assert_eq!(source.gaps(), [24 * 60 * 60, 6000]);
}

#[tokio::test(start_paused = true)]
async fn a_restarted_source_still_waits_out_its_minimum() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let first = Fake::new(60 * SEC, 10 * SEC);
    scheduler.start(Arc::clone(&first) as Arc<dyn Source>);
    until_calls(&first, 1).await;
    // Restarted at once (a config edit), then stopped and started again.
    let second = Fake::new(60 * SEC, 10 * SEC);
    scheduler.start(Arc::clone(&second) as Arc<dyn Source>);
    until_calls(&second, 1).await;
    scheduler.stop("fake");
    let third = Fake::new(60 * SEC, 10 * SEC);
    scheduler.start(Arc::clone(&third) as Arc<dyn Source>);
    until_calls(&third, 1).await;
    let at = |f: &Fake| f.calls.lock().unwrap()[0];
    assert_eq!((at(&second) - at(&first)).as_secs(), 10);
    assert_eq!((at(&third) - at(&second)).as_secs(), 10);
}

#[tokio::test(start_paused = true)]
async fn backs_off_from_the_interval_in_use() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(120 * SEC, 10 * SEC);
    // A live game at 15 s fails: 30 s, not twice the usual 120 s.
    source.then(ok(Some(15 * SEC))).then(failed());
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 3).await;
    assert_eq!(source.gaps(), [15, 30]);
}

#[tokio::test(start_paused = true)]
async fn a_short_retry_after_never_shortens_the_backoff() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    source.then(Err(SourceError::RateLimited {
        retry_after: Some(5 * SEC),
    }));
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 2).await;
    assert_eq!(source.gaps(), [120]);
}

#[tokio::test(start_paused = true)]
async fn a_faster_pace_never_hurries_a_backoff() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    scheduler.set_pace(0.5); // Live.
    let source = Fake::new(60 * SEC, 10 * SEC);
    source.then(failed());
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 3).await;
    assert_eq!(source.gaps(), [120, 30]);
}

#[tokio::test(start_paused = true)]
async fn a_panicking_source_backs_off_and_keeps_going() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let fake = Fake::new(60 * SEC, 10 * SEC);
    // The panic happens after the first call is recorded.
    struct Late(Arc<Fake>);
    impl Source for Late {
        fn id(&self) -> &str {
            "fake"
        }
        fn interval(&self) -> Duration {
            self.0.interval
        }
        fn min_interval(&self) -> Duration {
            self.0.min
        }
        fn refresh(&self) -> BoxFuture<'_, Result<Refreshed, SourceError>> {
            let result = self.0.refresh();
            assert!(self.0.calls.lock().unwrap().len() > 1, "a bug in a source");
            result
        }
    }
    scheduler.start(Arc::new(Late(Arc::clone(&fake))));
    until_calls(&fake, 3).await;
    assert_eq!(fake.gaps(), [120, 60]);
}

#[tokio::test(start_paused = true)]
async fn dropping_the_scheduler_stops_every_source() {
    let (scheduler, _rx) = scheduler(Arc::new(Cache::in_memory()));
    let source = Fake::new(60 * SEC, 10 * SEC);
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    until_calls(&source, 1).await;
    drop(scheduler);
    tokio::time::sleep(600 * SEC).await;
    assert_eq!(source.calls.lock().unwrap().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn jitter_never_goes_below_the_minimum_and_cached_sources_are_staggered() {
    let cache = Arc::new(Cache::in_memory());
    cache.put_items("fake", &[item("old")], 1_000);
    let (tx, mut rx) = mpsc::unbounded_channel();
    let scheduler = Scheduler::new(
        cache,
        Arc::new(move |update| {
            let _ = tx.send(update);
        }),
    );
    // Already at its minimum: jitter can only lengthen the wait.
    let source = Fake::new(10 * SEC, 10 * SEC);
    let started = Instant::now();
    scheduler.start(Arc::clone(&source) as Arc<dyn Source>);
    assert!(rx.recv().await.unwrap().cached);
    until_calls(&source, 50).await;
    // Up to 10% of the interval (1 s) before the first refresh.
    assert!(source.calls.lock().unwrap()[0] - started <= SEC);
    let calls = source.calls.lock().unwrap();
    for gap in calls.windows(2).map(|w| w[1] - w[0]) {
        assert!(gap >= 10 * SEC && gap <= 11 * SEC, "{gap:?}");
    }
}
