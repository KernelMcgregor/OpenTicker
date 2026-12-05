//! `plugin.json`: what a plugin declares about itself (plugins/README.md; ADR 0010, ADR 0014).
//! The core trusts only this, never the plugin's code: its hosts are the only ones `ctx.http`
//! reaches, and its minimum is the fastest the scheduler ever runs it.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The most hosts one plugin may declare.
pub const MAX_HOSTS: usize = 16;

/// The fastest any plugin may refresh, in milliseconds.
pub const MIN_REFRESH_MS: u64 = 1_000;

/// The slowest any plugin may refresh, in milliseconds: a day.
pub const MAX_REFRESH_MS: u64 = 24 * 60 * 60 * 1_000;

/// A plugin's `plugin.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
#[schemars(title = "Open Ticker plugin manifest")]
pub struct PluginManifest {
    /// The JSON Schema the file follows, for editors. Ignored by the app.
    #[serde(rename = "$schema", skip_serializing_if = "Option::is_none")]
    #[ts(skip)]
    pub schema: Option<String>,
    /// Kebab-case, unique: the plugin's folder, every item's `source`, and its keychain namespace.
    #[schemars(
        regex(pattern = r"^[a-z0-9]+(-[a-z0-9]+)*$"),
        length(min = 1, max = 64)
    )]
    pub id: String,
    /// Shown in settings, e.g. `"Sports scores (ESPN)"`.
    #[schemars(length(min = 1, max = 64))]
    pub name: String,
    /// The module it fills: `scores`, `lines`, `odds`, `stocks`, `weather`, `headlines`, `clocks`,
    /// or a new one. Kebab-case.
    #[schemars(
        regex(pattern = r"^[a-z0-9]+(-[a-z0-9]+)*$"),
        length(min = 1, max = 64)
    )]
    pub module: String,
    /// The provider within its module, e.g. `"yahoo"`, when a module has several.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(
        regex(pattern = r"^[a-z0-9]+(-[a-z0-9]+)*$"),
        length(min = 1, max = 64)
    )]
    pub provider: Option<String>,
    /// The exact hostnames `ctx.http` may reach (no scheme, port, path or wildcard). Empty for a
    /// plugin with no network, like clocks.
    #[schemars(
        length(max = 16),
        inner(
            regex(
                pattern = r"^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$"
            ),
            length(max = 253)
        )
    )]
    pub hosts: Vec<String>,
    /// Whether it needs an API key from the keychain. Default providers never do (ADR 0006).
    pub needs_key: bool,
    /// The usual refresh interval, when `fetch` doesn't ask for another.
    #[ts(type = "number")]
    #[schemars(range(min = 1000, max = 86_400_000))]
    pub refresh_ms: u64,
    /// The fastest it may ever be refreshed (docs/data-sources.md, "Refresh policy").
    #[ts(type = "number")]
    #[schemars(range(min = 1000, max = 86_400_000))]
    pub min_refresh_ms: u64,
    /// A JSON Schema for its module config in `config.json`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "Record<string, unknown>")]
    pub config_schema: Option<serde_json::Map<String, serde_json::Value>>,
}

/// Why a `plugin.json` was rejected.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManifestError(pub String);

impl std::fmt::Display for ManifestError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "invalid plugin.json: {}", self.0)
    }
}

impl std::error::Error for ManifestError {}

impl PluginManifest {
    /// Parses and validates a `plugin.json`.
    pub fn parse(json: &str) -> Result<Self, ManifestError> {
        let manifest: Self =
            serde_json::from_str(json).map_err(|err| ManifestError(err.to_string()))?;
        manifest.validate()?;
        Ok(manifest)
    }

    /// Checks what serde can't: names, hosts and intervals.
    pub fn validate(&self) -> Result<(), ManifestError> {
        let bad = |msg: String| Err(ManifestError(msg));
        if !is_kebab(&self.id) {
            return bad(format!(
                "id {:?} must be kebab-case, 1 to 64 characters",
                self.id
            ));
        }
        if !(1..=64).contains(&self.name.chars().count())
            || self.name.trim().is_empty()
            || self.name.chars().any(char::is_control)
        {
            return bad("name must be 1 to 64 characters of plain text".into());
        }
        if !is_kebab(&self.module) {
            return bad(format!("module {:?} must be kebab-case", self.module));
        }
        if let Some(provider) = &self.provider
            && !is_kebab(provider)
        {
            return bad(format!("provider {provider:?} must be kebab-case"));
        }
        if self.hosts.len() > MAX_HOSTS {
            return bad(format!("at most {MAX_HOSTS} hosts"));
        }
        for (i, host) in self.hosts.iter().enumerate() {
            if !is_hostname(host) {
                return bad(format!(
                    "host {host:?} must be a lowercase hostname, without scheme, port or path"
                ));
            }
            if self.hosts[..i].contains(host) {
                return bad(format!("host {host:?} is listed twice"));
            }
        }
        if !(MIN_REFRESH_MS..=MAX_REFRESH_MS).contains(&self.min_refresh_ms) {
            return bad(format!(
                "minRefreshMs must be {MIN_REFRESH_MS} to {MAX_REFRESH_MS}"
            ));
        }
        if !(self.min_refresh_ms..=MAX_REFRESH_MS).contains(&self.refresh_ms) {
            return bad(format!(
                "refreshMs must be minRefreshMs ({}) to {MAX_REFRESH_MS}",
                self.min_refresh_ms
            ));
        }
        Ok(())
    }

    /// Whether `ctx.http` may reach `host` for this plugin (exact match, ignoring case). Pass the
    /// parsed URL's normalized host (`Url::host_str()`), never a raw string from the plugin.
    pub fn allows_host(&self, host: &str) -> bool {
        self.hosts.iter().any(|h| h.eq_ignore_ascii_case(host))
    }
}

/// Lowercase letters and digits in words joined by single hyphens, 1 to 64 characters.
pub(crate) fn is_kebab(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.split('-').all(|word| {
            !word.is_empty()
                && word
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

/// A lowercase DNS hostname with at least two labels: no scheme, port, path, wildcard or IP
/// address. The top-level label starts with a letter, as every real one does, which also rules
/// out IPv4 written in hex (`127.0.0.0x1`), which URL parsers turn into an address.
fn is_hostname(s: &str) -> bool {
    let labels: Vec<&str> = s.split('.').collect();
    s.len() <= 253
        && labels.len() >= 2
        && labels
            .last()
            .is_some_and(|tld| tld.starts_with(|c: char| c.is_ascii_lowercase()))
        && labels.iter().all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

#[cfg(test)]
mod tests;
