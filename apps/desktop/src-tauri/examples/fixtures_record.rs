//! `pnpm fixtures:record <plugin>`: records `fixtures/<plugin>/cases.json` into
//! `fixtures/<plugin>/` through the core's HTTP client. By hand only, never in CI.
//!
//! An example, not a binary in src/bin, so it never ships inside the app. It finds the repo from
//! where it was built, so run it through `pnpm fixtures:record` from the repo.

use std::path::PathBuf;
use std::process::ExitCode;

use open_ticker_lib::fixtures::{self, RecordError};
use open_ticker_lib::model::manifest::PluginManifest;
use open_ticker_lib::net::HttpClient;

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("fixtures:record: {err}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), RecordError> {
    let plugin = std::env::args()
        .nth(1)
        .ok_or_else(|| RecordError("usage: pnpm fixtures:record <plugin>".into()))?;
    // Joined into paths below: only a plugin id, never `../somewhere`.
    if !plugin
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        || plugin.is_empty()
    {
        return Err(RecordError(format!("{plugin:?} isn't a plugin id")));
    }
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let root = root.canonicalize().unwrap_or(root);
    let read = |path: PathBuf| {
        std::fs::read_to_string(&path)
            .map_err(|err| RecordError(format!("{}: {err}", path.display())))
    };
    let manifest = PluginManifest::parse(&read(
        root.join("plugins").join(&plugin).join("plugin.json"),
    )?)
    .map_err(|err| RecordError(err.to_string()))?;
    if manifest.id != plugin {
        return Err(RecordError(format!(
            "plugins/{plugin}/plugin.json has id {:?}",
            manifest.id
        )));
    }
    let out = root.join("fixtures").join(&plugin);
    let cases = fixtures::parse_cases(&read(out.join("cases.json"))?)?;
    let http = HttpClient::new().map_err(|err| RecordError(err.to_string()))?;
    let written = fixtures::record(&manifest, &cases, &out, &fixtures::today(), &http).await?;
    for file in &written {
        println!("recorded {} (HTTP {})", file.path.display(), file.status);
    }
    println!(
        "Check them for anything personal, then add a row per file to fixtures/{plugin}/README.md."
    );
    Ok(())
}
