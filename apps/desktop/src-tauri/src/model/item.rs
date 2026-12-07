//! `TickerItem`: what every plugin returns and the only shape the renderer knows
//! (docs/spec.md, "The item model"; ADR 0004).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// One thing to show on the ticker.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct TickerItem {
    /// Stable across refreshes, e.g. `"espn:nfl:401872932"`.
    pub id: String,
    /// The plugin that produced it.
    pub source: String,
    /// Module label for separators, e.g. `"NFL"`, `"MARKETS"`, `"NEWS"`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Higher is shown first and may interrupt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<i32>,
    /// Click target; http(s) only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// When the data was last fetched, in milliseconds since the Unix epoch.
    #[ts(type = "number")]
    pub updated_at: i64,
    #[serde(flatten)]
    pub content: ItemContent,
}

/// What kind of item it is, and its fields.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ItemContent {
    // Boxed: a game is several times bigger than every other kind.
    Game(Box<GameItem>),
    Quote(QuoteItem),
    Headline(HeadlineItem),
    Weather(WeatherItem),
    Clock(ClockItem),
    Text(TextItem),
}

/// A game in any sport.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct GameItem {
    pub league: String,
    pub state: GameState,
    pub home: Team,
    pub away: Team,
    /// ISO 8601 start time.
    pub start_time: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clock: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub period: Option<String>,
    /// The live situation, e.g. `"2nd & 5"` (football), `"2-1"` (the baseball count). The card
    /// draws it in Title yellow under the period and clock.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// The situation's second line, e.g. `"at DET 14"`, `"1 out"`, `"NYR 5-on-4"`; Small muted
    /// on the card (`docs/design.md`, Game; drawn from #257).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sub_detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub possession: Option<Side>,
    /// First, second, third base occupied.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bases: Option<[bool; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outs: Option<u8>,
    /// Football: the team with the ball is inside the opponent's 20. Its look is #258.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub red_zone: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<Line>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub win_prob: Option<WinProb>,
    /// The game went past regulation (ESPN `status.period` vs regulation periods).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overtime: Option<bool>,
    /// How a final went past regulation, as the source writes it after `Final/`: `"OT"`,
    /// `"2OT"`, `"SO"`, `"10"` (innings). The card shows `F/SO`; without it, `F/OT` or `FINAL`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_note: Option<String>,
    /// A game that isn't being played as scheduled: `"PPD"`, `"CANC"`, `"SUSP"`, `"FFT"`,
    /// `"ABD"`. The card shows it in place of the start time or score, and no score (ADR 0030).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_label: Option<String>,
    /// One TV network, short, e.g. `"CBS"`; shown after the day on the pre-game card.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub broadcast: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum GameState {
    Pre,
    In,
    Post,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Side {
    Home,
    Away,
}

/// One side of a game.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct Team {
    /// Stable within its league, e.g. the source's team id.
    pub id: String,
    /// Short code shown on narrow layouts, e.g. `"NYG"`.
    pub abbreviation: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<u32>,
    /// Team accent color as `#rrggbb`, for the clean style.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Secondary team color as `#rrggbb`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alternate_color: Option<String>,
    /// Team logo; http(s) only (CLAUDE.md, "Data from sources is untrusted").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    /// Win-loss record so far, e.g. `"9-3"`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub record: Option<String>,
    /// Current poll or standings rank, e.g. AP Top 25.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rank: Option<u32>,
}

/// A sportsbook line.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct Line {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spread: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
}

/// Prediction-market win probabilities, 0 to 1.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WinProb {
    pub home: f64,
    pub away: f64,
    pub source: WinProbSource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum WinProbSource {
    Kalshi,
    Polymarket,
}

/// A stock, index or crypto quote.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct QuoteItem {
    pub symbol: String,
    pub price: f64,
    pub change: f64,
    pub change_pct: f64,
    /// e.g. `"pre"`, `"open"`, `"after"`, `"closed"`.
    pub market_state: String,
    /// The company or fund name, e.g. `"Apple Inc."`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// In the quote's currency.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub market_cap: Option<f64>,
    /// A logo URL (http(s) only) or a key into `docs/logos.md`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    /// Position in the user's watchlist, for ordering.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rank: Option<u32>,
    /// A coin: its card shows the name and `24H` instead of a rank (`docs/design.md`, Crypto).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crypto: Option<bool>,
}

