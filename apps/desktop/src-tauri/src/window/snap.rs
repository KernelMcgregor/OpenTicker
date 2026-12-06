//! Snap presets: place the ticker along an edge, as a centred square, or over the whole work
//! area of its current monitor (docs/spec.md, section 1.2.2).

use crate::model::config;
use crate::window::placement::{self, Placement};

/// Where to snap the ticker.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    Top,
    Bottom,
    Left,
    Right,
    /// A centred square: config.json's `center`.
    Square,
    FullScreen,
}

impl Preset {
    /// The snap for config.json's `window.preset`; `None` for `custom` (wherever it was dragged).
    pub fn from_config(preset: config::Preset) -> Option<Preset> {
        match preset {
            config::Preset::Top => Some(Preset::Top),
            config::Preset::Bottom => Some(Preset::Bottom),
            config::Preset::Left => Some(Preset::Left),
            config::Preset::Right => Some(Preset::Right),
            config::Preset::Center => Some(Preset::Square),
            config::Preset::FullScreen => Some(Preset::FullScreen),
            config::Preset::Custom => None,
        }
    }

    /// This snap as config.json's `window.preset`.
    pub fn to_config(self) -> config::Preset {
        match self {
            Preset::Top => config::Preset::Top,
            Preset::Bottom => config::Preset::Bottom,
            Preset::Left => config::Preset::Left,
            Preset::Right => config::Preset::Right,
            Preset::Square => config::Preset::Center,
            Preset::FullScreen => config::Preset::FullScreen,
        }
    }
}

/// How far a window may be from a preset's rectangle and still count as at it, in desktop units
/// (rounding between points and pixels).
pub const TOLERANCE: f64 = 2.0;

/// Whether placement `p` is `rect`, within [`TOLERANCE`].
pub fn is_close(rect: Rect, p: Placement) -> bool {
    (f64::from(rect.x) - p.x).abs() <= TOLERANCE
        && (f64::from(rect.y) - p.y).abs() <= TOLERANCE
        && (f64::from(rect.width) - p.width).abs() <= TOLERANCE
        && (f64::from(rect.height) - p.height).abs() <= TOLERANCE
}

/// A rectangle in desktop units (points on macOS, physical pixels elsewhere). `x` / `y` can be
/// negative on secondary monitors.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Height of a top or bottom strip, in points: the default 32-row board (ADR 0017) at a 3 pt pitch.
/// A fresh install's ticker is a top strip, so this is the default window height (docs/spec.md, section
/// 1.2.2).
pub const STRIP_THICKNESS: f64 = 96.0;
/// Width of a left or right column, in points.
pub const COLUMN_THICKNESS: f64 = 240.0;

/// The ticker's smallest size in points, as `minWidth` / `minHeight` in tauri.conf.json.
pub const MIN_WIDTH: f64 = 120.0;
pub const MIN_HEIGHT: f64 = 24.0;

/// A `width` x `height` window in device pixels, trimmed to whole LEDs of a `rows`-row board
/// (spec 1.1.3). The pitch is the renderer's: `height / rows` rounded down, at least 1 px. Grows to
/// the next whole LED instead of going under `min_width` x `min_height`, which the OS would undo.
pub fn whole_leds(
    width: u32,
    height: u32,
    rows: u32,
    min_width: u32,
    min_height: u32,
) -> (u32, u32) {
    let rows = rows.max(1);
    let mut pitch = (height / rows).max(1);
    if rows * pitch < min_height {
        pitch = min_height.div_ceil(rows);
    }
    let mut cols = (width / pitch).max(1);
    if cols * pitch < min_width {
        cols = min_width.div_ceil(pitch);
    }
    (cols * pitch, rows * pitch)
}

/// The ticker's rectangle for `preset` inside a monitor's `work_area`, for a monitor with the
/// given `scale` factor (1 when `work_area` is already in points).
///
/// Strips stay wider than 3:1 and columns taller than 1:3, so the layout engine always reads them
/// as a strip and a column (docs/spec.md, section 1.1.2), even on small or scaled screens.
pub fn preset_rect(preset: Preset, work_area: Rect, scale: f64) -> Rect {
    debug_assert!(scale.is_finite() && scale > 0.0, "bad scale factor {scale}");
    let Rect {
        x,
        y,
        width,
        height,
    } = work_area;
    let points = |pt: f64| (pt * scale).round() as u32;
    let strip = points(STRIP_THICKNESS)
        .min(height)
        .min(width.saturating_sub(1) / 3);
    let column = points(COLUMN_THICKNESS)
        .min(width)
        .min(height.saturating_sub(1) / 3);
    // Offsets are at most the work area's size, so they fit in i32 for any real monitor.
    let offset = |n: u32| n as i32;
    match preset {
        Preset::Top => Rect {
            height: strip,
            ..work_area
        },
        Preset::Bottom => Rect {
            y: y + offset(height - strip),
            height: strip,
            ..work_area
        },
        Preset::Left => Rect {
            width: column,
            ..work_area
        },
        Preset::Right => Rect {
            x: x + offset(width - column),
            width: column,
            ..work_area
        },
        Preset::Square => {
            let side = width.min(height) / 2;
            Rect {
                x: x + offset((width - side) / 2),
                y: y + offset((height - side) / 2),
                width: side,
                height: side,
            }
        }
        Preset::FullScreen => work_area,
    }
}

