//! The bridge between the scheduler and the plugin worker (ADR 0014). A due plugin gets a fetch
//! request with a one-time id; its `ctx.http` calls and its result must carry that id, which is
//! how the core knows which plugin is asking (never from anything the webview claims).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::sync::oneshot;

use super::contract::{FetchRequest, HttpAuth, HttpErrorData, HttpErrorKind, PluginResult, ReadAs};
use super::validate;
use crate::model::manifest::{MAX_REFRESH_MS, PluginManifest};
use crate::net::{HttpClient, NetError};
use crate::scheduler::{BoxFuture, Refreshed, Source, SourceError};

/// How long a plugin's `fetch` may take, `ctx.http` calls included. Generous: a hidden webview's
/// worker may be throttled (ADR 0014).
pub const FETCH_TIMEOUT: Duration = Duration::from_secs(30);

/// The most `ctx.http` calls one fetch may make. `minRefreshMs` limits how often a plugin runs;
/// this limits how much one run can ask of its hosts.
pub const MAX_HTTP_CALLS: u32 = 32;

/// Sends a fetch request to the worker (the `plugin:fetch` event in the app).
pub type Dispatch = Arc<dyn Fn(FetchRequest) + Send + Sync>;

type Reply = oneshot::Sender<Result<Refreshed, SourceError>>;

struct Pending {
    plugin: Arc<PluginManifest>,
    reply: Reply,
    /// `ctx.http` calls made so far.
    calls: u32,
}

/// The core's side of the plugin worker.
pub struct Bridge {
    http: Arc<HttpClient>,
    dispatch: Dispatch,
    pending: Mutex<HashMap<String, Pending>>,
}

impl Bridge {
    pub fn new(http: Arc<HttpClient>, dispatch: Dispatch) -> Arc<Self> {
        Arc::new(Bridge {
            http,
            dispatch,
            pending: Mutex::default(),
        })
    }

    fn pending(&self) -> std::sync::MutexGuard<'_, HashMap<String, Pending>> {
        self.pending.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The plugin a pending request belongs to, counting one more `ctx.http` call against it.
    fn plugin_for_call(&self, request_id: &str) -> Result<Arc<PluginManifest>, HttpErrorData> {
        let mut pending = self.pending();
        let p = pending.get_mut(request_id).ok_or_else(|| {
            HttpErrorData::new(HttpErrorKind::NotAllowed, "unknown or finished request")
        })?;
        if p.calls >= MAX_HTTP_CALLS {
            return Err(HttpErrorData::new(
                HttpErrorKind::NotAllowed,
                format!("at most {MAX_HTTP_CALLS} requests per fetch"),
            ));
        }
        p.calls += 1;
        Ok(Arc::clone(&p.plugin))
    }

    fn is_pending(&self, request_id: &str) -> bool {
        self.pending().contains_key(request_id)
    }

    /// `ctx.http` for the request `request_id`: only its plugin's declared hosts.
    pub async fn http(
        &self,
        request_id: &str,
        url: &str,
        read_as: ReadAs,
        auth: Option<HttpAuth>,
    ) -> Result<serde_json::Value, HttpErrorData> {
        let plugin = self.plugin_for_call(request_id)?;
        if auth.is_some() {
            // Key injection arrives with the first keyed provider (#158).
            return Err(HttpErrorData::new(
                HttpErrorKind::NotAllowed,
                "keys aren't supported yet",
            ));
        }
        let hosts: Vec<&str> = plugin.hosts.iter().map(String::as_str).collect();
        let fetched = self.http.get(url, &hosts).await.map_err(http_error)?;
        // A call that waited out its fetch (rate limit, slow network) gets nothing.
        if !self.is_pending(request_id) {
            return Err(HttpErrorData::new(
                HttpErrorKind::NotAllowed,
                "unknown or finished request",
            ));
        }
        match read_as {
            ReadAs::Json => serde_json::from_slice(&fetched.body).map_err(|_| {
                HttpErrorData::new(HttpErrorKind::InvalidResponse, "the response isn't JSON")
            }),
            ReadAs::Text => Ok(serde_json::Value::String(
                String::from_utf8_lossy(&fetched.body).into_owned(),
            )),
            ReadAs::Feed => crate::net::feed::parse(&fetched.body)
                .and_then(|feed| serde_json::to_value(feed).ok())
                .ok_or_else(|| {
                    HttpErrorData::new(
                        HttpErrorKind::InvalidResponse,
                        "the response isn't an RSS, Atom or JSON feed",
                    )
                }),
        }
    }

