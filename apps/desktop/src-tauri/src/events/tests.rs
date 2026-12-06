use std::path::PathBuf;

use serde_json::Value;

use super::*;
use crate::model::item::{ItemContent, Team, TextItem};

/// One fetched update of `source`'s `items`, at `fetched_at`, stale two minutes later.
fn fetched(source: &str, items: Vec<TickerItem>, fetched_at: i64) -> Update {
    Update {
        source: source.into(),
        items,
        fetched_at,
        stale_after: fetched_at + 120_000,
        cached: false,
        seq: 0,
    }
}

pub(crate) fn team(id: &str, score: Option<u32>) -> Team {
    Team {
        id: id.into(),
        abbreviation: id.to_uppercase(),
        name: id.into(),
        score,
        color: None,
        alternate_color: None,
        logo: None,
        record: None,
        rank: None,
    }
}

/// A game `id` in `state`, home and away scores as given.
pub(crate) fn game(id: &str, state: GameState, home: Option<u32>, away: Option<u32>) -> TickerItem {
    TickerItem {
        id: id.into(),
        source: "scores".into(),
        group: None,
        priority: None,
        url: None,
        updated_at: 0,
        content: ItemContent::Game(Box::new(GameItem {
            league: "nfl".into(),
            state,
            home: team("home", home),
            away: team("away", away),
            start_time: "2026-12-06T18:00Z".into(),
            clock: None,
            period: None,
            detail: None,
            sub_detail: None,
            possession: None,
            bases: None,
            outs: None,
            red_zone: None,
            line: None,
            win_prob: None,
            overtime: None,
            final_note: None,
            status_label: None,
            broadcast: None,
        })),
    }
}

/// Feeds `versions` of one game a minute apart, and returns what each step fired, as short
/// strings: `"score home 7>3"` (side, new score, previous high) or `"final"`.
fn run(versions: &[(GameState, Option<u32>, Option<u32>)]) -> Vec<Vec<String>> {
    let mut events = GameEvents::default();
    versions
        .iter()
        .enumerate()
        .map(|(i, &(state, home, away))| {
            let at = 60_000 * i64::try_from(i).unwrap();
            let update = fetched("scores", vec![game("g", state, home, away)], at);
            events.observe(&update).iter().map(short).collect()
        })
        .collect()
}

/// `n` steps that fired nothing.
fn quiet(n: usize) -> Vec<Vec<String>> {
    vec![Vec::new(); n]
}

fn short(event: &GameEvent) -> String {
    match event {
        GameEvent::ScoreChanged {
            side,
            score,
            previous,
            ..
        } => {
            let side = if *side == Side::Home { "home" } else { "away" };
            format!("score {side} {score}>{previous}")
        }
        GameEvent::GameFinal { .. } => "final".into(),
    }
}

use GameState::{In, Post, Pre};

#[test]
fn nothing_fires_on_first_sight_whatever_the_state() {
    for state in [Pre, In, Post] {
        assert_eq!(run(&[(state, Some(21), Some(14))]), [Vec::<String>::new()]);
    }
}

#[test]
fn a_rising_score_fires_with_the_side_and_the_new_score() {
    let fired = run(&[
        (Pre, None, None),
        (In, Some(0), Some(0)),
        (In, Some(7), Some(0)),
        (In, Some(7), Some(3)),
        (In, Some(7), Some(3)),
    ]);
    assert_eq!(
        fired,
        [
            vec![],
            vec![],
            vec!["score home 7>0".to_owned()],
            vec!["score away 3>0".to_owned()],
            vec![],
        ]
    );
}

#[test]
fn the_first_points_after_kickoff_fire_even_from_a_pre_game_without_scores() {
    assert_eq!(
        run(&[(Pre, None, None), (In, Some(3), None)]),
        [vec![], vec!["score home 3>0".to_owned()]]
    );
}

#[test]
fn both_sides_scoring_between_refreshes_fire_one_event_each() {
    assert_eq!(
        run(&[(In, Some(7), Some(7)), (In, Some(14), Some(10))]),
        [
            vec![],
            vec!["score home 14>7".to_owned(), "score away 10>7".to_owned()]
        ]
    );
}

#[test]
fn a_correction_that_lowers_a_score_never_fires_nor_does_its_return() {
    // ESPN corrects 14 to 13, or a stale CDN copy flickers back: only a new high fires.
    let fired = run(&[
        (In, Some(14), Some(0)),
        (In, Some(13), Some(0)),
        (In, Some(14), Some(0)),
        (In, Some(15), Some(0)),
    ]);
    assert_eq!(
        fired,
        [vec![], vec![], vec![], vec!["score home 15>14".to_owned()]]
    );
}

