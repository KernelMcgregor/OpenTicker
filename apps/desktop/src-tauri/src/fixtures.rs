//! The fixture recorder (`pnpm fixtures:record <plugin>`): saves real responses for a plugin's
//! adapter tests into `fixtures/<plugin>/`, through the core's HTTP client, so the plugin's
//! `plugin.json` hosts, the User-Agent and the rate limits all apply (ADR 0005). Run by hand only;
//! CI never calls a live API.
//!
//! What to record is listed in `fixtures/<plugin>/cases.json`: `[{ "name": "...", "url": "..." }]`.

use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::model::manifest::PluginManifest;
use crate::net::HttpClient;

/// One response to record.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Case {
    /// Kebab-case; the file is `<name>-<yyyy-mm-dd>.<ext>`.
    pub name: String,
    pub url: String,
    /// The file extension, if sniffing the body isn't right: `json`, `xml` or `txt`.
    #[serde(default)]
    pub ext: Option<String>,
}

/// Why recording stopped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordError(pub String);

impl std::fmt::Display for RecordError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for RecordError {}

const EXTENSIONS: [&str; 3] = ["json", "xml", "txt"];

/// Parses and checks a `cases.json`.
pub fn parse_cases(json: &str) -> Result<Vec<Case>, RecordError> {
    let cases: Vec<Case> =
        serde_json::from_str(json).map_err(|err| RecordError(format!("cases.json: {err}")))?;
    for (i, case) in cases.iter().enumerate() {
        if !crate::model::manifest::is_kebab(&case.name) {
            return Err(RecordError(format!(
                "cases.json: name {:?} must be kebab-case",
                case.name
            )));
        }
        if cases[..i].iter().any(|c| c.name == case.name) {
            return Err(RecordError(format!(
                "cases.json: {:?} is listed twice",
                case.name
            )));
        }
        if let Some(ext) = &case.ext
            && !EXTENSIONS.contains(&ext.as_str())
        {
            return Err(RecordError(format!(
                "cases.json: ext {ext:?} must be one of {EXTENSIONS:?}"
            )));
        }
    }
    Ok(cases)
}

/// The extension for `body`: the case's own, else `json` if it parses as JSON (even a bare
/// number), `xml` if it starts with `<`, else `txt`.
pub fn extension(case: &Case, body: &[u8]) -> String {
    if let Some(ext) = &case.ext {
        return ext.clone();
    }
    if serde_json::from_slice::<serde_json::Value>(body).is_ok() {
        return "json".into();
    }
    match body.iter().find(|b| !b.is_ascii_whitespace()) {
        Some(b'<') => "xml".into(),
        _ => "txt".into(),
    }
}

/// `yyyy-mm-dd` for `days` days after 1970-01-01 (proleptic Gregorian; Howard Hinnant's
/// `civil_from_days`).
pub fn date(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// Today's date (UTC), for file names.
pub fn today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    date(i64::try_from(secs / 86_400).unwrap_or(0))
}

/// A file the recorder wrote, and the HTTP status of the response it holds.
#[derive(Debug)]
pub struct Recorded {
    pub path: PathBuf,
    pub status: u16,
}

/// Fetches every case for `plugin` and writes it into `out_dir`, dated `day`. Error responses
/// (404, 500…) are saved too, so adapters can be tested on them (#178). Returns the files
/// written. Stops at the first failure to fetch, before writing anything for that case.
pub async fn record(
    plugin: &PluginManifest,
    cases: &[Case],
    out_dir: &Path,
    day: &str,
    http: &HttpClient,
) -> Result<Vec<Recorded>, RecordError> {
    if plugin.needs_key {
        return Err(RecordError(format!(
            "{} needs a key; recording with keys comes with #158",
            plugin.id
        )));
    }
    if plugin.hosts.is_empty() {
        return Err(RecordError(format!(
            "{} declares no hosts in plugin.json: there's nothing to record",
            plugin.id
        )));
    }
    let hosts: Vec<&str> = plugin.hosts.iter().map(String::as_str).collect();
    let mut written = Vec::new();
    for case in cases {
        let (status, body) = http
            .get_any(&case.url, &hosts)
            .await
            .map_err(|err| RecordError(format!("{}: {err}", case.name)))?;
        let path = out_dir.join(format!("{}-{day}.{}", case.name, extension(case, &body)));
        if path.exists() {
            return Err(RecordError(format!(
                "{} already exists; delete it to record it again today",
                path.display()
            )));
        }
        std::fs::create_dir_all(out_dir).map_err(|err| RecordError(err.to_string()))?;
        std::fs::write(&path, &body).map_err(|err| RecordError(err.to_string()))?;
        written.push(Recorded { path, status });
    }
    Ok(written)
}

#[cfg(test)]
mod tests;
