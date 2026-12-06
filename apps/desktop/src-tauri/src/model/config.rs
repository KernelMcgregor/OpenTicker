//! `config.json`: every setting, in one human-readable file (spec, "The config file"; ADR 0008).
//! Defined here and generated to TypeScript and JSON Schema (ADR 0010). Keys never go in it.
//!
//! Every field has a default, so a partial file works; unknown fields are rejected, so a typo in
//! a hand-edited file is reported instead of silently ignored.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The whole config file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export)]
#[schemars(title = "Open Ticker config")]
pub struct Config {
    /// The JSON Schema the file follows, for editors. Ignored by the app.
    #[serde(rename = "$schema", skip_serializing_if = "Option::is_none")]
    #[ts(skip)]
    pub schema: Option<String>,
    pub window: WindowConfig,
    pub display: DisplayConfig,
    /// How often sources refresh, overall (docs/data-sources.md, "Refresh speed setting").
    pub refresh_speed: RefreshSpeed,
    /// The modules, in the order they're shown.
    pub modules: Vec<ModuleConfig>,
    /// The built-in modules the app has already added to this file. A built-in missing from this
    /// list is added once, on, with its defaults, so a new module shows up after an update; one
    /// you delete afterwards stays deleted (ADR 0024).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub offered_modules: Vec<String>,
    pub profiles: ProfilesConfig,
}

/// Where the ticker sits and how it behaves (spec 1).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export)]
pub struct WindowConfig {
    pub preset: Preset,
    pub layout: Layout,
    pub always_on_top: bool,
    /// Visible on every Space / virtual desktop (macOS; ignored on Windows). On by default, as
    /// the ticker window is in tauri.conf.json.
    pub all_spaces: bool,
    /// The ticker ignores the mouse. It persists: the tray is always there to turn it off.
    pub click_through: bool,
}

impl Default for WindowConfig {
    fn default() -> Self {
        WindowConfig {
            preset: Preset::default(),
            layout: Layout::Auto,
            always_on_top: true,
            all_spaces: true,
            click_through: false,
        }
    }
}

/// A snap preset (spec 1.2.2); `custom` is anywhere the user dragged it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema, Default)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum Preset {
    #[default]
    Top,
    Bottom,
    Left,
    Right,
    Center,
    FullScreen,
    Custom,
}

/// The layout, or `auto` to follow the window's shape (spec 1.1.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum Layout {
    Auto,
    Strip,
    Column,
    Board,
}

/// How items are drawn and moved (spec 2, 3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export)]
pub struct DisplayConfig {
    pub style: Style,
    pub mode: Mode,
    /// Scroll speed in LED pixels per second.
    #[schemars(range(min = 1, max = 400))]
    pub speed: u32,
    /// The board's height in LEDs: 8, 16, 32 or 64 (the renderer's sizes; ADR 0017).
    #[schemars(extend("enum" = [8, 16, 32, 64]))]
    pub led_rows: u32,
    pub led: LedConfig,
}

