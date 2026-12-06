//! Remembers where each window is and how big, across restarts (docs/spec.md, section 1.2.5;
//! ADR 0012).
//!
//! Placements are stored in the desktop's own units: points on macOS, where windows are laid out
//! in points across screens of different scales, and physical pixels on Windows and Linux, whose
//! desktop coordinates are physical. Storing physical pixels on macOS restores windows off-screen
//! on mixed-DPI setups (#105).
//!
//! A placement is the window's outer position and its inner (content) size, because that's what
//! `set_position` and `set_size` take back; saving the outer size would grow a decorated window by
//! its title bar on every restart.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use crate::TICKER_WINDOW;
use crate::window::snap::{self, Preset};

/// Where a window is and how big, in desktop units.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Placement {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Placement {
    /// Converts a position and size in physical pixels to desktop units, given how many physical
    /// pixels make one desktop unit (the scale factor on macOS, 1 elsewhere).
    pub fn from_physical(x: i32, y: i32, width: u32, height: u32, pixels_per_unit: f64) -> Self {
        Placement {
            x: f64::from(x) / pixels_per_unit,
            y: f64::from(y) / pixels_per_unit,
            width: f64::from(width) / pixels_per_unit,
            height: f64::from(height) / pixels_per_unit,
        }
    }

    /// Whether this is a real placement: finite numbers and at least one unit across. The file is
    /// local but can still be hand-edited or damaged.
    pub fn is_usable(&self) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|n| n.is_finite())
            && self.width >= 1.0
            && self.height >= 1.0
    }
}

/// What to do with a restored placement.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Fit {
    /// It sits inside a monitor's work area.
    Keep,
    /// It hangs off its monitor; use this placement instead.
    Move(Placement),
    /// It's on no monitor at all.
    Lost,
}

/// Checks `placement` against the monitors' `work_areas` (same units).
pub fn fit(placement: Placement, work_areas: &[Placement]) -> Fit {
    // Allow for rounding between units.
    const SLACK: f64 = 1.0;
    let p = placement;
    let inside = |a: &Placement| {
        p.x >= a.x - SLACK
            && p.y >= a.y - SLACK
            && p.x + p.width <= a.x + a.width + SLACK
            && p.y + p.height <= a.y + a.height + SLACK
    };
    if work_areas.iter().any(inside) {
        return Fit::Keep;
    }
    let overlap = |a: &Placement| {
        let w = (p.x + p.width).min(a.x + a.width) - p.x.max(a.x);
        let h = (p.y + p.height).min(a.y + a.height) - p.y.max(a.y);
        w.max(0.0) * h.max(0.0)
    };
    work_areas
        .iter()
        .map(|a| (overlap(a), a))
        .filter(|(area, _)| *area > 0.0)
        .max_by(|(a, _), (b, _)| a.total_cmp(b))
        .map_or(Fit::Lost, |(_, a)| Fit::Move(clamp_into(p, *a)))
}

/// `placement` shrunk to fit `area` if it's bigger, then moved inside it.
pub fn clamp_into(placement: Placement, area: Placement) -> Placement {
    let width = placement.width.min(area.width);
    let height = placement.height.min(area.height);
    Placement {
        x: placement.x.clamp(area.x, area.x + area.width - width),
        y: placement.y.clamp(area.y, area.y + area.height - height),
        width,
        height,
    }
}

/// Saved placements, by window label.
pub type Placements = HashMap<String, Placement>;

/// Reads saved placements, dropping unusable ones; a missing or unreadable file means none.
pub fn load(path: &Path) -> Placements {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Placements::new();
    };
    match serde_json::from_str::<Placements>(&text) {
        Ok(mut placements) => {
            placements.retain(|label, p| {
                let usable = p.is_usable();
                if !usable {
                    eprintln!("ignoring unusable placement for {label}: {p:?}");
                }
                usable
            });
            placements
        }
        Err(err) => {
            eprintln!("ignoring unreadable {}: {err}", path.display());
            Placements::new()
        }
    }
}

