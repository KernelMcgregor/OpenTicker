use std::path::PathBuf;

use super::*;

const RSS: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>NPR &amp; Friends</title>
  <item>
    <title>Senate passes   the bill &lt;b&gt;tonight&lt;/b&gt; - AP News</title>
    <link>https://example.com/a?x=1&amp;y=2</link>
    <guid>a-1</guid>
    <pubDate>Sat, 05 Dec 2026 15:04:05 GMT</pubDate>
  </item>
  <item>
    <title>A link that isn't safe</title>
    <link>javascript:alert(1)</link>
    <guid>b-2</guid>
  </item>
  <item><title>   </title><guid>c-3</guid></item>
</channel></rss>"#;

const ATOM: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>BBC</title><id>urn:bbc</id>
  <updated>2026-12-05T10:00:00Z</updated>
  <entry>
    <title type="html">Storm &amp;amp; floods &amp;#8212; live</title>
    <link rel="alternate" href="https://example.org/storm"/>
    <id>urn:storm</id>
    <updated>2026-12-05T09:30:00Z</updated>
  </entry>
</feed>"#;

#[test]
fn rss_items_become_plain_text_entries() {
    let feed = parse(RSS.as_bytes()).unwrap();
    assert_eq!(feed.title.as_deref(), Some("NPR & Friends"));
    assert_eq!(
        feed.entries,
        [
            FeedEntry {
                id: "a-1".into(),
                title: "Senate passes the bill tonight - AP News".into(),
                link: Some("https://example.com/a?x=1&y=2".into()),
                published: Some(1_796_483_045_000),
            },
            FeedEntry {
                id: "b-2".into(),
                title: "A link that isn't safe".into(),
                link: None,
                published: None,
            },
        ]
    );
}

#[test]
fn atom_entries_fall_back_to_updated_and_decode_twice_escaped_text() {
    let feed = parse(ATOM.as_bytes()).unwrap();
    let entry = &feed.entries[0];
    assert_eq!(entry.title, "Storm & floods — live");
    assert_eq!(entry.link.as_deref(), Some("https://example.org/storm"));
    assert_eq!(entry.published, Some(1_796_463_000_000));
}

#[test]
fn a_hostile_title_is_cleaned_in_linear_time() {
    let start = std::time::Instant::now();
    let out = plain_text(&"<a".repeat(2_500_000));
    assert!(
        start.elapsed() < std::time::Duration::from_secs(1),
        "{:?}",
        start.elapsed()
    );
    assert!(out.chars().count() <= MAX_STRING);
}

#[test]
fn ids_lose_control_characters_and_links_are_normalized() {
    let feed = parse(
        b"<rss version=\"2.0\"><channel><title>T</title><item><title>A</title>\
          <guid>id\xE2\x80\xAEx</guid><link> https://Example.com/a b </link></item></channel></rss>",
    )
    .unwrap();
    assert_eq!(feed.entries[0].id, "idx");
    assert_eq!(
        feed.entries[0].link.as_deref(),
        Some("https://example.com/a%20b")
    );
}

#[test]
fn not_a_feed_is_none() {
    assert_eq!(parse(b"<html><body>Not a feed</body></html>"), None);
    assert_eq!(parse(b"{ broken"), None);
    assert_eq!(parse(b""), None);
}

#[test]
fn entries_are_capped() {
    let items: String = (0..MAX_ENTRIES + 50)
        .map(|i| format!("<item><title>Story {i}</title><guid>{i}</guid></item>"))
        .collect();
    let feed = parse(
        format!("<rss version=\"2.0\"><channel><title>T</title>{items}</channel></rss>").as_bytes(),
    )
    .unwrap();
    assert_eq!(feed.entries.len(), MAX_ENTRIES);
    assert_eq!(feed.entries[0].title, "Story 0");
}

#[test]
fn plain_text_strips_tags_controls_and_bidi_and_caps_length() {
    assert_eq!(plain_text("<p>Hello <i>world</i></p>"), "Hello world");
    assert_eq!(plain_text("1 < 2 &amp;&amp; 3 > 2"), "1 < 2 && 3 > 2");
    assert_eq!(plain_text("a\u{202E}b\nc\td"), "a b c d");
    assert_eq!(
        plain_text("&#x41;&#66;&bogus; &#xFFFFFFFF;"),
        "AB&bogus; &#xFFFFFFFF;"
    );
    assert_eq!(plain_text(&"x".repeat(5000)).chars().count(), MAX_STRING);
    // Escaped twice: the markup still goes, but a lone `<` stays.
    assert_eq!(plain_text("&lt;b&gt;Big&lt;/b&gt; 1 &lt; 2"), "Big 1 < 2");
    // Direction marks, zero-width characters and the byte-order mark go too.
    assert_eq!(plain_text("\u{FEFF}a\u{200B}b\u{200F}c\u{061C}"), "a b c");
    // Multibyte text next to `<` and `&` never splits a character.
    assert_eq!(plain_text("é<é &é€€€€€€€€€€€€;"), "é<é &é€€€€€€€€€€€€;");
}

/// Every recorded feed in `fixtures/rss-headlines/`, parsed, must match the `.feed.json` saved
/// next to it: the TS plugin tests run on those, so they stay tied to real responses. After a
/// parser change, rewrite them with `UPDATE_FIXTURES=1 cargo test` and review the diff.
#[test]
fn recorded_feeds_match_their_parsed_json() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/rss-headlines");
    let update = std::env::var_os("UPDATE_FIXTURES").is_some();
    let files = std::fs::read_dir(&dir).expect("fixtures/rss-headlines exists");
    for path in files.map(|f| f.unwrap().path()) {
        if path.extension().is_none_or(|ext| ext != "xml") {
            continue;
        }
        let body = std::fs::read(&path).unwrap();
        let parsed = parse(&body).map_or(serde_json::Value::Null, |feed| {
            serde_json::to_value(feed).unwrap()
        });
        let json = path.with_extension("feed.json");
        if update {
            let text = serde_json::to_string_pretty(&parsed).unwrap() + "\n";
            std::fs::write(&json, text).unwrap();
            continue;
        }
        let saved = std::fs::read_to_string(&json).unwrap_or_else(|_| {
            panic!("{} is missing: run with UPDATE_FIXTURES=1", json.display())
        });
        assert_eq!(
            parsed,
            serde_json::from_str::<serde_json::Value>(&saved).unwrap(),
            "{} no longer parses to {}",
            path.display(),
            json.display()
        );
    }
}
