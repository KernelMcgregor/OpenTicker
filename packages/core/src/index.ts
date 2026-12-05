// @openticker/core: item types, the layout engine and the LED and clean renderers.
// The item types are generated from the Rust model (ADR 0010).

export type { ClockItem } from "./generated/ClockItem";
export type { GameItem } from "./generated/GameItem";
export type { GameState } from "./generated/GameState";
export type { HeadlineItem } from "./generated/HeadlineItem";
export type { ItemContent } from "./generated/ItemContent";
export type { Line } from "./generated/Line";
export { PLUGIN_API_VERSION } from "./generated/PluginApiVersion";
export type { QuoteItem } from "./generated/QuoteItem";
export type { Side } from "./generated/Side";
export type { Team } from "./generated/Team";
export type { TempUnit } from "./generated/TempUnit";
export type { TextItem } from "./generated/TextItem";
export type { TickerItem } from "./generated/TickerItem";
export type { WeatherItem } from "./generated/WeatherItem";
export type { WinProb } from "./generated/WinProb";
export type { WinProbSource } from "./generated/WinProbSource";
export { type BitmapFont, type Glyph, parseBdf } from "./led/bdf";
export { Framebuffer, type LedRows, type Rgb } from "./led/framebuffer";
export {
  downsample,
  drawImage,
  fitSize,
  type LedImage,
  MAX_SOURCE_PIXELS,
  type RgbaImage,
} from "./led/image";
export {
  ARROWS,
  type DrawSpriteOptions,
  diamond,
  drawSprite,
  POSSESSION,
  type Sprite,
  sprite,
  WEATHER,
  weatherIcon,
} from "./led/sprites";
export { drawText, measureText } from "./led/text";
