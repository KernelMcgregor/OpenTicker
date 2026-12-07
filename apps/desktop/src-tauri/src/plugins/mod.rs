//! The plugin bridge (ADR 0014): built-in plugins run in a Web Worker in the ticker window; the
//! core decides when, does their HTTP for their declared hosts only, and validates what they
//! return.

pub mod bridge;
pub mod contract;
pub mod validate;

use std::sync::Arc;

pub use bridge::{Bridge, Dispatch, FETCH_TIMEOUT, WorkerSource};

use crate::model::manifest::PluginManifest;

/// The built-in plugins' manifests, embedded at build time.
const BUILT_IN: &[&str] = &[
    include_str!("../../../../../plugins/clocks/plugin.json"),
    include_str!("../../../../../plugins/rss-headlines/plugin.json"),
    include_str!("../../../../../plugins/espn-scores/plugin.json"),
    include_str!("../../../../../plugins/yahoo-stocks/plugin.json"),
];

/// The built-in plugins. A manifest that doesn't validate is a build bug (a test checks every one),
/// so it's skipped with a log line rather than taking the app down.
pub fn built_in() -> Vec<Arc<PluginManifest>> {
    BUILT_IN
        .iter()
        .filter_map(|json| match PluginManifest::parse(json) {
            Ok(manifest) => Some(Arc::new(manifest)),
            Err(err) => {
                eprintln!("skipping a built-in plugin: {err}");
                None
            }
        })
        .collect()
}

#[cfg(test)]
mod tests;
