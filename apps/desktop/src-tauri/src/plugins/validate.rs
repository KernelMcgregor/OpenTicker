//! Plugin output is untrusted (CLAUDE.md, "Data from sources is untrusted"; ADR 0014): items are
//! capped and checked here before anything caches or shows them.

use std::collections::HashSet;

use serde_json::{Map, Value};

use crate::model::item::{ItemContent, TickerItem};

/// The most items one fetch may return; the rest are dropped.
pub const MAX_ITEMS: usize = 500;

/// The longest any string in an item may be, in characters.
pub const MAX_STRING: usize = 512;

/// The longest click or logo URL kept. A URL is never truncated (that would point somewhere
/// else): a longer one is dropped.
pub const MAX_URL: usize = 2048;

/// The longest group label, in characters: it's a separator on the strip.
pub const MAX_GROUP: usize = 32;

/// The range plugins may set `priority` in. Higher is shown first; anything that interrupts is
/// gated by the user's settings, not by how high a plugin bids (Phase 7).
pub const PRIORITY_RANGE: (i32, i32) = (-10, 10);

/// The valid items in `raw`, at most [`MAX_ITEMS`]:
/// - every string capped and stripped of control characters;
/// - `source` set to `plugin`;
/// - a `url` or logo URL that isn't http(s), or is too long, removed;
/// - `group` capped and `priority` clamped;
/// - items with an empty or repeated `id` dropped.
///
/// An item of a kind this version doesn't know becomes a `text` item; one that doesn't parse
/// is dropped on its own, never the whole batch.
pub fn items(plugin: &str, raw: Vec<Value>) -> Vec<TickerItem> {
    let total = raw.len();
    let mut dropped = 0;
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(total.min(MAX_ITEMS));
    for mut value in raw.into_iter().take(MAX_ITEMS) {
        // The plugin can't choose its source: it's set here, before parsing, so a plugin may
        // leave it out.
        if let Some(item) = value.as_object_mut() {
            item.insert("source".into(), Value::String(plugin.to_owned()));
        }
        // The URL is checked whole, before any capping, and then left out of it.
        let url = value.as_object_mut().and_then(|item| take_url(item, "url"));
        // So are logo URLs. A quote's logo may be a key instead (`docs/spec.md`): one that
        // isn't a URL stays, and is capped like any other string.
        let team_logo = |value: &mut Value, side: &str| {
            value
                .get_mut(side)
                .and_then(Value::as_object_mut)
                .and_then(|team| take_url(team, "logo"))
        };
        let home_logo = team_logo(&mut value, "home");
        let away_logo = team_logo(&mut value, "away");
        let quote_logo = value.as_object_mut().and_then(|item| {
            let is_url = item.get("kind").and_then(Value::as_str) == Some("quote")
                && item
                    .get("logo")
                    .and_then(Value::as_str)
                    .is_some_and(|logo| url::Url::parse(logo).is_ok());
            if is_url { take_url(item, "logo") } else { None }
        });
        clean_strings(&mut value);
        // An unknown kind becomes text; anything else that doesn't parse is dropped.
        let Some(mut item) = TickerItem::from_untrusted(value) else {
            dropped += 1;
            continue;
        };
        if item.id.trim().is_empty() || !seen.insert(item.id.clone()) {
            dropped += 1;
            continue;
        }
        item.url = url;
        match &mut item.content {
            ItemContent::Game(game) => {
                game.home.logo = home_logo;
                game.away.logo = away_logo;
            }
            ItemContent::Quote(quote) if quote_logo.is_some() => quote.logo = quote_logo,
            _ => {}
        }
        item.group = item
            .group
            .map(|group| group.chars().take(MAX_GROUP).collect());
        item.priority = item
            .priority
            .map(|p| p.clamp(PRIORITY_RANGE.0, PRIORITY_RANGE.1));
        out.push(item);
    }
    if total > MAX_ITEMS {
        eprintln!("{plugin}: kept the first {MAX_ITEMS} of {total} items");
    }
    if dropped > 0 {
        eprintln!("{plugin}: dropped {dropped} invalid items");
    }
    out
}

/// Takes `key` out of `object`: the URL if it's a string of at most [`MAX_URL`] characters that
/// [`is_http_url`] accepts, otherwise nothing.
fn take_url(object: &mut Map<String, Value>, key: &str) -> Option<String> {
    match object.remove(key) {
        Some(Value::String(url)) if url.chars().count() <= MAX_URL && is_http_url(&url) => {
            Some(url)
        }
        _ => None,
    }
}

/// Caps every string in `value` at [`MAX_STRING`] characters and turns control characters
/// (newlines, bidi overrides and the like) into spaces: they're shown as text, on one line.
fn clean_strings(value: &mut Value) {
    match value {
        Value::String(s) => {
            if s.chars().any(is_unwanted) {
                *s = s
                    .chars()
                    .map(|c| if is_unwanted(c) { ' ' } else { c })
                    .collect();
            }
            if let Some((cut, _)) = s.char_indices().nth(MAX_STRING) {
                s.truncate(cut);
            }
        }
        Value::Array(values) => values.iter_mut().for_each(clean_strings),
        Value::Object(map) => map.values_mut().for_each(clean_strings),
        _ => {}
    }
}

/// Control characters, the bidi controls and marks that can reorder text, and invisible format
/// characters (zero-width spaces and joiners, the byte-order mark).
pub fn is_unwanted(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{061C}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}'
        )
}

pub fn is_http_url(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|url| matches!(url.scheme(), "http" | "https"))
}
