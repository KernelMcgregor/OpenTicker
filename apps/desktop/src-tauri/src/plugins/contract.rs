//! What crosses between the core and the plugin worker (ADR 0014), defined here and generated to
//! TypeScript (ADR 0010).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Sent to the worker when a plugin is due: run its `fetch` with `config`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FetchRequest {
    /// One-time id tying this fetch's `ctx.http` calls and result to the plugin.
    pub request_id: String,
    pub plugin: String,
    #[ts(type = "unknown")]
    pub config: serde_json::Value,
}

/// How `plugin_http` should return the body.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ReadAs {
    /// Parsed JSON.
    Json,
    /// The body as text.
    Text,
    /// An RSS, Atom or JSON Feed document, parsed by the core into a `Feed` (ADR 0022).
    Feed,
}

/// One of the plugin's own keys, named for the core to add to a request; never its value.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export)]
pub enum HttpAuth {
    Header(AuthHeader),
    Query(AuthQuery),
}

/// The key goes in the request header `header`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct AuthHeader {
    pub secret: String,
    pub header: String,
}

/// The key goes in the URL query parameter `query`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct AuthQuery {
    pub secret: String,
    pub query: String,
}

/// Why a `ctx.http` call failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum HttpErrorKind {
    RateLimited,
    Status,
    Network,
    NotAllowed,
    TooLarge,
    /// The body wasn't what was asked for, e.g. JSON that doesn't parse.
    InvalidResponse,
}

/// A `ctx.http` failure, as plain data.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct HttpErrorData {
    pub kind: HttpErrorKind,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub retry_after_ms: Option<u64>,
}

impl HttpErrorData {
    pub fn new(kind: HttpErrorKind, message: impl Into<String>) -> Self {
        HttpErrorData {
            kind,
            message: message.into(),
            status: None,
            retry_after_ms: None,
        }
    }
}

/// What the worker reports when a plugin's `fetch` ends.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "outcome", rename_all = "camelCase")]
#[ts(export)]
pub enum PluginResult {
    Items(FetchedItems),
    Error(FetchFailure),
}

/// `fetch` returned.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct FetchedItems {
    /// Untrusted until validated.
    #[ts(type = "unknown[]")]
    pub items: Vec<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_refresh_ms: Option<f64>,
}

/// `fetch` threw: an `HttpError`'s data, or just a message.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct FetchFailure {
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<HttpErrorKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub retry_after_ms: Option<u64>,
}