#[test]
fn a_game_without_a_score_yet_sets_no_baseline_while_live() {
    // Live but scoreless in the feed: the first score seen isn't a change.
    assert_eq!(run(&[(In, None, None), (In, Some(7), None)]), quiet(2));
}

#[test]
fn game_final_fires_once_on_in_to_post_after_a_last_score() {
    let fired = run(&[
        (In, Some(21), Some(17)),
        (Post, Some(24), Some(17)),
        (Post, Some(24), Some(17)),
        // ESPN flickers the state back and forth: still one final.
        (In, Some(24), Some(17)),
        (Post, Some(24), Some(17)),
    ]);
    assert_eq!(
        fired,
        [
            vec![],
            vec!["score home 24>21".to_owned(), "final".to_owned()],
            vec![],
            vec![],
            vec![],
        ]
    );
}

#[test]
fn no_score_changes_after_the_final() {
    // A stat correction after the game isn't a score.
    assert_eq!(
        run(&[(Post, Some(21), Some(17)), (Post, Some(22), Some(17))]),
        quiet(2)
    );
}

#[test]
fn a_game_first_seen_final_never_fires_final() {
    assert_eq!(
        run(&[
            (Post, Some(3), Some(0)),
            (In, Some(3), Some(0)),
            (Post, Some(3), Some(0))
        ]),
        quiet(3)
    );
}

#[test]
fn pre_to_post_is_not_a_final() {
    // Cancelled or postponed games end without being played.
    assert_eq!(run(&[(Pre, None, None), (Post, None, None)]), quiet(2));
}

#[test]
fn cached_items_never_fire_and_reset_the_baseline() {
    let mut events = GameEvents::default();
    let live = |home| vec![game("g", In, Some(home), Some(0))];
    assert!(events.observe(&fetched("scores", live(7), 0)).is_empty());
    // The app restarts, or the page reloads: cached items first, then a refresh.
    let mut cached = fetched("scores", live(7), 0);
    cached.cached = true;
    assert!(events.observe(&cached).is_empty());
    assert!(
        events
            .observe(&fetched("scores", live(14), 1_000))
            .is_empty()
    );
    // From there it compares again.
    assert_eq!(events.observe(&fetched("scores", live(21), 2_000)).len(), 1);
}

#[test]
fn a_stale_previous_version_is_a_new_baseline() {
    // The laptop slept through a quarter: catching up isn't a score.
    let mut events = GameEvents::default();
    let live = |home| vec![game("g", In, Some(home), Some(0))];
    let first = fetched("scores", live(7), 0);
    assert!(events.observe(&first).is_empty());
    let late = fetched("scores", live(21), first.stale_after + 1);
    assert!(events.observe(&late).is_empty());
    // Right on time is fine.
    let next = fetched("scores", live(24), late.stale_after);
    assert_eq!(events.observe(&next).len(), 1);
}

#[test]
fn a_game_missing_from_one_update_is_kept_until_it_turns_stale() {
    // One league's scoreboard failed while the others were read: its games skip an update.
    let mut events = GameEvents::default();
    let live = |home| vec![game("g", In, Some(home), Some(0))];
    let first = fetched("scores", live(7), 0);
    events.observe(&first);
    events.observe(&fetched("scores", Vec::new(), 60_000));
    assert_eq!(
        events.observe(&fetched("scores", live(14), 90_000)).len(),
        1
    );
    // Missing past its own staleAfter: forgotten.
    events.observe(&fetched("scores", Vec::new(), 100_000));
    let late = fetched("scores", live(21), 90_000 + 120_000 + 1);
    assert!(events.observe(&late).is_empty());
}

#[test]
fn a_final_is_remembered_across_restarts_and_gaps() {
    let mut events = GameEvents::default();
    let version = |state| vec![game("g", state, Some(24), Some(17))];
    events.observe(&fetched("scores", version(In), 0));
    assert_eq!(
        events
            .observe(&fetched("scores", version(Post), 60_000))
            .len(),
        1
    );
    // The page reloads (cached items), then ESPN flickers the game back to live and final.
    let mut cached = fetched("scores", version(Post), 60_000);
    cached.cached = true;
    events.observe(&cached);
    events.observe(&fetched("scores", version(In), 70_000));
    assert!(
        events
            .observe(&fetched("scores", version(Post), 80_000))
            .is_empty()
    );
    // After a long sleep too.
    let hours = 3 * 60 * 60 * 1_000;
    events.observe(&fetched("scores", version(In), hours));
    assert!(
        events
            .observe(&fetched("scores", version(Post), hours + 15_000))
            .is_empty()
    );
}

