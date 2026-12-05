import type { Rgb } from "../led/framebuffer";
import { ARROWS, weatherIcon } from "../led/sprites";
import type { TickerItem } from "../types";
import type { Target } from "./target";

const LABEL: Rgb = [255, 176, 0];
const VALUE: Rgb = [230, 230, 235];
const UP: Rgb = [40, 210, 90];
const DOWN: Rgb = [240, 60, 50];
const DIM: Rgb = [110, 110, 120];

/** Source text is untrusted: long headlines are cut here (CLAUDE.md). */
const MAX_TEXT = 160;

const cap = (text: string) => {
  const chars = [...text];
  return chars.length > MAX_TEXT ? `${chars.slice(0, MAX_TEXT - 1).join("")}…` : text;
};

/** Formatters by `tz|hour12`, built once: a scrolling strip repaints clocks ~40 times a second. */
const formatters = new Map<string, Intl.DateTimeFormat | null>();

function clockText(tz: string, hour12: boolean, now: Date): string {
  const key = `${tz}|${hour12}`;
  let format = formatters.get(key);
  if (format === undefined) {
    try {
      format = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hour12,
      });
    } catch {
      format = null; // an unknown time zone from source data
    }
    formatters.set(key, format);
  }
  return format ? format.format(now) : "--:--";
}

/**
 * Draws `items` in one row from `x` (in LED units), with a dim separator between them, and returns
 * the total width. A stand-in for the strip layout until the layout engine (#58); like it, it
 * dispatches on `item.kind` only (ADR 0004).
 */
export function paintStrip(
  target: Target,
  items: readonly TickerItem[],
  x: number,
  now: Date,
): number {
  const y = 0;
  let pen = x;
  const text = (s: string, color: Rgb) => {
    pen += target.drawText(pen, y, s, color);
  };
  const icon = (sprite: { width: number; height: number } & Parameters<Target["drawIcon"]>[2]) => {
    target.drawIcon(pen + 1, Math.floor((target.lineHeight - sprite.height) / 2), sprite);
    pen += sprite.width + 2;
  };

  let painted = false;
  for (const item of items) {
    const before = pen;
    // The separator goes in only if this item paints something (unknown kinds don't).
    const separatorAt = pen;
    if (painted) pen += target.measureText("  ·  ");
    switch (item.kind) {
      case "game": {
        const score = (n: number | undefined) => (n === undefined ? "" : ` ${n}`);
        text(cap(item.away.abbreviation), LABEL);
        text(`${score(item.away.score)}  `, VALUE);
        text(cap(item.home.abbreviation), LABEL);
        text(score(item.home.score), VALUE);
        const status = [item.period, item.clock].filter(Boolean).join(" ");
        if (status) text(`  ${cap(status)}`, DIM);
        break;
      }
      case "quote": {
        const up = item.change >= 0;
        text(`${cap(item.symbol)} `, LABEL);
        text(`${item.price.toFixed(2)} `, VALUE);
        icon(up ? ARROWS.up : ARROWS.down);
        text(`${Math.abs(item.changePct).toFixed(1)}%`, up ? UP : DOWN);
        break;
      }
      case "headline":
        text(`${cap(item.feed).toUpperCase()}  `, LABEL);
        text(cap(item.title), VALUE);
        break;
      case "weather": {
        const sprite = weatherIcon(item.icon);
        if (sprite) icon(sprite);
        text(`${cap(item.place)} `, LABEL);
        text(`${Math.round(item.temp)}°${item.unit}`, VALUE);
        break;
      }
      case "clock":
        text(`${cap(item.label)} `, LABEL);
        text(clockText(item.tz, item.hour12, now), VALUE);
        break;
      case "text":
        text(cap(item.text), VALUE);
        break;
      default:
        // A kind this version doesn't know (spec: unknown kinds never crash): skip it.
        pen = before;
        continue;
    }
    if (painted) target.drawText(separatorAt, y, "  ·  ", DIM);
    painted = true;
  }
  return pen - x;
}
