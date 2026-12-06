//! Game events (spec, "Interruptions"; #47): `score_changed` and `game_final`, found by comparing
//! each fetched game item with its previous version (same source, same id). Source-agnostic: any
//! plugin that returns game items gets them. Nothing here plays them; the interruption queue
//! (#62) listens for the `game:event` event in the ticker.
//!
//! - Nothing fires on first sight of a game, from cached items (startup, a module or page
//!   restart: they reset the source's baseline), or against a version past its `staleAfter`
//!   (the computer slept, or the source was failing).
//! - `score_changed` fires when a side's score goes above the highest seen for it, so a
//!   correction that lowers a score, or a stale copy flickering back, never fires. Not after the
//!   final, and not before the game.
//! - `game_final` fires once per game, when it goes from in progress to final.
//! - A game missing from its source's update is forgotten.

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

/// What's remembered of one game.
struct Seen {
    state: GameState,
    /// The highest score seen for home and away; `None` until one is known.
    high: [Option<u32>; 2],
    /// Seen final, ever: its final has fired or never will.
    finished: bool,
}

/// What's remembered of one source's last fetched update.
struct Board {
    stale_after: i64,
    games: HashMap<String, Seen>,
}

/// Finds game events in the updates it's shown, in the order they're published.
#[derive(Default)]
pub struct GameEvents {
    boards: HashMap<String, Board>,
}

impl GameEvents {
    /// The events in `update`, compared with its source's previous update.
    pub fn observe(&mut self, update: &Update) -> Vec<GameEvent> {
        let previous = self
            .boards
            .remove(&update.source)
            .filter(|board| update.fetched_at <= board.stale_after);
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
                .as_ref()
                .and_then(|board| board.games.get(&item.id));
            games.insert(item.id.clone(), compare(before, item, game, &mut events));
        }
        if !games.is_empty() {
            self.boards.insert(
                update.source.clone(),
                Board {
                    stale_after: update.stale_after,
                    games,
                },
            );
        }
        events
    }
}

/// What to remember of `game` now, pushing what changed since `before` onto `events`.
fn compare(
    before: Option<&Seen>,
    item: &TickerItem,
    game: &GameItem,
    events: &mut Vec<GameEvent>,
) -> Seen {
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
        state: game.state,
        high: [score(Side::Home), score(Side::Away)],
        finished: game.state == GameState::Post,
    };
    let Some(before) = before else {
        return now;
    };
    let playing = !before.finished && game.state != GameState::Pre;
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
    if !before.finished && before.state == GameState::In && game.state == GameState::Post {
        events.push(GameEvent::GameFinal { item: item.clone() });
    }
    now.finished |= before.finished;
    now
}

#[cfg(test)]
pub(crate) mod tests;
