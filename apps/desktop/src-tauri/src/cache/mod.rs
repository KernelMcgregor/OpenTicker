//! The on-disk cache (ADR 0005; data-sources.md rule 7): HTTP responses with their validators, so
//! a restarted app revalidates instead of refetching, each source's last good items, so the
//! ticker starts instantly and keeps working offline (stale-while-revalidate, rule 1), and logos
//! as downloaded, with their own validators (docs/logos.md, #188).
//!
//! A cache is never worth crashing over: a file that is corrupt or from a newer version is moved
//! aside and a fresh one started; any other failure (locked, unwritable) runs in memory.
//!
//! Responses are keyed by a SHA-256 of their URL: a URL can carry an API key, and keys never
//! touch disk outside the keychain (ADR 0008). A body that echoes a key back is not caught.
//!
//! Schema changes bump [`SCHEMA_VERSION`]; since this is only a cache, an older file may simply be
//! discarded instead of migrated (version 1 gains the `logos` table in place).

use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, ErrorCode, OptionalExtension, params};
use sha2::{Digest, Sha256};

use crate::model::item::TickerItem;

/// Schema version, in SQLite's `user_version`.
const SCHEMA_VERSION: i64 = 2;

/// Responses kept; the least recently fetched are dropped past this.
const MAX_RESPONSES: i64 = 512;

/// Logos kept (at most 512 KB each, most a few KB); the least recently fetched are dropped past
/// this.
const MAX_LOGOS: i64 = 1024;

/// The `logos` table, added in version 2.
const LOGOS_TABLE: &str = "CREATE TABLE logos (
    url TEXT PRIMARY KEY,
    fetched_at INTEGER NOT NULL,
    etag TEXT,
    last_modified TEXT,
    body BLOB NOT NULL
 );
 CREATE INDEX logos_fetched_at ON logos (fetched_at);";

/// A cached HTTP response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CachedResponse {
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub body: Vec<u8>,
    /// Milliseconds since the Unix epoch.
    pub fetched_at: i64,
}

/// A source's last good items.
#[derive(Debug, Clone, PartialEq)]
pub struct CachedItems {
    pub items: Vec<TickerItem>,
    /// Milliseconds since the Unix epoch.
    pub fetched_at: i64,
}