/// Snaps `window` to `preset` on the monitor it's currently on, and shows it.
pub fn apply<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    preset: Preset,
) -> tauri::Result<()> {
    // A hidden window can report no monitor on macOS; snap it onto the primary one then.
    let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) else {
        eprintln!("no monitor found for {}; not snapping", window.label());
        return Ok(());
    };
    apply_on(window, preset, &monitor)
}

/// The rectangle `preset` gives on `monitor`, in desktop units.
fn rect_on(preset: Preset, monitor: &tauri::Monitor) -> Rect {
    let area = placement::work_area_of(monitor);
    // In points, the monitor's scale is already applied.
    let scale = if placement::IN_POINTS {
        1.0
    } else {
        monitor.scale_factor()
    };
    preset_rect(
        preset,
        Rect {
            x: area.x.round() as i32,
            y: area.y.round() as i32,
            width: area.width.round() as u32,
            height: area.height.round() as u32,
        },
        scale,
    )
}

/// Whether `window` is where `preset` puts it on its current monitor.
pub fn is_at<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    preset: Preset,
) -> tauri::Result<bool> {
    let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) else {
        return Ok(true); // Nothing to compare with: leave the preset alone.
    };
    Ok(is_close(
        rect_on(preset, &monitor),
        placement::read(window)?,
    ))
}