/// Writes placements atomically, so a crash mid-write never leaves a half file.
pub fn store(path: &Path, placements: &Placements) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(placements)?)?;
    std::fs::rename(tmp, path)
}

/// Per-window counters for debouncing saves: each move bumps its window's counter, and a pending
/// save runs only if no newer move happened to that window since.
#[derive(Debug, Default)]
pub struct Debounce(Mutex<HashMap<String, u64>>);

impl Debounce {
    /// Records a move of `label` and returns its ticket.
    pub fn bump(&self, label: &str) -> u64 {
        let mut counters = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let n = counters.entry(label.to_owned()).or_insert(0);
        *n += 1;
        *n
    }

    /// Whether `ticket` is still the latest move of `label`.
    pub fn is_latest(&self, label: &str, ticket: u64) -> bool {
        let counters = self.0.lock().unwrap_or_else(|e| e.into_inner());
        counters.get(label) == Some(&ticket)
    }
}

/// Whether this platform's desktop is laid out in points (see the module docs).
pub(crate) const IN_POINTS: bool = cfg!(target_os = "macos");

pub(crate) fn read<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<Placement> {
    let pos = window.outer_position()?;
    let size = window.inner_size()?;
    let per_unit = if IN_POINTS {
        window.scale_factor()?
    } else {
        1.0
    };
    Ok(Placement::from_physical(
        pos.x,
        pos.y,
        size.width,
        size.height,
        per_unit,
    ))
}

/// Moves and sizes `window` to `p`, in desktop units.
pub(crate) fn write<R: Runtime>(window: &WebviewWindow<R>, p: Placement) -> tauri::Result<()> {
    if IN_POINTS {
        window.set_size(tauri::LogicalSize::new(p.width, p.height))?;
        window.set_position(tauri::LogicalPosition::new(p.x, p.y))
    } else {
        let size = tauri::PhysicalSize::new(p.width.round() as u32, p.height.round() as u32);
        window.set_size(size)?;
        window.set_position(tauri::PhysicalPosition::new(
            p.x.round() as i32,
            p.y.round() as i32,
        ))?;
        // On Windows, passing over a monitor with another DPI on the way can rescale the window;
        // setting the size again once it's in place undoes that.
        window.set_size(size)
    }
}

/// A monitor's work area, in desktop units.
pub(crate) fn work_area_of(monitor: &tauri::Monitor) -> Placement {
    let a = monitor.work_area();
    let per_unit = if IN_POINTS {
        monitor.scale_factor()
    } else {
        1.0
    };
    Placement::from_physical(
        a.position.x,
        a.position.y,
        a.size.width,
        a.size.height,
        per_unit,
    )
}

fn work_areas<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<Vec<Placement>> {
    Ok(window
        .available_monitors()?
        .iter()
        .map(work_area_of)
        .collect())
}

/// How long after the last move or resize to save.
const SAVE_DELAY: Duration = Duration::from_secs(1);

/// Saves windows' placements to one file, and restores them on launch.
pub struct Store {
    path: PathBuf,
    /// The file's contents, kept in memory; changed and written under this lock, so saves from
    /// the main thread and from debounced tasks never interleave.
    placements: Mutex<Placements>,
    debounce: Debounce,
}

impl Store {
    pub fn new<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Self> {
        let path = app.path().app_data_dir()?.join("placement.json");
        Ok(Store {
            placements: Mutex::new(load(&path)),
            path,
            debounce: Debounce::default(),
        })
    }

