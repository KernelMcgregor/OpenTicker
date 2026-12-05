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
    /// Situation text, e.g. `"2nd & 5 at DET 14"`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub possession: Option<Side>,
    /// First, second, third base occupied.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bases: Option<[bool; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outs: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<Line>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub win_prob: Option<WinProb>,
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
#[ts(export)]
pub struct QuoteItem {
    pub symbol: String,
    pub price: f64,
    pub change: f64,
    pub change_pct: f64,
    /// e.g. `"pre"`, `"open"`, `"after"`, `"closed"`.
    pub market_state: String,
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
}

/// Current weather for one place.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct WeatherItem {
    pub place: String,
    pub temp: f64,
    pub unit: TempUnit,
    /// A sprite name, e.g. `"sun"`, `"rain"`.
    pub icon: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hi: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lo: Option<f64>,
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
#[ts(export)]
pub struct ClockItem {
    pub label: String,
    /// IANA time zone, e.g. `"Europe/Rome"`.
    pub tz: String,
    pub hour12: bool,
}

/// Fixed text, and the fallback for kinds a renderer doesn't know.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, optional_fields)]
pub struct TextItem {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
                },
                away: Team {
                    id: "6".into(),
                    abbreviation: "DAL".into(),
                    name: "Cowboys".into(),
                    score: Some(17),
                    color: None,
                },
                start_time: "2026-12-06T18:00:00Z".into(),
                clock: Some("4:12".into()),
                period: Some("Q3".into()),
                detail: Some("2nd & 5 at DAL 14".into()),
                possession: Some(Side::Home),
                bases: None,
                outs: None,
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
            })))
        };
        assert_json(
            &game,
            json!({
                "id": "test:1", "source": "test", "group": "NFL",
                "url": "https://example.com/game", "updatedAt": 1_765_000_000_000_i64,
                "kind": "game", "league": "nfl", "state": "in",
                "home": { "id": "19", "abbreviation": "NYG", "name": "Giants", "score": 21, "color": "#0b2265" },
                "away": { "id": "6", "abbreviation": "DAL", "name": "Cowboys", "score": 17 },
                "startTime": "2026-12-06T18:00:00Z", "clock": "4:12", "period": "Q3",
                "detail": "2nd & 5 at DAL 14", "possession": "home",
                "line": { "spread": "NYG -3.5", "total": 44.5 },
                "winProb": { "home": 0.62, "away": 0.38, "source": "kalshi" }
            }),
        );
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
            })),
            with(
                json!({ "kind": "quote", "symbol": "AAPL", "price": 231.5, "change": -1.25,
                         "changePct": -0.54, "marketState": "open" }),
            ),
        );
        assert_json(
            &item(ItemContent::Headline(HeadlineItem {
                feed: "NPR".into(),
                title: "Headline".into(),
                age: Some("2h".into()),
            })),
            with(json!({ "kind": "headline", "feed": "NPR", "title": "Headline", "age": "2h" })),
        );
        assert_json(
            &item(ItemContent::Weather(WeatherItem {
                place: "Rome".into(),
                temp: 14.0,
                unit: TempUnit::C,
                icon: "sun".into(),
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
            })),
            with(json!({ "kind": "clock", "label": "TOKYO", "tz": "Asia/Tokyo", "hour12": false })),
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
