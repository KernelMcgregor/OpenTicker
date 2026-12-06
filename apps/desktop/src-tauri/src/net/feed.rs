//! RSS and Atom feeds, parsed in the core with `feed-rs` for `ctx.http.getFeed` (ADR 0014,
//! ADR 0022). Plugins get plain text and http(s) links only: feed titles are untrusted and often
//! carry HTML or escaped entities.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plugins::validate::{MAX_STRING, MAX_URL, is_http_url, is_unwanted};

/// The most entries passed on from one feed; real feeds carry 10 to 100.
pub const MAX_ENTRIES: usize = 200;

/// A feed as plugins see it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct Feed {
    /// The feed's own title, as plain text.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// In the feed's order, at most [`MAX_ENTRIES`].
    pub entries: Vec<FeedEntry>,
}

/// One story in a feed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct FeedEntry {
    /// The entry's id (its guid, or one `feed-rs` derives when there is none).
    pub id: String,
    /// Plain text: tags removed, entities decoded, whitespace collapsed. Never empty.
    pub title: String,
    /// The story's page; http(s) only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// When it was published (or else last updated), in milliseconds since the Unix epoch.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(as = "Option<f64>")]
    pub published: Option<i64>,
}

/// Parses an RSS, Atom or JSON Feed document. `None` if it isn't one.
pub fn parse(body: &[u8]) -> Option<Feed> {
    let feed = feed_rs::parser::parse(body).ok()?;
    let entries = feed
        .entries
        .into_iter()
        .filter_map(|entry| {
            let title = plain_text(&entry.title?.content);
            if title.is_empty() {
                return None;
            }
            let link = entry
                .links
                .into_iter()
                .filter(|link| is_http_url(&link.href))
                .filter_map(|link| url::Url::parse(&link.href).ok())
                .map(String::from)
                .find(|href| href.chars().count() <= MAX_URL);
            let published = entry
                .published
                .or(entry.updated)
                .map(|at| at.timestamp().as_millisecond());
            Some(FeedEntry {
                id: capped(entry.id.chars().filter(|&c| !is_unwanted(c)).collect()),
                title,
                link,
                published,
            })
        })
        .take(MAX_ENTRIES)
        .collect();
    Some(Feed {
        title: feed
            .title
            .map(|t| plain_text(&t.content))
            .filter(|t| !t.is_empty()),
        entries,
    })
}

/// `s` cut to [`MAX_STRING`] characters.
fn capped(mut s: String) -> String {
    if let Some((cut, _)) = s.char_indices().nth(MAX_STRING) {
        s.truncate(cut);
    }
    s
}

/// Feed text as plain text on one line: entities decoded (once more than the XML parser did, since
/// titles are often escaped twice), then tags dropped, then control, bidi and invisible format
/// characters and runs of whitespace turned into one space. Linear in the input, which is cut to
/// a few times the output cap first: a hostile title can't stall the core.
pub fn plain_text(text: &str) -> String {
    let text = match text.char_indices().nth(MAX_STRING * 8) {
        Some((cut, _)) => &text[..cut],
        None => text,
    };
    let mut decoded = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        if c == '&'
            && let Some((d, len)) = entity(rest)
        {
            decoded.push(d);
            rest = &rest[len..];
            continue;
        }
        decoded.push(c);
        rest = &rest[c.len_utf8()..];
    }
    let mut out = String::with_capacity(decoded.len());
    let mut rest = decoded.as_str();
    // Once no `>` is left, no later `<` can start a tag: stop looking (keeps this linear).
    let mut closes = true;
    while let Some(c) = rest.chars().next() {
        let tag_start = closes
            && c == '<'
            && rest[1..]
                .chars()
                .next()
                .is_some_and(|n| n.is_ascii_alphabetic() || matches!(n, '/' | '!' | '?'));
        if tag_start {
            match rest.find('>') {
                Some(end) => {
                    rest = &rest[end + 1..];
                    out.push(' ');
                    continue;
                }
                None => closes = false,
            }
        }
        out.push(c);
        rest = &rest[c.len_utf8()..];
    }
    let words: Vec<&str> = out
        .split(|c: char| c.is_whitespace() || is_unwanted(c))
        .filter(|w| !w.is_empty())
        .collect();
    capped(words.join(" "))
}

/// The character an entity at the start of `s` stands for, and the entity's length.
fn entity(s: &str) -> Option<(char, usize)> {
    // Entities are short: look for the `;` in the first 12 characters only.
    let end = s.char_indices().take(12).find(|&(_, c)| c == ';')?.0;
    let name = &s[1..end];
    let c = match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        "ndash" => '–',
        "mdash" => '—',
        "lsquo" => '‘',
        "rsquo" => '’',
        "ldquo" => '“',
        "rdquo" => '”',
        "hellip" => '…',
        _ => {
            let code = match name.strip_prefix('#')? {
                hex if hex.starts_with(['x', 'X']) => u32::from_str_radix(&hex[1..], 16).ok()?,
                dec => dec.parse().ok()?,
            };
            char::from_u32(code)?
        }
    };
    Some((c, end + 1))
}

#[cfg(test)]
mod tests;