    /// Puts `window` where it was last time, kept on-screen, if anything was saved for it. A lost
    /// ticker snaps to the top of the primary monitor; any other lost window keeps its default.
    pub fn restore<R: Runtime>(&self, window: &WebviewWindow<R>) -> tauri::Result<()> {
        let saved = self
            .placements
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(window.label())
            .copied();
        let Some(saved) = saved else {
            return Ok(());
        };
        match fit(saved, &work_areas(window)?) {
            Fit::Keep => write(window, saved),
            Fit::Move(moved) => write(window, moved),
            Fit::Lost if window.label() == TICKER_WINDOW => match window.primary_monitor()? {
                Some(primary) => snap::apply_on(window, Preset::Top, &primary),
                None => Ok(()),
            },
            Fit::Lost => Ok(()),
        }
    }

    /// Saves the current placement of every window in `labels` now. The file is under 1 KB, so
    /// writing it synchronously stays well inside a frame; at exit it has to be synchronous.
    pub fn save<R: Runtime>(&self, app: &AppHandle<R>, labels: &[&str]) {
        // Read the windows before taking the lock: off the main thread these reads wait for the
        // main thread, which may itself be waiting for this lock (a snap or quit), and deadlock.
        let fresh: Vec<(String, Placement)> = labels
            .iter()
            .filter_map(|label| {
                let window = app.get_webview_window(label)?;
                match read(&window) {
                    Ok(p) if p.is_usable() => Some(((*label).to_owned(), p)),
                    Ok(p) => {
                        eprintln!("not saving unusable placement for {label}: {p:?}");
                        None
                    }
                    Err(err) => {
                        eprintln!("reading {label}'s placement failed: {err}");
                        None
                    }
                }
            })
            .collect();
        let mut placements = self.placements.lock().unwrap_or_else(|e| e.into_inner());
        placements.extend(fresh);
        if let Err(err) = store(&self.path, &placements) {
            eprintln!("saving {} failed: {err}", self.path.display());
        }
    }