impl Default for DisplayConfig {
    fn default() -> Self {
        DisplayConfig {
            style: Style::Led,
            mode: Mode::Scroll,
            speed: 32,
            led_rows: 32,
            led: LedConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum Style {
    Led,
    Clean,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum Mode {
    Scroll,
    Board,
    Paged,
}

/// The LED look (spec 3.1.3; design.md; ADR 0013: flat by default; ADR 0017: full color, square).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export)]
pub struct LedConfig {
    pub color: LedColor,
    pub dot: Dot,
    /// Gap between dots, as a fraction of the pitch.
    #[schemars(range(min = 0.0, max = 0.9))]
    pub gap: f64,
    #[schemars(range(min = 0.0, max = 1.0))]
    pub glow: f64,
    /// Brightness of unlit LEDs.
    #[schemars(range(min = 0.0, max = 1.0))]
    pub unlit: f64,
    #[schemars(range(min = 0.0, max = 1.0))]
    pub brightness: f64,
}

impl Default for LedConfig {
    fn default() -> Self {
        LedConfig {
            color: LedColor::Rgb,
            dot: Dot::Square,
            gap: 0.22,
            glow: 0.0,
            unlit: 0.05,
            brightness: 1.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum LedColor {
    Amber,
    Red,
    Green,
    White,
    /// Full color: LEDs show the items' own colors.
    Rgb,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum Dot {
    Round,
    Square,
}

/// The refresh speed setting: one control that scales every source's interval (never below its
/// minimum).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema, Default)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum RefreshSpeed {
    /// Twice as often, for game days.
    Live,
    /// As each source's own interval: the default.
    #[default]
    Normal,
    /// A third as often, for battery.
    Saver,
}

impl RefreshSpeed {
    /// The factor every wait is multiplied by.
    pub fn factor(self) -> f64 {
        match self {
            RefreshSpeed::Live => 0.5,
            RefreshSpeed::Normal => 1.0,
            RefreshSpeed::Saver => 3.0,
        }
    }
}

/// One module: a plugin, whether it's on, and its own settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ModuleConfig {
    /// The plugin id, as in its `plugin.json`.
    #[schemars(
        regex(pattern = r"^[a-z0-9]+(-[a-z0-9]+)*$"),
        length(min = 1, max = 64)
    )]
    pub plugin: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    /// The provider, for modules with several (Phase 5 on).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    /// Providers to fall back to, in order (Phase 5 on).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub fallback: Vec<String>,
    /// The plugin's settings, checked by the plugin (untrusted, like everything it handles).
    #[serde(default)]
    #[ts(type = "unknown")]
    pub config: serde_json::Value,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export)]
pub struct ProfilesConfig {
    pub active: String,
}

impl Default for ProfilesConfig {
    fn default() -> Self {
        ProfilesConfig {
            active: "default".into(),
        }
    }
}

/// Why a config was rejected.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfigError(pub String);

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "invalid config.json: {}", self.0)
    }
}

impl std::error::Error for ConfigError {}

impl Config {
    /// Parses and validates a `config.json`.
    pub fn parse(json: &str) -> Result<Self, ConfigError> {
        let config: Self =
            serde_json::from_str(json).map_err(|err| ConfigError(err.to_string()))?;
        config.validate()?;
        Ok(config)
    }

    /// Checks what serde can't: ranges, ids and duplicates.
    pub fn validate(&self) -> Result<(), ConfigError> {
        let bad = |msg: String| Err(ConfigError(msg));
        let d = &self.display;
        if !(1..=400).contains(&d.speed) {
            return bad("display.speed must be 1 to 400".into());
        }
        if ![8, 16, 32, 64].contains(&d.led_rows) {
            return bad("display.ledRows must be 8, 16, 32 or 64".into());
        }
        let l = &d.led;
        for (name, value, max) in [
            ("gap", l.gap, 0.9),
            ("glow", l.glow, 1.0),
            ("unlit", l.unlit, 1.0),
            ("brightness", l.brightness, 1.0),
        ] {
            if !(0.0..=max).contains(&value) {
                return bad(format!("display.led.{name} must be 0 to {max}"));
            }
        }
        for (i, module) in self.modules.iter().enumerate() {
            if !super::manifest::is_kebab(&module.plugin) {
                return bad(format!(
                    "module plugin {:?} must be kebab-case",
                    module.plugin
                ));
            }
            if self.modules[..i].iter().any(|m| m.plugin == module.plugin) {
                return bad(format!("module {:?} is listed twice", module.plugin));
            }
        }
        if self.profiles.active.trim().is_empty() || self.profiles.active.len() > 64 {
            return bad("profiles.active must be 1 to 64 characters".into());
        }
        Ok(())
    }

    /// The module for `plugin`, if listed.
    pub fn module(&self, plugin: &str) -> Option<&ModuleConfig> {
        self.modules.iter().find(|m| m.plugin == plugin)
    }
}

#[cfg(test)]
mod tests;
