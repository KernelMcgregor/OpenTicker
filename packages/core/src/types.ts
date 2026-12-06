// The item contract only: what plugins and the SDK need, without the renderer (which needs the
// DOM). Generated from the Rust model (ADR 0010).

export type { AuthHeader } from "./generated/AuthHeader";
export type { AuthQuery } from "./generated/AuthQuery";
// The wire type: the renderer's `Channel` (render/channel.ts) is a channel with its items.
export type { Channel as ChannelConfig } from "./generated/Channel";
export type { ChannelLabel } from "./generated/ChannelLabel";
export type { ClockItem } from "./generated/ClockItem";
export type { Config } from "./generated/Config";
export type { DisplayConfig } from "./generated/DisplayConfig";
export type { Dot } from "./generated/Dot";
export type { Feed } from "./generated/Feed";
export type { FeedEntry } from "./generated/FeedEntry";
export type { FetchedItems } from "./generated/FetchedItems";
export type { FetchFailure } from "./generated/FetchFailure";
export type { FetchRequest } from "./generated/FetchRequest";
export type { GameItem } from "./generated/GameItem";
export type { GameState } from "./generated/GameState";
export type { HeadlineCategory } from "./generated/HeadlineCategory";
export type { HeadlineItem } from "./generated/HeadlineItem";
export type { HttpAuth as WireHttpAuth } from "./generated/HttpAuth";
export type { HttpErrorData } from "./generated/HttpErrorData";
export type { HttpErrorKind } from "./generated/HttpErrorKind";
export type { ItemContent } from "./generated/ItemContent";
export type { ItemsUpdate } from "./generated/ItemsUpdate";
export type { Layout } from "./generated/Layout";
export type { LedColor } from "./generated/LedColor";
export type { LedConfig } from "./generated/LedConfig";
export type { Line } from "./generated/Line";
export type { Mode } from "./generated/Mode";
export type { ModuleConfig } from "./generated/ModuleConfig";
export { PLUGIN_API_VERSION } from "./generated/PluginApiVersion";
export type { PluginManifest } from "./generated/PluginManifest";
export type { PluginResult } from "./generated/PluginResult";
export type { Preset } from "./generated/Preset";
export type { ProfilesConfig } from "./generated/ProfilesConfig";
export type { QuoteItem } from "./generated/QuoteItem";
export type { ReadAs } from "./generated/ReadAs";
export type { Side } from "./generated/Side";
export type { Style } from "./generated/Style";
export type { Team } from "./generated/Team";
export type { TempUnit } from "./generated/TempUnit";
export type { TextItem } from "./generated/TextItem";
export type { TickerItem } from "./generated/TickerItem";
export type { WeatherItem } from "./generated/WeatherItem";
export type { WindowConfig } from "./generated/WindowConfig";
export type { WinProb } from "./generated/WinProb";
export type { WinProbSource } from "./generated/WinProbSource";