#[test]
fn a_final_is_forgotten_a_day_after_it_was_last_seen() {
    let mut events = GameEvents::default();
    let version = |state| vec![game("g", state, Some(24), Some(17))];
    events.observe(&fetched("scores", version(Post), 0));
    let day = 24 * 60 * 60 * 1_000;
    events.observe(&fetched("scores", Vec::new(), day + 1));
    events.observe(&fetched("scores", version(In), day + 2));
    assert_eq!(
        events
            .observe(&fetched("scores", version(Post), day + 3))
            .len(),
        1
    );
}

/// `item` with a status label (ADR 0030): no scores, as the source sends them.
fn labelled(mut item: TickerItem, label: &str) -> TickerItem {
    if let ItemContent::Game(g) = &mut item.content {
        g.status_label = Some(label.into());
    }
    item
}

#[test]
fn a_game_not_played_as_scheduled_never_fires() {
    // ADR 0030: a labelled game keeps its state, but neither event fires for it.
    let mut events = GameEvents::default();
    let mut at = 0;
    let mut step = |item: TickerItem| {
        at += 60_000;
        events.observe(&fetched("scores", vec![item], at)).len()
    };
    step(game("g", In, Some(3), Some(2)));
    // Suspended mid-game, then canceled: ESPN marks it post.
    assert_eq!(step(labelled(game("g", In, Some(4), Some(2)), "SUSP")), 0);
    assert_eq!(step(labelled(game("g", Post, Some(4), Some(2)), "CANC")), 0);
    // A postponed game going straight to its label.
    step(game("h", In, Some(0), Some(0)));
    assert_eq!(step(labelled(game("h", Post, None, None), "PPD")), 0);
}

#[test]
fn a_suspended_game_resumed_later_fires_from_there() {
    let mut events = GameEvents::default();
    events.observe(&fetched(
        "scores",
        vec![labelled(game("g", In, None, None), "SUSP")],
        0,
    ));
    // Resumed: the first score seen is the baseline, not a change; the final still fires.
    assert!(
        events
            .observe(&fetched(
                "scores",
                vec![game("g", In, Some(3), Some(2))],
                60_000
            ))
            .is_empty()
    );
    let fired = events.observe(&fetched(
        "scores",
        vec![game("g", Post, Some(4), Some(2))],
        120_000,
    ));
    assert_eq!(
        fired.iter().map(short).collect::<Vec<_>>(),
        ["score home 4>3", "final"]
    );
}

#[test]
fn games_are_matched_by_source_and_id() {
    let mut events = GameEvents::default();
    events.observe(&fetched("a", vec![game("g", In, Some(7), Some(0))], 0));
    // Same id from another source: first sight there.
    assert!(
        events
            .observe(&fetched("b", vec![game("g", In, Some(14), Some(0))], 1_000))
            .is_empty()
    );
    // Another source's update leaves this one's games alone.
    assert_eq!(
        events
            .observe(&fetched("a", vec![game("g", In, Some(10), Some(0))], 2_000))
            .len(),
        1
    );
}

#[test]
fn items_that_are_not_games_are_ignored() {
    let mut events = GameEvents::default();
    let text = TickerItem {
        content: ItemContent::Text(TextItem {
            text: "7".into(),
            icon: None,
        }),
        ..game("g", In, None, None)
    };
    events.observe(&fetched("scores", vec![text.clone()], 0));
    assert!(
        events
            .observe(&fetched("scores", vec![text], 1_000))
            .is_empty()
    );
}

#[test]
fn the_event_carries_the_game_as_it_is_now() {
    let mut events = GameEvents::default();
    events.observe(&fetched("scores", vec![game("g", In, Some(0), Some(0))], 0));
    let now = game("g", In, Some(0), Some(6));
    let fired = events.observe(&fetched("scores", vec![now.clone()], 1_000));
    assert_eq!(
        fired,
        [GameEvent::ScoreChanged {
            item: now,
            side: Side::Away,
            score: 6,
            previous: 0,
        }]
    );
}

#[test]
fn serializes_with_the_spec_event_names() {
    let item = game("g", Post, Some(24), Some(17));
    let score = serde_json::to_value(GameEvent::ScoreChanged {
        item: item.clone(),
        side: Side::Home,
        score: 24,
        previous: 21,
    })
    .unwrap();
    assert_eq!(score["kind"], "score_changed");
    assert_eq!(
        (&score["side"], &score["score"], &score["previous"]),
        (&Value::from("home"), &Value::from(24), &Value::from(21))
    );
    assert_eq!(score["item"]["id"], "g");
    let fin = serde_json::to_value(GameEvent::GameFinal { item }).unwrap();
    assert_eq!(fin["kind"], "game_final");
    assert_eq!(fin["item"]["kind"], "game");
}