    /// The worker's report for the request `request_id`. Errors if it's unknown or finished.
    pub fn result(&self, request_id: &str, result: PluginResult) -> Result<(), String> {
        let Pending { plugin, reply, .. } = self
            .pending()
            .remove(request_id)
            .ok_or("unknown or finished request")?;
        let outcome = match result {
            PluginResult::Items(fetched) => Ok(Refreshed {
                items: validate::items(&plugin.id, fetched.items),
                next: fetched
                    .next_refresh_ms
                    .filter(|ms| ms.is_finite() && *ms > 0.0)
                    .map(|ms| {
                        Duration::from_millis(
                            (ms as u64).clamp(plugin.min_refresh_ms, MAX_REFRESH_MS),
                        )
                    }),
            }),
            PluginResult::Error(failure) => Err(match failure.kind {
                Some(HttpErrorKind::RateLimited) => SourceError::RateLimited {
                    retry_after: failure.retry_after_ms.map(Duration::from_millis),
                },
                _ => SourceError::Failed(failure.message.chars().take(200).collect()),
            }),
        };
        // The fetch may have timed out meanwhile; then nobody is waiting.
        let _ = reply.send(outcome);
        Ok(())
    }

    /// Runs `plugin`'s `fetch` in the worker and waits for its result.
    async fn fetch(
        &self,
        plugin: Arc<PluginManifest>,
        config: serde_json::Value,
    ) -> Result<Refreshed, SourceError> {
        // Unique, not secret: every built-in shares one worker and sees every id anyway. Phase 9's
        // per-plugin workers need unpredictable ids (#159).
        let request_id = format!("{:032x}", fastrand::u128(..));
        let (reply, answer) = oneshot::channel();
        self.pending().insert(
            request_id.clone(),
            Pending {
                plugin: Arc::clone(&plugin),
                reply,
                calls: 0,
            },
        );
        // However this ends (result, timeout, or the scheduler dropping it), the id stops working.
        let _forget = Forget {
            bridge: self,
            request_id: &request_id,
        };
        (self.dispatch)(FetchRequest {
            request_id: request_id.clone(),
            plugin: plugin.id.clone(),
            config,
        });
        match tokio::time::timeout(FETCH_TIMEOUT, answer).await {
            Ok(Ok(outcome)) => outcome,
            Ok(Err(_)) => Err(SourceError::Failed("the plugin host went away".into())),
            Err(_) => Err(SourceError::Failed(format!(
                "{} didn't answer within {}s",
                plugin.id,
                FETCH_TIMEOUT.as_secs()
            ))),
        }
    }
}

/// Removes a pending request when dropped.
struct Forget<'a> {
    bridge: &'a Bridge,
    request_id: &'a str,
}

impl Drop for Forget<'_> {
    fn drop(&mut self) {
        self.bridge.pending().remove(self.request_id);
    }
}

/// A `NetError` as the SDK's `HttpError` data. No URLs: they may carry keys (ADR 0008).
fn http_error(err: NetError) -> HttpErrorData {
    use HttpErrorKind::*;
    match err {
        NetError::RateLimited { retry_after } => HttpErrorData {
            kind: RateLimited,
            message: "rate limited (429)".into(),
            status: Some(429),
            retry_after_ms: retry_after.map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX)),
        },
        NetError::Status(code) => HttpErrorData {
            status: Some(code),
            ..HttpErrorData::new(Status, format!("HTTP {code}"))
        },
        NetError::TooLarge => HttpErrorData::new(TooLarge, err.to_string()),
        NetError::BadImage(_) => HttpErrorData::new(InvalidResponse, err.to_string()),
        NetError::Transport(_) => HttpErrorData::new(Network, err.to_string()),
        NetError::HostNotAllowed(host) => HttpErrorData::new(
            NotAllowed,
            format!("host not declared in plugin.json: {host}"),
        ),
        NetError::BadUrl(_) => HttpErrorData::new(NotAllowed, "not an allowed http(s) URL"),
    }
}

/// A plugin as a scheduler source: each refresh runs its `fetch` in the worker.
pub struct WorkerSource {
    plugin: Arc<PluginManifest>,
    config: serde_json::Value,
    bridge: Arc<Bridge>,
}

impl WorkerSource {
    pub fn new(
        plugin: Arc<PluginManifest>,
        config: serde_json::Value,
        bridge: Arc<Bridge>,
    ) -> Self {
        WorkerSource {
            plugin,
            config,
            bridge,
        }
    }
}

impl Source for WorkerSource {
    fn id(&self) -> &str {
        &self.plugin.id
    }

    fn interval(&self) -> Duration {
        Duration::from_millis(self.plugin.refresh_ms)
    }

    fn min_interval(&self) -> Duration {
        Duration::from_millis(self.plugin.min_refresh_ms)
    }

    fn refresh(&self) -> BoxFuture<'_, Result<Refreshed, SourceError>> {
        Box::pin(
            self.bridge
                .fetch(Arc::clone(&self.plugin), self.config.clone()),
        )
    }
}