/// A news headline. Untrusted text: render it as text only.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct HeadlineItem {
    pub feed: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub age: Option<String>,
    /// What the story is about, for its color on the board (`docs/design.md`, News pages).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<HeadlineCategory>,
}

/// A headline's subject. A name this version doesn't know reads as `unknown` (drawn like no
/// category), so a newer plugin never fails an item over it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum HeadlineCategory {
    Top,
    World,
    Us,
    Politics,
    Business,
    Tech,
    Sports,
    #[serde(other)]
    Unknown,
}

/// Current weather for one place.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct WeatherItem {
    pub place: String,
    pub temp: f64,
    pub unit: TempUnit,
    pub icon: Icon,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hi: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lo: Option<f64>,
}

/// A pictogram the renderer draws (ADR 0016). A name it doesn't know reads as `unknown` and
/// draws no icon, so older and newer plugins never fail an item over it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum Icon {
    Sun,
    Moon,
    Cloud,
    PartlyCloudy,
    Rain,
    Snow,
    Storm,
    Fog,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum TempUnit {
    F,
    C,
}

/// A world clock; the renderer formats the time itself.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct ClockItem {
    pub label: String,
    /// IANA time zone, e.g. `"Europe/Rome"`.
    pub tz: String,
    pub hour12: bool,
    /// Show seconds too, so the renderer ticks every second. Missing means no.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seconds: Option<bool>,
}

/// The item kinds this version knows, as `kind` values. Kept in step with `ItemContent` by a
/// test that fails to compile when a variant is added.
const KNOWN_KINDS: [&str; 6] = ["game", "quote", "headline", "weather", "clock", "text"];

/// Fields an unknown kind's text is taken from, in order.
const TEXT_FIELDS: [&str; 5] = ["title", "text", "label", "name", "headline"];

impl TickerItem {
    /// An item from JSON this version didn't write (a plugin's output, an older or newer cache).
    /// A `kind` this version doesn't know becomes a `text` item from its first title-like field,
    /// so newer data never crashes older code (spec, "The item model"); anything else that
    /// doesn't parse is `None`. It doesn't cap or clean anything: plugin output goes through
    /// `plugins::validate::items`, which does, and calls this.
    pub fn from_untrusted(value: serde_json::Value) -> Option<TickerItem> {
        let kind = value
            .get("kind")
            .and_then(|k| k.as_str())
            .map(str::to_owned);
        match serde_json::from_value::<TickerItem>(value.clone()) {
            Ok(item) => Some(item),
            Err(_) if kind.as_deref().is_some_and(|k| !KNOWN_KINDS.contains(&k)) => {
                let text = TEXT_FIELDS
                    .iter()
                    .find_map(|field| value.get(*field)?.as_str())
                    .filter(|text| !text.trim().is_empty())?
                    .to_owned();
                let mut fallback = serde_json::Map::new();
                for field in ["id", "source", "group", "priority", "url", "updatedAt"] {
                    if let Some(v) = value.get(field) {
                        fallback.insert(field.into(), v.clone());
                    }
                }
                fallback.insert("kind".into(), "text".into());
                fallback.insert("text".into(), text.into());
                serde_json::from_value(fallback.into()).ok()
            }
            Err(_) => None,
        }
    }
}