// A pre → in → post sequence built from real ESPN games in `fixtures/espn-scores/`.

/// The ESPN NFL scoreboard recorded on 2026-12-06, mid-afternoon.
fn nfl_board() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../fixtures/espn-scores/nfl-scoreboard-2026-12-06.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// The board's event `id`.
fn espn_event(board: &Value, id: &str) -> Value {
    board["events"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == id)
        .unwrap()
        .clone()
}

/// A game item from an ESPN event, as the espn-scores plugin makes it (id, state, teams,
/// scores; no score before the game). Only what the detector reads; keep in step with
/// `plugins/espn-scores/src/normalize.ts`.
fn from_espn(event: &Value) -> TickerItem {
    let state = match event["status"]["type"]["state"].as_str().unwrap() {
        "pre" => Pre,
        "in" => In,
        _ => Post,
    };
    let side = |home_away: &str| {
        let c = event["competitions"][0]["competitors"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["homeAway"] == home_away)
            .unwrap();
        let score = c["score"].as_str().unwrap().parse().unwrap();
        Team {
            abbreviation: c["team"]["abbreviation"].as_str().unwrap().into(),
            ..team(
                c["team"]["id"].as_str().unwrap(),
                (state != Pre).then_some(score),
            )
        }
    };
    let mut item = game(
        &format!("espn:nfl:{}", event["id"].as_str().unwrap()),
        state,
        None,
        None,
    );
    item.source = "espn-scores".into();
    if let ItemContent::Game(g) = &mut item.content {
        g.home = side("home");
        g.away = side("away");
    }
    item
}

/// `event` with another event's status (state, clock, period) and the given scores.
fn with_status(event: &Value, status_from: &Value, home: &str, away: &str) -> Value {
    let mut event = event.clone();
    event["status"] = status_from["status"].clone();
    for c in event["competitions"][0]["competitors"]
        .as_array_mut()
        .unwrap()
    {
        c["score"] = if c["homeAway"] == "home" { home } else { away }.into();
    }
    event
}

#[test]
fn a_real_game_from_kickoff_to_the_final() {
    let board = nfl_board();
    // CIN at CLE, live 14–7 when recorded; its status before and after comes from the board's
    // real pre game (MIA at DEN) and its real final (KC at LAR).
    let live = espn_event(&board, "401873097");
    let pre = espn_event(&board, "401873103");
    let fin = espn_event(&board, "401873096");
    let sequence = [
        with_status(&live, &pre, "0", "0"),
        with_status(&live, &live, "0", "0"),
        with_status(&live, &live, "7", "0"),
        with_status(&live, &live, "7", "7"),
        live.clone(), // 14–7, as recorded
        with_status(&live, &live, "14", "7"),
        with_status(&live, &fin, "14", "7"),
        with_status(&live, &fin, "14", "7"),
    ];
    // The rest of the board rides along unchanged.
    let others: Vec<TickerItem> = board["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["id"] != "401873097")
        .map(from_espn)
        .collect();

    let mut events = GameEvents::default();
    let fired: Vec<Vec<String>> = sequence
        .iter()
        .enumerate()
        .map(|(i, event)| {
            let mut items = others.clone();
            items.insert(2, from_espn(event));
            let at = 15_000 * i64::try_from(i).unwrap();
            let fired = events.observe(&fetched("espn-scores", items, at));
            for event in &fired {
                let item = match event {
                    GameEvent::ScoreChanged { item, .. } | GameEvent::GameFinal { item } => item,
                };
                assert_eq!(item.id, "espn:nfl:401873097");
            }
            fired.iter().map(short).collect()
        })
        .collect();
    assert_eq!(
        fired,
        [
            vec![],
            vec![],
            vec!["score home 7>0".to_owned()],
            vec!["score away 7>0".to_owned()],
            vec!["score home 14>7".to_owned()],
            vec![],
            vec!["final".to_owned()],
            vec![],
        ]
    );
    // CLE is home.
    let ItemContent::Game(g) = &from_espn(&live).content else {
        unreachable!()
    };
    assert_eq!(g.home.abbreviation, "CLE");
}

#[test]
fn loading_a_whole_board_of_finals_fires_nothing() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../fixtures/espn-scores/nfl-20261129-2026-12-06.json");
    let board: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let items: Vec<TickerItem> = board["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(from_espn)
        .collect();
    assert_eq!(items.len(), 10);
    let mut events = GameEvents::default();
    assert!(
        events
            .observe(&fetched("espn-scores", items.clone(), 0))
            .is_empty()
    );
    assert!(
        events
            .observe(&fetched("espn-scores", items, 15_000))
            .is_empty()
    );
}
