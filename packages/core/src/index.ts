// @openticker/core: item types, the layout engine and the LED and clean renderers.
// The item types are generated from the Rust model (ADR 0010).

export { type BitmapFont, type Glyph, parseBdf } from "./led/bdf";
export {
  type Canvas2D,
  Compositor,
  DEFAULT_LED_STYLE,
  type DotPath,
  type Layer,
  LED_COLORS,
  type LedGeometry,
  type LedStyle,
  ledColor,
  ledGeometry,
} from "./led/compositor";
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
  type LedLogoOptions,
  LOGO_COLORS,
  LOGO_PIPELINE_VERSION,
  ledLogo,
  NEAR_BLACK_LIFT,
} from "./led/logo";
export {
  DECODE_SCALE,
  type DecodeImage,
  decodeLogo,
  decodeSize,
  decodeWithBitmap,
  type LogoFile,
  MAX_LOGO_BYTES,
  MAX_LOGO_SIDE,
} from "./led/logo-decode";
export {
  CATEGORY_COLORS,
  COLORS,
  LED_SAFE_MIN,
  ledSafe,
  parseHex,
  teamColor,
} from "./led/palette";
export {
  type BadgeTeam,
  drawBadge,
  drawTile,
  type PlaceholderFonts,
  type TileQuote,
} from "./led/placeholder";
export {
  ARROWS,
  type DrawSpriteOptions,
  diamond,
  drawSprite,
  POSSESSION,
  pixelColor,
  type Sprite,
  sprite,
  WEATHER,
  weatherIcon,
} from "./led/sprites";
export { drawText, measureText, type TextStyle } from "./led/text";
export {
  drawPrice,
  drawType,
  type LadderFont,
  measurePrice,
  measureType,
  TYPE_LADDER,
  type Type,
  type TypeLadder,
  type TypeRole,
  type TypeSpec,
  typeLadder,
} from "./led/type";
export {
  type Card,
  type CardContext,
  type CardLayout,
  type CardRows,
  clockCard,
  clockFace,
  fitHeadline,
  gameCard,
  type HeadlineFit,
  headlineCard,
  type LogoLookup,
  layoutCard,
  type NewsPage,
  newsPage,
  newsPageCard,
  teamSpreads,
  teamWinChances,
} from "./render/cards";
export {
  type AnimationSpec,
  CARD_GAP,
  type Channel,
  type ChannelProgram,
  type ChannelSpec,
  type ChannelTape,
  CONTENT_GAP,
  channelProgram,
  channelScroll,
  channelSlide,
  drawSideLabel,
  END_HOLD_S,
  FIRST_HOLD_S,
  layoutTape,
  MAX_TAPE_COLS,
  SHORT_HOLD_S,
  SLIDE_S,
  scrollTravel,
  sideWidth,
  type TapeContext,
  type TapeSpan,
} from "./render/channel";
export { ChannelView } from "./render/channel-view";
export { LedStrip } from "./render/led-strip";
export { Scroller } from "./render/scroller";
export { paintStrip } from "./render/strip";
export {
  MAX_TAPE_BYTES,
  MAX_TILE_PX,
  paintTiles,
  renderPitch,
  scrollAnimation,
  type TapeGeometry,
  TapeView,
  tapeGeometry,
  tileCanvases,
  tiles,
} from "./render/tape-view";
export {
  CLEAN_FONT,
  type CleanCanvas,
  CleanTarget,
  LedTarget,
  type Target,
} from "./render/target";
export * from "./types";
