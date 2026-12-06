//! Game events (spec, "Game events"; ADR 0031; #47): `score_changed` and `game_final`, found by comparing
//! each fetched game item with its previous version (same source, same id). Source-agnostic: any
//! plugin that returns game items gets them. Nothing here plays them; the interruption queue
//! (#62) listens for the `game:event` event in the ticker.
//!
//! - Nothing fires on first sight of a game, from cached items (startup, a module or page
//!   restart: they reset the source's baseline), or against a version past its `staleAfter`
//!   (the computer slept, or the source was failing). A game missing from an update (one league
//!   failed) is kept until then.
//! - `score_changed` fires when a side's score goes above the highest seen for it, so a
//!   correction that lowers a score, or a stale copy flickering back, never fires. Not before the
//!   game, and not after its final.
//! - `game_final` fires once per game, when it goes from in progress to final. A game seen final
//!   is remembered for a day after it was last seen, across restarts and gaps, so a source
//!   flickering it back to live can't fire it twice.
//! - Neither fires for a game with a status label (postponed, suspended…; ADR 0030).

use std::collections::HashMap;
use std::sync::Arc;

use serde::Serialize;
use ts_rs::TS;

use crate::model::item::{GameItem, GameState, ItemContent, Side, TickerItem};
use crate::scheduler::Update;

/// A change worth an interruption: the `game:event` event's payload (generated to TS as
/// `GameEvent`, ADR 0010). `kind` is the spec's event name.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum GameEvent {
    /// `side` scored: its score is now `score`, up from `previous`.
    ScoreChanged {
        /// The game as it is now.
        item: TickerItem,
        side: Side,
        score: u32,
        previous: u32,
    },
    /// The game is over.
    GameFinal {
        /// The game as it is now.
        item: TickerItem,
    },
}

/// Where events go (the `game:event` event).
pub type EventSink = Arc<dyn Fn(GameEvent) + Send + Sync>;

/// How long a game seen final is remembered after it was last seen.
const FINALS_KEPT_MS: i64 = 24 * 60 * 60 * 1_000;

/// What's remembered of one game.
struct Seen {
    /// In progress and played as scheduled.
    live: bool,
    /// The highest score seen for home and away; `None` until one is known.
    high: [Option<u32>; 2],
    /// When this version turns stale: compared with after that, it's a new baseline.
    stale_after: i64,
}

/// Finds game events in the updates it's shown, in the order they're published.
#[derive(Default)]
pub struct GameEvents {
    /// Each source's games, by item id.
    games: HashMap<String, HashMap<String, Seen>>,
    /// Each source's games seen final, by item id, with when they were last seen.
    finals: HashMap<String, HashMap<String, i64>>,
}

impl GameEvents {
    /// The events in `update`, compared with what its source sent before.
    pub fn observe(&mut self, update: &Update) -> Vec<GameEvent> {
        let mut previous = self.games.remove(&update.source).unwrap_or_default();
        let finals = self.finals.entry(update.source.clone()).or_default();
        finals.retain(|_, seen| update.fetched_at - *seen <= FINALS_KEPT_MS);
        if update.cached {
            return Vec::new();
        }
        let mut events = Vec::new();
        let mut games = HashMap::new();
        for item in &update.items {
            let ItemContent::Game(game) = &item.content else {
                continue;
            };
            let before = previous
                .remove(&item.id)
                .filter(|seen| update.fetched_at <= seen.stale_after);
            let finished = finals.contains_key(&item.id);
            let now = compare(
                before,
                finished,
                item,
                game,
                update.stale_after,
                &mut events,
            );
            if game.state == GameState::Post {
                finals.insert(item.id.clone(), update.fetched_at);
            }
            games.insert(item.id.clone(), now);
        }
        // Missing from this update: kept until stale.
        previous.retain(|_, seen| update.fetched_at <= seen.stale_after);
        games.extend(previous);
        if !games.is_empty() {
            self.games.insert(update.source.clone(), games);
        }
        if finals.is_empty() {
            self.finals.remove(&update.source);
        }
        events
    }
}

/// What to remember of `game` now, pushing what changed since `before` onto `events`.
/// `finished`: the game has been seen final before.
fn compare(
    before: Option<Seen>,
    finished: bool,
    item: &TickerItem,
    game: &GameItem,
    stale_after: i64,
    events: &mut Vec<GameEvent>,
) -> Seen {
    let labelled = game.status_label.is_some();
    // No score before the game means nil–nil.
    let score = |side: Side| {
        let team = if side == Side::Home {
            &game.home
        } else {
            &game.away
        };
        team.score.or((game.state == GameState::Pre).then_some(0))
    };
    let mut now = Seen {
        live: game.state == GameState::In && !labelled,
        high: [score(Side::Home), score(Side::Away)],
        stale_after,
    };
    let Some(before) = before else {
        return now;
    };
    let playing = !finished && !labelled && game.state != GameState::Pre;
    for (i, side) in [Side::Home, Side::Away].into_iter().enumerate() {
        if playing
            && let (Some(previous), Some(score)) = (before.high[i], now.high[i])
            && score > previous
        {
            events.push(GameEvent::ScoreChanged {
                item: item.clone(),
                side,
                score,
                previous,
            });
        }
        now.high[i] = now.high[i].max(before.high[i]);
    }
    if !finished && !labelled && before.live && game.state == GameState::Post {
        events.push(GameEvent::GameFinal { item: item.clone() });
    }
    now
}

#[cfg(test)]
pub(crate) mod tests;