/// Milliseconds since the Unix epoch, now.
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// The row key for `url`: its SHA-256, so the URL (and any key in it) is never stored.
fn key(url: &str) -> String {
    Sha256::digest(url.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Why a cache file couldn't be opened.
#[derive(Debug)]
enum OpenError {
    /// The file is damaged, not a database, or from a newer version: move it aside.
    Bad(String),
    /// Anything else (locked by another instance, unwritable, disk full): leave it alone.
    Other(String),
}

impl From<rusqlite::Error> for OpenError {
    fn from(err: rusqlite::Error) -> Self {
        match err.sqlite_error_code() {
            Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt) => {
                OpenError::Bad(err.to_string())
            }
            _ => OpenError::Other(err.to_string()),
        }
    }
}

/// The cache. Calls are short and synchronous (one connection behind a mutex); async callers
/// should run them on a blocking thread.
pub struct Cache {
    conn: Mutex<Connection>,
}

impl Cache {
    /// Opens (or creates) the cache at `path`, recovering from a bad file.
    pub fn open(path: &Path) -> Self {
        match Self::try_open(path) {
            Ok(conn) => return Cache::from(conn),
            Err(OpenError::Other(err)) => {
                eprintln!(
                    "cache at {} unavailable ({err}); in memory this run",
                    path.display()
                );
                return Self::in_memory();
            }
            Err(OpenError::Bad(err)) => {
                eprintln!(
                    "cache at {} is bad ({err}); starting a new one",
                    path.display()
                );
            }
        }
        move_aside(path);
        match Self::try_open(path) {
            Ok(conn) => Cache::from(conn),
            Err(OpenError::Bad(err) | OpenError::Other(err)) => {
                eprintln!("cache unavailable ({err}); in memory this run");
                Self::in_memory()
            }
        }
    }

    /// A cache that lives only for this run.
    pub fn in_memory() -> Self {
        let conn = Connection::open_in_memory().expect("an in-memory SQLite database");
        init(&conn).expect("a fresh in-memory schema");
        Cache::from(conn)
    }

    fn try_open(path: &Path) -> Result<Connection, OpenError> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let conn = Connection::open(path)?;
        init(&conn)?;
        Ok(conn)
    }

    fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn response(&self, url: &str) -> Option<CachedResponse> {
        self.conn()
            .query_row(
                "SELECT etag, last_modified, body, fetched_at FROM responses WHERE url = ?1",
                params![key(url)],
                |row| {
                    Ok(CachedResponse {
                        etag: row.get(0)?,
                        last_modified: row.get(1)?,
                        body: row.get(2)?,
                        fetched_at: row.get(3)?,
                    })
                },
            )
            .optional()
            .unwrap_or_else(|err| {
                eprintln!("reading a cached response failed: {err}");
                None
            })
    }

    pub fn put_response(&self, url: &str, response: &CachedResponse) {
        let mut conn = self.conn();
        // One transaction: the upsert and any trimming land together.
        let result = conn.transaction().and_then(|tx| {
            tx.execute(
                "INSERT INTO responses (url, fetched_at, etag, last_modified, body)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(url) DO UPDATE SET fetched_at = ?2, etag = ?3, last_modified = ?4,
                 body = ?5",
                params![
                    key(url),
                    response.fetched_at,
                    response.etag,
                    response.last_modified,
                    response.body
                ],
            )?;
            // Trim only when over the cap; the index keeps this off the bodies.
            let count: i64 = tx.query_row("SELECT COUNT(*) FROM responses", [], |r| r.get(0))?;
            if count > MAX_RESPONSES {
                tx.execute(
                    "DELETE FROM responses WHERE url IN
                     (SELECT url FROM responses ORDER BY fetched_at ASC LIMIT ?1)",
                    params![count - MAX_RESPONSES],
                )?;
            }
            tx.commit()
        });
        if let Err(err) = result {
            eprintln!("caching a response failed: {err}");
        }
    }

    pub fn forget_response(&self, url: &str) {
        let result = self
            .conn()
            .execute("DELETE FROM responses WHERE url = ?1", params![key(url)]);
        if let Err(err) = result {
            eprintln!("forgetting a cached response failed: {err}");
        }
    }

    /// Marks `url`'s response as fetched at `at` (a 304 confirmed it), so busy sources aren't
    /// the first trimmed.
    pub fn touch_response(&self, url: &str, at: i64) {
        let result = self.conn().execute(
            "UPDATE responses SET fetched_at = ?2 WHERE url = ?1",
            params![key(url), at],
        );
        if let Err(err) = result {
            eprintln!("touching a cached response failed: {err}");
        }
    }

    /// The logo downloaded from `url`, if cached. Same shape as a response; checked again by the
    /// caller before use.
    pub fn logo(&self, url: &str) -> Option<CachedResponse> {
        self.conn()
            .query_row(
                "SELECT etag, last_modified, body, fetched_at FROM logos WHERE url = ?1",
                params![key(url)],
                |row| {
                    Ok(CachedResponse {
                        etag: row.get(0)?,
                        last_modified: row.get(1)?,
                        body: row.get(2)?,
                        fetched_at: row.get(3)?,
                    })
                },
            )
            .optional()
            .unwrap_or_else(|err| {
                eprintln!("reading a cached logo failed: {err}");
                None
            })
    }

    pub fn put_logo(&self, url: &str, logo: &CachedResponse) {
        let mut conn = self.conn();
        let result = conn.transaction().and_then(|tx| {
            tx.execute(
                "INSERT INTO logos (url, fetched_at, etag, last_modified, body)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(url) DO UPDATE SET fetched_at = ?2, etag = ?3, last_modified = ?4,
                 body = ?5",
                params![
                    key(url),
                    logo.fetched_at,
                    logo.etag,
                    logo.last_modified,
                    logo.body
                ],
            )?;
            let count: i64 = tx.query_row("SELECT COUNT(*) FROM logos", [], |r| r.get(0))?;
            if count > MAX_LOGOS {
                tx.execute(
                    "DELETE FROM logos WHERE url IN
                     (SELECT url FROM logos ORDER BY fetched_at ASC LIMIT ?1)",
                    params![count - MAX_LOGOS],
                )?;
            }
            tx.commit()
        });
        if let Err(err) = result {
            eprintln!("caching a logo failed: {err}");
        }
    }

    /// Marks `url`'s logo as fetched at `at` (a 304 confirmed it): good for another 30 days.
    pub fn touch_logo(&self, url: &str, at: i64) {
        let result = self.conn().execute(
            "UPDATE logos SET fetched_at = ?2 WHERE url = ?1",
            params![key(url), at],
        );
        if let Err(err) = result {
            eprintln!("touching a cached logo failed: {err}");
        }
    }

    /// The last good items for `source`, if any (and if they still parse).
    pub fn items(&self, source: &str) -> Option<CachedItems> {
        let row: Option<(String, i64)> = self
            .conn()
            .query_row(
                "SELECT items, fetched_at FROM items WHERE source = ?1",
                params![source],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .unwrap_or_else(|err| {
                eprintln!("reading cached items for {source} failed: {err}");
                None
            });
        let (json, fetched_at) = row?;
        parse_items(source, &json, fetched_at)
    }

    /// Every source's last good items, for showing at launch.
    pub fn all_items(&self) -> Vec<(String, CachedItems)> {
        let conn = self.conn();
        let rows: Vec<(String, String, i64)> = conn
            .prepare("SELECT source, items, fetched_at FROM items ORDER BY source")
            .and_then(|mut stmt| {
                stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
                    .collect()
            })
            .unwrap_or_else(|err| {
                eprintln!("reading cached items failed: {err}");
                Vec::new()
            });
        rows.into_iter()
            .filter_map(|(source, json, at)| {
                parse_items(&source, &json, at).map(|items| (source, items))
            })
            .collect()
    }

    /// Forgets `source`'s items, e.g. when its settings change and they no longer apply.
    pub fn forget_items(&self, source: &str) {
        let result = self
            .conn()
            .execute("DELETE FROM items WHERE source = ?1", params![source]);
        if let Err(err) = result {
            eprintln!("forgetting cached items for {source} failed: {err}");
        }
    }

    pub fn put_items(&self, source: &str, items: &[TickerItem], fetched_at: i64) {
        let json = match serde_json::to_string(items) {
            Ok(json) => json,
            Err(err) => {
                eprintln!("serializing items for {source} failed: {err}");
                return;
            }
        };
        let result = self.conn().execute(
            "INSERT INTO items (source, fetched_at, items) VALUES (?1, ?2, ?3)
             ON CONFLICT(source) DO UPDATE SET fetched_at = ?2, items = ?3",
            params![source, fetched_at, json],
        );
        if let Err(err) = result {
            eprintln!("caching items for {source} failed: {err}");
        }
    }
}

impl From<Connection> for Cache {
    fn from(conn: Connection) -> Self {
        Cache {
            conn: Mutex::new(conn),
        }
    }
}

/// Items as cached, each read on its own: an unknown kind becomes text, a broken item is skipped
/// (logged); `None` if the row isn't a JSON list or none of its items can be read.
fn parse_items(source: &str, json: &str, fetched_at: i64) -> Option<CachedItems> {
    let values: Vec<serde_json::Value> = match serde_json::from_str(json) {
        Ok(values) => values,
        Err(err) => {
            eprintln!("ignoring unreadable cached items for {source}: {err}");
            return None;
        }
    };
    // Item by item, so one an older version can't read (after a downgrade) costs only itself.
    let total = values.len();
    let items: Vec<TickerItem> = values
        .into_iter()
        .filter_map(TickerItem::from_untrusted)
        .collect();
    if items.len() < total {
        eprintln!(
            "skipped {} unreadable cached items for {source}",
            total - items.len()
        );
    }
    // None readable is no cache: the source fetches at once instead of showing nothing first.
    if items.is_empty() && total > 0 {
        return None;
    }
    Some(CachedItems { items, fetched_at })
}

/// Creates or checks the schema. The version is read before anything changes the file; a newer
/// or unknown version is `Bad` (the file gets replaced).
fn init(conn: &Connection) -> Result<(), OpenError> {
    // First, so another instance opening at the same moment waits instead of failing.
    conn.busy_timeout(std::time::Duration::from_millis(500))?;
    let version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if version != 0 && version != 1 && version != SCHEMA_VERSION {
        return Err(OpenError::Bad(format!(
            "cache schema version {version} is not {SCHEMA_VERSION}"
        )));
    }
    conn.pragma_update(None, "journal_mode", "WAL")?;
    // Safe with WAL, and much cheaper than FULL: a crash can lose the last write, not corrupt.
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    if version == 0 {
        // Version 0 with tables in it isn't ours (or is a half-made one): replace it.
        let tables: i64 =
            conn.query_row("SELECT COUNT(*) FROM sqlite_master", [], |row| row.get(0))?;
        if tables > 0 {
            return Err(OpenError::Bad("cache has tables but no version".into()));
        }
        // Tables and version together, so a crash can't leave tables without a version.
        conn.execute_batch(&format!(
            "BEGIN;
             CREATE TABLE responses (
                url TEXT PRIMARY KEY,
                fetched_at INTEGER NOT NULL,
                etag TEXT,
                last_modified TEXT,
                body BLOB NOT NULL
             );
             CREATE INDEX responses_fetched_at ON responses (fetched_at);
             CREATE TABLE items (
                source TEXT PRIMARY KEY,
                fetched_at INTEGER NOT NULL,
                items TEXT NOT NULL
             );
             {LOGOS_TABLE}
             PRAGMA user_version = {SCHEMA_VERSION};
             COMMIT;"
        ))?;
    } else if version == 1 {
        // Version 1 had no logos; its responses and items are kept.
        conn.execute_batch(&format!(
            "BEGIN;
             {LOGOS_TABLE}
             PRAGMA user_version = {SCHEMA_VERSION};
             COMMIT;"
        ))?;
    }
    Ok(())
}

/// Moves a bad cache file aside, with its WAL and shared-memory files (pairing a database with
/// another's WAL corrupts it).
fn move_aside(path: &Path) {
    let stamp = now_ms();
    for suffix in ["", "-wal", "-shm"] {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(suffix);
        let from = path.with_file_name(&name);
        if !from.exists() {
            continue;
        }
        let mut to = name.clone();
        to.push(format!(".bad-{stamp}"));
        if std::fs::rename(&from, from.with_file_name(to)).is_err() {
            let _ = std::fs::remove_file(&from);
        }
    }
}

#[cfg(test)]
mod tests;