    /// Saves `label`'s placement once it has stopped moving for [`SAVE_DELAY`], off the UI thread.
    pub fn save_soon<R: Runtime>(&self, app: &AppHandle<R>, label: &str) {
        let ticket = self.debounce.bump(label);
        let app = app.clone();
        let label = label.to_owned();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(SAVE_DELAY).await;
            let store = app.state::<Store>();
            if store.debounce.is_latest(&label, ticket) {
                store.save(&app, &[label.as_str()]);
                if label == crate::TICKER_WINDOW {
                    // Reads and maybe writes config.json: off the async workers.
                    let app = app.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        crate::window::note_moved(&app);
                        crate::window::snap_to_leds(&app);
                    })
                    .await;
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> Placement {
        Placement {
            x,
            y,
            width,
            height,
        }
    }

    /// The owner's desk, in points: a 1x main screen, a 3440-wide monitor above-left, and a 2x
    /// monitor on the right, each with a 25 pt menu bar.
    fn desk() -> Vec<Placement> {
        vec![
            rect(0.0, 25.0, 1920.0, 1055.0),
            rect(1920.0, -360.0, 3440.0, 1370.0),
            rect(5360.0, 25.0, 1920.0, 1055.0),
        ]
    }

    #[test]
    fn physical_pixels_on_a_2x_screen_become_points() {
        // What #105 got wrong: physical (10720, 50) on a 2x screen is (5360, 25) in points.
        assert_eq!(
            Placement::from_physical(10720, 50, 480, 2110, 2.0),
            rect(5360.0, 25.0, 240.0, 1055.0)
        );
        assert_eq!(
            Placement::from_physical(-1920, 0, 960, 64, 1.0),
            rect(-1920.0, 0.0, 960.0, 64.0)
        );
    }

    #[test]
    fn keeps_a_window_that_fits_a_monitor() {
        let left_column = rect(5360.0, 25.0, 240.0, 1055.0);
        assert_eq!(fit(left_column, &desk()), Fit::Keep);
    }

    #[test]
    fn the_105_restore_is_lost_and_snaps_instead_of_vanishing() {
        // Physical (10720, 50) from the 2x monitor, restored as points: past every screen.
        let off_screen = rect(10720.0, 50.0, 240.0, 1055.0);
        assert_eq!(fit(off_screen, &desk()), Fit::Lost);
    }

    #[test]
    fn pulls_a_half_off_window_back_onto_its_monitor() {
        let hanging = rect(7000.0, 500.0, 960.0, 64.0);
        assert_eq!(
            fit(hanging, &desk()),
            Fit::Move(rect(6320.0, 500.0, 960.0, 64.0))
        );
    }

    #[test]
    fn shrinks_a_window_saved_on_a_bigger_monitor() {
        // A full-width strip from the 3440 monitor, after that monitor is unplugged.
        let wide = rect(-100.0, 25.0, 3440.0, 48.0);
        let laptop = [rect(0.0, 25.0, 1440.0, 875.0)];
        assert_eq!(fit(wide, &laptop), Fit::Move(rect(0.0, 25.0, 1440.0, 48.0)));
    }

    #[test]
    fn picks_the_monitor_it_overlaps_most() {
        // Straddles the 3440 and the 2x monitor, mostly on the 2x one.
        let straddling = rect(5300.0, 100.0, 960.0, 64.0);
        assert_eq!(
            fit(straddling, &desk()),
            Fit::Move(rect(5360.0, 100.0, 960.0, 64.0))
        );
    }

    #[test]
    fn rounding_slack_still_counts_as_inside() {
        let nearly = rect(5359.5, 24.5, 1920.5, 1055.5);
        assert_eq!(fit(nearly, &desk()), Fit::Keep);
    }

    #[test]
    fn no_monitors_means_lost() {
        assert_eq!(fit(rect(0.0, 0.0, 10.0, 10.0), &[]), Fit::Lost);
    }

    #[test]
    fn unusable_placements_are_rejected() {
        assert!(rect(0.0, 0.0, 960.0, 64.0).is_usable());
        assert!(!rect(0.0, 0.0, -960.0, 64.0).is_usable());
        assert!(!rect(0.0, 0.0, 960.0, 0.0).is_usable());
        assert!(!rect(f64::NAN, 0.0, 960.0, 64.0).is_usable());
        assert!(!rect(0.0, f64::INFINITY, 960.0, 64.0).is_usable());
    }

    #[test]
    fn only_the_newest_move_of_a_window_saves() {
        let debounce = Debounce::default();
        let first = debounce.bump("ticker");
        let second = debounce.bump("ticker");
        assert!(!debounce.is_latest("ticker", first));
        assert!(debounce.is_latest("ticker", second));
    }

    #[test]
    fn moving_one_window_doesnt_cancel_anothers_save() {
        let debounce = Debounce::default();
        let ticker = debounce.bump("ticker");
        debounce.bump("settings");
        assert!(debounce.is_latest("ticker", ticker));
        assert!(!debounce.is_latest("ticker", 0));
    }

    #[test]
    fn store_round_trips_and_survives_bad_files() {
        let dir =
            std::env::temp_dir().join(format!("open-ticker-placement-{}", std::process::id()));
        let path = dir.join("placement.json");
        let mut placements = Placements::new();
        placements.insert("ticker".into(), rect(5360.0, 25.0, 240.0, 1055.0));
        store(&path, &placements).unwrap();
        assert_eq!(load(&path), placements);

        std::fs::write(
            &path,
            r#"{"ticker":{"x":0,"y":0,"width":-5,"height":64},"settings":{"x":1,"y":2,"width":720,"height":520}}"#,
        )
        .unwrap();
        let loaded = load(&path);
        assert!(!loaded.contains_key("ticker"));
        assert_eq!(loaded["settings"], rect(1.0, 2.0, 720.0, 520.0));

        std::fs::write(&path, "not json").unwrap();
        assert!(load(&path).is_empty());
        assert!(load(&dir.join("missing.json")).is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
