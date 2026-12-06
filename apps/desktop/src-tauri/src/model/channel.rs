//! The channels the ticker plays (docs/design.md, Channels; ADR 0019): the modules that are on, in
//! `config.json`'s order, each labeled as its plugin's `plugin.json` says. A plugin that labels
//! its groups plays one channel per group (one per league, ADR 0032): the ticker splits them.

use serde::Serialize;
use ts_rs::TS;

use super::config::Config;
use super::manifest::{GroupLabel, MAX_CHANNEL_LABEL, MAX_CHANNEL_SHORT, PluginManifest};

/// The label color of a module whose plugin doesn't name one: the board's primary white.
pub const DEFAULT_CHANNEL_COLOR: &str = "#F0F0F5";

/// One channel: a module's items, played with its side label. The `config:channels` event's
/// payload is a list of these, in the order they play.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Channel {
    /// The plugin whose items fill it: every item's `source`.
    pub source: String,
    /// Its name on the 32-row board, e.g. `"TIMES"`.
    pub label: String,
    /// Its name on the 16-row board, e.g. `"TIME"`.
    pub short: String,
    /// The label's color, `#rrggbb`.
    pub color: String,
    /// Set when the source plays one channel per item `group`, in the order its items come: the
    /// groups it labels. A group not listed shows its name in `color`; items without a group play
    /// as `label`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub groups: Option<Vec<GroupLabel>>,
}

/// The enabled modules of `config` whose plugin is in `plugins`, in config order, as channels.
pub fn channels<'a>(
    config: &Config,
    plugins: impl IntoIterator<Item = &'a PluginManifest> + Clone,
) -> Vec<Channel> {
    config
        .modules
        .iter()
        .filter(|module| module.enabled)
        .filter_map(|module| {
            let plugin = plugins
                .clone()
                .into_iter()
                .find(|p| p.id == module.plugin)?;
            Some(match &plugin.channel {
                Some(channel) => Channel {
                    source: plugin.id.clone(),
                    label: channel.label.clone(),
                    short: channel.short.clone(),
                    color: channel.color.clone(),
                    groups: channel.groups.clone(),
                },
                None => {
                    // The module's name: kebab-case, so capitals and spaces once upper-cased.
                    let name = plugin.module.replace('-', " ").to_ascii_uppercase();
                    let cut = |max: usize| name.chars().take(max).collect::<String>();
                    Channel {
                        source: plugin.id.clone(),
                        label: cut(MAX_CHANNEL_LABEL).trim_end().to_owned(),
                        short: cut(MAX_CHANNEL_SHORT).trim_end().to_owned(),
                        color: DEFAULT_CHANNEL_COLOR.into(),
                        groups: None,
                    }
                }
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::config::ModuleConfig;
    use crate::model::manifest::ChannelLabel;

    fn plugin(id: &str, module: &str, channel: Option<(&str, &str, &str)>) -> PluginManifest {
        PluginManifest {
            schema: None,
            id: id.into(),
            name: id.into(),
            module: module.into(),
            provider: None,
            hosts: Vec::new(),
            needs_key: false,
            refresh_ms: 60_000,
            min_refresh_ms: 60_000,
            config_schema: None,
            channel: channel.map(|(label, short, color)| ChannelLabel {
                label: label.into(),
                short: short.into(),
                color: color.into(),
                groups: None,
            }),
        }
    }

    fn module(plugin: &str, enabled: bool) -> ModuleConfig {
        ModuleConfig {
            plugin: plugin.into(),
            enabled,
            provider: None,
            fallback: Vec::new(),
            config: serde_json::json!({}),
        }
    }

    #[test]
    fn plays_the_enabled_modules_in_config_order_with_their_labels() {
        let plugins = [
            plugin("clocks", "clocks", Some(("TIMES", "TIME", "#BE96FF"))),
            plugin(
                "rss-headlines",
                "headlines",
                Some(("NEWS", "NEWS", "#F0F0F5")),
            ),
            plugin("open-meteo", "weather", None),
        ];
        let config = Config {
            modules: vec![
                module("rss-headlines", true),
                module("open-meteo", false),
                module("clocks", true),
                module("not-installed", true),
            ],
            ..Config::default()
        };
        let got = channels(&config, &plugins);
        let summary: Vec<_> = got
            .iter()
            .map(|c| {
                (
                    c.source.as_str(),
                    c.label.as_str(),
                    c.short.as_str(),
                    c.color.as_str(),
                )
            })
            .collect();
        assert_eq!(
            summary,
            [
                ("rss-headlines", "NEWS", "NEWS", "#F0F0F5"),
                ("clocks", "TIMES", "TIME", "#BE96FF"),
            ]
        );
    }

    #[test]
    fn a_plugin_without_a_label_shows_its_module_name_in_white() {
        let plugins = [plugin("odds-x", "prediction-odds", None)];
        let config = Config {
            modules: vec![module("odds-x", true)],
            ..Config::default()
        };
        assert_eq!(
            channels(&config, &plugins),
            [Channel {
                source: "odds-x".into(),
                label: "PREDICTI".into(),
                short: "PRED".into(),
                color: DEFAULT_CHANNEL_COLOR.into(),
                groups: None,
            }]
        );
    }

    #[test]
    fn passes_on_a_plugins_group_labels() {
        let mut scores = plugin("scores-x", "scores", Some(("SCORES", "SCOR", "#F0F0F5")));
        let nfl = GroupLabel {
            group: "NFL".into(),
            label: "NFL".into(),
            short: "NFL".into(),
            color: "#FF463C".into(),
        };
        if let Some(channel) = scores.channel.as_mut() {
            channel.groups = Some(vec![nfl.clone()]);
        }
        let config = Config {
            modules: vec![module("scores-x", true)],
            ..Config::default()
        };
        let got = channels(&config, [&scores]);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].groups, Some(vec![nfl]));
        let json = serde_json::to_value(&got[0]).unwrap();
        assert_eq!(
            json["groups"],
            serde_json::json!([{ "group": "NFL", "label": "NFL", "short": "NFL", "color": "#FF463C" }])
        );
    }

    #[test]
    fn the_built_in_plugins_label_their_channels() {
        let plugins = crate::plugins::built_in();
        let config = Config {
            modules: vec![module("clocks", true), module("rss-headlines", true)],
            ..Config::default()
        };
        let labels: Vec<_> = channels(&config, plugins.iter().map(|p| p.as_ref()))
            .into_iter()
            .map(|c| c.label)
            .collect();
        assert_eq!(labels, ["TIMES", "NEWS"]);
        // Scores play one channel per league, each labeled (ADR 0032).
        let config = Config {
            modules: vec![module("espn-scores", true)],
            ..Config::default()
        };
        let scores = channels(&config, plugins.iter().map(|p| p.as_ref()));
        let groups: Vec<_> = scores[0]
            .groups
            .iter()
            .flatten()
            .map(|g| (g.group.as_str(), g.short.as_str()))
            .collect();
        assert!(groups.contains(&("NFL", "NFL")), "{groups:?}");
        assert!(groups.contains(&("NCAAF", "CFB")), "{groups:?}");
        assert!(groups.contains(&("NCAAB", "CBB")), "{groups:?}");
    }

    #[test]
    fn serializes_as_the_generated_ts_type() {
        let json = serde_json::to_value(Channel {
            source: "clocks".into(),
            label: "TIMES".into(),
            short: "TIME".into(),
            color: "#BE96FF".into(),
            groups: None,
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "source": "clocks", "label": "TIMES", "short": "TIME", "color": "#BE96FF" })
        );
    }
}