/// Fixed text, and the fallback for kinds a renderer doesn't know.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct TextItem {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<Icon>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn an_unknown_kind_becomes_text_from_its_first_title_like_field() {
        let base = json!({ "id": "x", "source": "future", "updatedAt": 5, "kind": "hologram",
                           "url": "https://example.com/x", "priority": 2 });
        for field in TEXT_FIELDS {
            let mut value = base.clone();
            value[field] = json!(format!("from {field}"));
            let item = TickerItem::from_untrusted(value).expect(field);
            assert_eq!(
                item.content,
                ItemContent::Text(TextItem {
                    text: format!("from {field}"),
                    icon: None
                })
            );
            assert_eq!(
                (item.id.as_str(), item.updated_at, item.priority),
                ("x", 5, Some(2))
            );
            assert_eq!(item.url.as_deref(), Some("https://example.com/x"));
        }
        // "title" wins over "name".
        let mut both = base.clone();
        both["name"] = json!("name");
        both["title"] = json!("title");
        let ItemContent::Text(text) = TickerItem::from_untrusted(both).unwrap().content else {
            panic!("text");
        };
        assert_eq!(text.text, "title");
    }

    #[test]
    fn icons_round_trip_and_unknown_names_draw_none() {
        for (icon, name) in [
            (Icon::Sun, "sun"),
            (Icon::PartlyCloudy, "partly-cloudy"),
            (Icon::Fog, "fog"),
        ] {
            assert_eq!(serde_json::to_value(icon).unwrap(), json!(name));
            assert_eq!(serde_json::from_value::<Icon>(json!(name)).unwrap(), icon);
        }
        assert_eq!(
            serde_json::from_value::<Icon>(json!("tornado")).unwrap(),
            Icon::Unknown
        );
        // A weather item with a made-up icon still parses.
        let weather = json!({ "id": "w", "source": "s", "updatedAt": 1, "kind": "weather",
                              "place": "ROME", "temp": 20.0, "unit": "C", "icon": "aurora" });
        let item = TickerItem::from_untrusted(weather).unwrap();
        let ItemContent::Weather(w) = item.content else {
            panic!("weather")
        };
        assert_eq!(w.icon, Icon::Unknown);
    }

    #[test]
    fn known_kinds_cover_every_variant() {
        // Adding a variant breaks this match: add its `kind` to KNOWN_KINDS then.
        fn kind(content: &ItemContent) -> &'static str {
            match content {
                ItemContent::Game(_) => "game",
                ItemContent::Quote(_) => "quote",
                ItemContent::Headline(_) => "headline",
                ItemContent::Weather(_) => "weather",
                ItemContent::Clock(_) => "clock",
                ItemContent::Text(_) => "text",
            }
        }
        let text = ItemContent::Text(TextItem {
            text: "t".into(),
            icon: None,
        });
        assert!(KNOWN_KINDS.contains(&kind(&text)));
        assert_eq!(KNOWN_KINDS.len(), 6, "one per ItemContent variant");
    }

    #[test]
    fn an_unknown_kind_with_a_bad_envelope_is_dropped_like_a_known_one() {
        let value = json!({ "id": "x", "source": "s", "updatedAt": 1, "kind": "hologram",
                            "title": "t", "priority": "high" });
        assert_eq!(TickerItem::from_untrusted(value), None);
    }

    #[test]
    fn unknown_kinds_without_text_and_broken_known_kinds_are_dropped() {
        let no_text = json!({ "id": "x", "source": "s", "updatedAt": 1, "kind": "hologram",
                              "title": "  " });
        assert_eq!(TickerItem::from_untrusted(no_text), None);
        // A known kind with a bad field is an error, not a different kind.
        let bad_clock = json!({ "id": "x", "source": "s", "updatedAt": 1, "kind": "clock",
                                "title": "ROME" });
        assert_eq!(TickerItem::from_untrusted(bad_clock), None);
        // No kind at all.
        assert_eq!(
            TickerItem::from_untrusted(json!({ "id": "x", "title": "t" })),
            None
        );
    }

    fn item(content: ItemContent) -> TickerItem {
        TickerItem {
            id: "test:1".into(),
            source: "test".into(),
            group: None,
            priority: None,
            url: None,
            updated_at: 1_765_000_000_000,
            content,
        }
    }

    /// Serializes `value` and checks it's exactly `expected`, then that it reads back the same.
    fn assert_json(value: &TickerItem, expected: serde_json::Value) {
        assert_eq!(serde_json::to_value(value).unwrap(), expected);
        let back: TickerItem = serde_json::from_value(expected).unwrap();
        assert_eq!(&back, value);
    }

    #[test]
    fn a_live_game_matches_the_spec_shape() {
        let game = TickerItem {
            group: Some("NFL".into()),
            url: Some("https://example.com/game".into()),
            ..item(ItemContent::Game(Box::new(GameItem {
                league: "nfl".into(),
                state: GameState::In,
                home: Team {
                    id: "19".into(),
                    abbreviation: "NYG".into(),
                    name: "Giants".into(),
                    score: Some(21),
                    color: Some("#0b2265".into()),
                    alternate_color: Some("#a71930".into()),
                    logo: Some("https://example.com/nyg.png".into()),
                    record: Some("9-3".into()),
                    rank: Some(4),
                },
                away: Team {
                    id: "6".into(),
                    abbreviation: "DAL".into(),
                    name: "Cowboys".into(),
                    score: Some(17),
                    color: None,
                    alternate_color: None,
                    logo: None,
                    record: None,
                    rank: None,
                },
                start_time: "2026-12-06T18:00:00Z".into(),
                clock: Some("4:12".into()),
                period: Some("Q3".into()),
                detail: Some("2nd & 5".into()),
                sub_detail: Some("at DAL 14".into()),
                possession: Some(Side::Home),
                bases: None,
                outs: None,
                red_zone: Some(true),
                line: Some(Line {
                    spread: Some("NYG -3.5".into()),
                    total: Some(44.5),
                    provider: None,
                }),
                win_prob: Some(WinProb {
                    home: 0.62,
                    away: 0.38,
                    source: WinProbSource::Kalshi,
                }),
                overtime: Some(true),
                final_note: Some("2OT".into()),
                status_label: None,
                broadcast: Some("CBS".into()),
            })))
        };
        assert_json(
            &game,
            json!({
                "id": "test:1", "source": "test", "group": "NFL",
                "url": "https://example.com/game", "updatedAt": 1_765_000_000_000_i64,
                "kind": "game", "league": "nfl", "state": "in",
                "home": { "id": "19", "abbreviation": "NYG", "name": "Giants", "score": 21, "color": "#0b2265",
                          "alternateColor": "#a71930", "logo": "https://example.com/nyg.png",
                          "record": "9-3", "rank": 4 },
                "away": { "id": "6", "abbreviation": "DAL", "name": "Cowboys", "score": 17 },
                "startTime": "2026-12-06T18:00:00Z", "clock": "4:12", "period": "Q3",
                "detail": "2nd & 5", "subDetail": "at DAL 14", "possession": "home",
                "redZone": true,
                "line": { "spread": "NYG -3.5", "total": 44.5 },
                "winProb": { "home": 0.62, "away": 0.38, "source": "kalshi" },
                "overtime": true, "finalNote": "2OT", "broadcast": "CBS"
            }),
        );
    }

    #[test]
    fn a_game_not_played_as_scheduled_keeps_its_state_and_reads_its_label() {
        let item = TickerItem::from_untrusted(json!({
            "id": "test:1", "source": "test", "updatedAt": 1, "kind": "game", "league": "MLB",
            "state": "post", "startTime": "2026-09-27T17:35:00Z", "statusLabel": "CANC",
            "home": { "id": "10", "abbreviation": "NYY", "name": "Yankees" },
            "away": { "id": "1", "abbreviation": "BAL", "name": "Orioles" }
        }))
        .expect("a labelled game parses");
        let ItemContent::Game(game) = item.content else {
            panic!("not a game: {item:?}");
        };
        assert_eq!(game.state, GameState::Post);
        assert_eq!(game.status_label.as_deref(), Some("CANC"));
        assert_eq!(game.final_note, None);
        assert_eq!(game.broadcast, None);
    }

    #[test]
    fn every_other_kind_matches_the_spec_shape() {
        let base = json!({ "id": "test:1", "source": "test", "updatedAt": 1_765_000_000_000_i64 });
        let with = |extra: serde_json::Value| {
            let mut v = base.clone();
            v.as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            v
        };
        assert_json(
            &item(ItemContent::Quote(QuoteItem {
                symbol: "AAPL".into(),
                price: 231.5,
                change: -1.25,
                change_pct: -0.54,
                market_state: "open".into(),
                name: None,
                market_cap: None,
                logo: None,
                rank: None,
                crypto: None,
            })),
            with(
                json!({ "kind": "quote", "symbol": "AAPL", "price": 231.5, "change": -1.25,
                         "changePct": -0.54, "marketState": "open" }),
            ),
        );
        assert_json(
            &item(ItemContent::Quote(QuoteItem {
                symbol: "AAPL".into(),
                price: 231.5,
                change: -1.25,
                change_pct: -0.54,
                market_state: "open".into(),
                name: Some("Apple Inc.".into()),
                market_cap: Some(3_500_000_000_000.0),
                logo: Some("aapl".into()),
                rank: Some(1),
                crypto: None,
            })),
            with(
                json!({ "kind": "quote", "symbol": "AAPL", "price": 231.5, "change": -1.25,
                         "changePct": -0.54, "marketState": "open", "name": "Apple Inc.",
                         "marketCap": 3_500_000_000_000.0, "logo": "aapl", "rank": 1 }),
            ),
        );
        assert_json(
            &item(ItemContent::Quote(QuoteItem {
                symbol: "BTC".into(),
                price: 97_412.0,
                change: 2_292.5,
                change_pct: 2.41,
                market_state: "open".into(),
                name: Some("Bitcoin".into()),
                market_cap: None,
                logo: None,
                rank: None,
                crypto: Some(true),
            })),
            with(
                json!({ "kind": "quote", "symbol": "BTC", "price": 97_412.0, "change": 2_292.5,
                         "changePct": 2.41, "marketState": "open", "name": "Bitcoin",
                         "crypto": true }),
            ),
        );
        assert_json(
            &item(ItemContent::Headline(HeadlineItem {
                feed: "NPR".into(),
                title: "Headline".into(),
                age: Some("2h".into()),
                category: None,
            })),
            with(json!({ "kind": "headline", "feed": "NPR", "title": "Headline", "age": "2h" })),
        );
        assert_json(
            &item(ItemContent::Headline(HeadlineItem {
                feed: "BBC".into(),
                title: "Headline".into(),
                age: None,
                category: Some(HeadlineCategory::Us),
            })),
            with(
                json!({ "kind": "headline", "feed": "BBC", "title": "Headline", "category": "us" }),
            ),
        );
        assert_json(
            &item(ItemContent::Weather(WeatherItem {
                place: "Rome".into(),
                temp: 14.0,
                unit: TempUnit::C,
                icon: Icon::Sun,
                hi: Some(17.0),
                lo: None,
            })),
            with(
                json!({ "kind": "weather", "place": "Rome", "temp": 14.0, "unit": "C",
                         "icon": "sun", "hi": 17.0 }),
            ),
        );
        assert_json(
            &item(ItemContent::Clock(ClockItem {
                label: "TOKYO".into(),
                tz: "Asia/Tokyo".into(),
                hour12: false,
                seconds: None,
            })),
            with(json!({ "kind": "clock", "label": "TOKYO", "tz": "Asia/Tokyo", "hour12": false })),
        );
        assert_json(
            &item(ItemContent::Clock(ClockItem {
                label: "TOKYO".into(),
                tz: "Asia/Tokyo".into(),
                hour12: true,
                seconds: Some(true),
            })),
            with(
                json!({ "kind": "clock", "label": "TOKYO", "tz": "Asia/Tokyo", "hour12": true,
                          "seconds": true }),
            ),
        );
        assert_json(
            &item(ItemContent::Text(TextItem {
                text: "Opening Day in 12 days".into(),
                icon: None,
            })),
            with(json!({ "kind": "text", "text": "Opening Day in 12 days" })),
        );
    }

    #[test]
    fn an_unknown_headline_category_reads_as_unknown() {
        let json = r#"{"id":"h","source":"s","updatedAt":0,"kind":"headline","feed":"X",
            "title":"T","category":"astrology"}"#;
        let parsed: TickerItem = serde_json::from_str(json).unwrap();
        let ItemContent::Headline(headline) = parsed.content else {
            panic!("a headline");
        };
        assert_eq!(headline.category, Some(HeadlineCategory::Unknown));
    }

    #[test]
    fn baseball_bases_are_three_booleans() {
        let json = r#"{"id":"m:1","source":"m","updatedAt":0,"kind":"game","league":"mlb","state":"in",
            "home":{"id":"1","abbreviation":"NYY","name":"Yankees"},
            "away":{"id":"2","abbreviation":"BOS","name":"Red Sox"},
            "startTime":"2026-07-04T23:05:00Z","bases":[true,false,true],"outs":2}"#;
        let parsed: TickerItem = serde_json::from_str(json).unwrap();
        let ItemContent::Game(game) = parsed.content else {
            panic!("not a game")
        };
        assert_eq!(game.bases, Some([true, false, true]));
        assert_eq!(game.outs, Some(2));
    }
}
