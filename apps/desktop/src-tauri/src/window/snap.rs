//! Snap presets: place the ticker along an edge, as a centred square, or over the whole work
//! area of its current monitor (docs/spec.md, section 1.2.2).

use crate::window::placement::{self, Placement};

/// Where to snap the ticker.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    Top,
    Bottom,
    Left,
    Right,
    Square,
    FullScreen,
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

/// Height of a top or bottom strip, in points: 16 LED rows at a 3 pt pitch.
pub const STRIP_THICKNESS: f64 = 48.0;
/// Width of a left or right column, in points.
pub const COLUMN_THICKNESS: f64 = 240.0;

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

/// Snaps `window` to `preset` on `monitor`, and shows it. Works in desktop units (points on
/// macOS), so it lands right even when the window's current scale differs from the monitor's.
pub fn apply_on<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    preset: Preset,
    monitor: &tauri::Monitor,
) -> tauri::Result<()> {
    let area = placement::work_area_of(monitor);
    // In points, the monitor's scale is already applied.
    let scale = if placement::IN_POINTS {
        1.0
    } else {
        monitor.scale_factor()
    };
    let rect = preset_rect(
        preset,
        Rect {
            x: area.x.round() as i32,
            y: area.y.round() as i32,
            width: area.width.round() as u32,
            height: area.height.round() as u32,
        },
        scale,
    );
    placement::write(
        window,
        Placement {
            x: f64::from(rect.x),
            y: f64::from(rect.y),
            width: f64::from(rect.width),
            height: f64::from(rect.height),
        },
    )?;
    window.show()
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
                height: 96
            }
        );
        assert_eq!(
            preset_rect(Preset::Bottom, RETINA, 2.0),
            Rect {
                x: 0,
                y: 1604,
                width: 2880,
                height: 96
            }
        );
        assert_eq!(
            preset_rect(Preset::Bottom, LEFT_MONITOR, 1.0),
            Rect {
                x: -1920,
                y: 992,
                width: 1920,
                height: 48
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
        assert_eq!(preset_rect(Preset::Top, area, 1.5).height, 72);
        assert_eq!(preset_rect(Preset::Left, area, 1.25).width, 300);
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
}