/// Snaps `window` to `preset` on `monitor`. It doesn't show the window: a re-snap from a config
/// change must not un-hide a ticker the user hid; the tray's Snap shows it itself. Works in desktop
/// units (points on macOS), so it lands right even when the window's current scale differs from
/// the monitor's.
pub fn apply_on<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    preset: Preset,
    monitor: &tauri::Monitor,
) -> tauri::Result<()> {
    let rect = rect_on(preset, monitor);
    placement::write(
        window,
        Placement {
            x: f64::from(rect.x),
            y: f64::from(rect.y),
            width: f64::from(rect.width),
            height: f64::from(rect.height),
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 1440 x 900 pt laptop screen at 2x, below a 25 pt menu bar, with the Dock at the bottom.
    const RETINA: Rect = Rect {
        x: 0,
        y: 50,
        width: 2880,
        height: 1650,
    };
    /// A 1920 x 1080 monitor at 1x, left of the main one, with a 40 px taskbar.
    const LEFT_MONITOR: Rect = Rect {
        x: -1920,
        y: 0,
        width: 1920,
        height: 1040,
    };

    #[test]
    fn top_and_bottom_are_full_width_strips() {
        assert_eq!(
            preset_rect(Preset::Top, RETINA, 2.0),
            Rect {
                x: 0,
                y: 50,
                width: 2880,
                height: 192
            }
        );
        assert_eq!(
            preset_rect(Preset::Bottom, RETINA, 2.0),
            Rect {
                x: 0,
                y: 1508,
                width: 2880,
                height: 192
            }
        );
        assert_eq!(
            preset_rect(Preset::Bottom, LEFT_MONITOR, 1.0),
            Rect {
                x: -1920,
                y: 944,
                width: 1920,
                height: 96
            }
        );
    }

    #[test]
    fn left_and_right_are_full_height_columns() {
        assert_eq!(
            preset_rect(Preset::Left, LEFT_MONITOR, 1.0),
            Rect {
                x: -1920,
                y: 0,
                width: 240,
                height: 1040
            }
        );
        assert_eq!(
            preset_rect(Preset::Right, LEFT_MONITOR, 1.0),
            Rect {
                x: -240,
                y: 0,
                width: 240,
                height: 1040
            }
        );
    }

    #[test]
    fn square_is_centred_at_half_the_short_side() {
        // Short side 1650 -> 825; centred in 2880 x 1650 starting at y = 50.
        assert_eq!(
            preset_rect(Preset::Square, RETINA, 2.0),
            Rect {
                x: 1027,
                y: 462,
                width: 825,
                height: 825
            }
        );
    }

    #[test]
    fn full_screen_is_the_work_area() {
        assert_eq!(preset_rect(Preset::FullScreen, RETINA, 2.0), RETINA);
        assert_eq!(
            preset_rect(Preset::FullScreen, LEFT_MONITOR, 1.0),
            LEFT_MONITOR
        );
    }

    #[test]
    fn fractional_scale_rounds_to_whole_pixels() {
        let area = Rect {
            x: 0,
            y: 0,
            width: 2560,
            height: 1400,
        };
        assert_eq!(preset_rect(Preset::Top, area, 1.5).height, 144);
        assert_eq!(preset_rect(Preset::Left, area, 1.25).width, 300);
    }

    #[test]
    fn the_default_window_is_32_rows_at_3_pt() {
        // No config.json: the default preset is a top strip, the default board at 3 pt per LED.
        let rows = config::Config::default().display.led_rows;
        assert_eq!(rows, 32);
        let snap = Preset::from_config(config::Preset::default());
        assert_eq!(snap, Some(Preset::Top));
        let laptop = Rect {
            x: 0,
            y: 25,
            width: 1440,
            height: 875,
        };
        let r = preset_rect(Preset::Top, laptop, 1.0);
        assert_eq!(r.height, rows * 3);
        assert_eq!(preset_rect(Preset::Top, RETINA, 2.0).height, rows * 3 * 2);
    }

    #[test]
    fn a_resize_trims_to_whole_leds_at_the_renderers_pitch() {
        // 488 x 101 px at 32 rows: a 3 px pitch, 162 columns.
        assert_eq!(whole_leds(488, 101, 32, 120, 24), (486, 96));
        // Already whole LEDs: unchanged, so a snapped window never snaps again.
        assert_eq!(whole_leds(486, 96, 32, 120, 24), (486, 96));
        assert_eq!(whole_leds(1920, 96, 32, 120, 24), (1920, 96));
        // The default strip on a 2x screen: a 6 px pitch.
        assert_eq!(whole_leds(2881, 197, 32, 240, 48), (2880, 192));
        // 16 rows.
        assert_eq!(whole_leds(961, 50, 16, 120, 24), (960, 48));
    }

    #[test]
    fn a_resize_never_trims_under_the_minimum_size() {
        // 60 px tall at 2x, 32 rows: a 1 px pitch would be 32 px, under the 48 px minimum; grows
        // to a 2 px pitch (64 px).
        assert_eq!(whole_leds(400, 60, 32, 240, 48), (400, 64));
        // 120 px wide at a 7 px pitch: 17 LEDs would be 119 px, under the minimum; 18 LEDs.
        assert_eq!(whole_leds(120, 224, 32, 120, 24), (126, 224));
        // A tiny or empty size still gives at least one LED, and the minimum.
        assert_eq!(whole_leds(0, 0, 32, 120, 24), (120, 32));
        assert_eq!(whole_leds(0, 0, 0, 0, 0), (1, 1));
    }

    #[test]
    fn the_minimum_size_matches_tauri_conf() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let ticker = &conf["app"]["windows"][0];
        assert_eq!(ticker["label"], "ticker");
        assert_eq!(ticker["minWidth"].as_f64(), Some(MIN_WIDTH));
        assert_eq!(ticker["minHeight"].as_f64(), Some(MIN_HEIGHT));
    }

    #[test]
    fn thickness_never_exceeds_a_tiny_work_area() {
        let tiny = Rect {
            x: 0,
            y: 0,
            width: 200,
            height: 40,
        };
        assert_eq!(preset_rect(Preset::Top, tiny, 2.0).height, 40);
    }

    #[test]
    fn columns_stay_taller_than_one_to_three_on_small_scaled_screens() {
        // A 1080p laptop at 150% with a 48 px taskbar: 240 pt would be 360 px, too wide.
        let laptop = Rect {
            x: 0,
            y: 0,
            width: 1920,
            height: 1032,
        };
        for preset in [Preset::Left, Preset::Right] {
            let r = preset_rect(preset, laptop, 1.5);
            assert!(r.height > 3 * r.width, "{preset:?}: {r:?}");
        }
    }

    #[test]
    fn strips_stay_wider_than_three_to_one_on_narrow_screens() {
        let narrow = Rect {
            x: 0,
            y: 0,
            width: 120,
            height: 1000,
        };
        for preset in [Preset::Top, Preset::Bottom] {
            let r = preset_rect(preset, narrow, 1.0);
            assert!(r.width > 3 * r.height, "{preset:?}: {r:?}");
        }
    }

    #[test]
    fn every_snap_maps_to_a_config_preset_and_back() {
        for snap in [
            Preset::Top,
            Preset::Bottom,
            Preset::Left,
            Preset::Right,
            Preset::Square,
            Preset::FullScreen,
        ] {
            assert_eq!(Preset::from_config(snap.to_config()), Some(snap));
        }
        assert_eq!(Preset::from_config(config::Preset::Custom), None);
        assert_eq!(Preset::Square.to_config(), config::Preset::Center);
    }

    #[test]
    fn a_window_counts_as_at_its_preset_within_rounding() {
        let rect = Rect {
            x: 0,
            y: 25,
            width: 1440,
            height: 48,
        };
        let at = |x: f64, y: f64, width: f64, height: f64| Placement {
            x,
            y,
            width,
            height,
        };
        assert!(is_close(rect, at(0.0, 25.0, 1440.0, 48.0)));
        assert!(is_close(rect, at(1.5, 24.0, 1441.0, 49.5)), "rounding");
        assert!(!is_close(rect, at(0.0, 40.0, 1440.0, 48.0)), "dragged down");
        assert!(!is_close(rect, at(0.0, 25.0, 1440.0, 120.0)), "resized");
    }
}
