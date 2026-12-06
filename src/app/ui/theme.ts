/**
 * Single design language for every surface: lobby, HUD, overlays and network UI.
 * Screens must pull colours, type and geometry from here instead of inventing
 * local palettes.
 */

import { Graphics, Text, type TextStyleOptions } from "pixi.js";

export const PALETTE = {
  bg0: 0x060a12,
  bg1: 0x0b1322,
  panel: 0x0c1728,
  panelRaised: 0x132238,
  panelDeep: 0x08111f,
  line: 0x203650,
  lineSoft: 0x17283d,
  lineBright: 0x5ee7ff,
  accent: 0x5ee7ff,
  accentDim: 0x2b9fc0,
  gold: 0xffca6b,
  danger: 0xff6b81,
  success: 0x5be3a3,
  text: 0xecf6ff,
  textDim: 0x9db2cc,
  textMuted: 0x607792,
  white: 0xffffff,
  darkText: 0x04121c,
} as const;

export const FONT_FAMILY =
  '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", sans-serif';

export const FONT_MONO =
  '"JetBrains Mono", "Cascadia Code", ui-monospace, "SFMono-Regular", monospace';

export const RADIUS = {
  panel: 14,
  control: 10,
  small: 6,
  pill: 999,
} as const;

export const SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 18,
  xl: 26,
  xxl: 40,
} as const;

export const TYPE = {
  micro: 10,
  caption: 11,
  small: 12,
  body: 14,
  label: 15,
  title: 19,
  heading: 26,
  hero: 42,
} as const;

export function uiText(value: string, style: TextStyleOptions = {}): Text {
  return new Text({
    text: value,
    style: {
      fontFamily: FONT_FAMILY,
      fontSize: TYPE.body,
      fill: PALETTE.text,
      ...style,
    },
  });
}

export function monoText(value: string, style: TextStyleOptions = {}): Text {
  return uiText(value, {
    fontFamily: FONT_MONO,
    ...style,
  });
}

export function mixColor(from: number, to: number, amount: number): number {
  const t = Math.min(1, Math.max(0, amount));
  const r = Math.round(
    ((from >> 16) & 0xff) * (1 - t) + ((to >> 16) & 0xff) * t,
  );
  const g = Math.round(((from >> 8) & 0xff) * (1 - t) + ((to >> 8) & 0xff) * t);
  const b = Math.round((from & 0xff) * (1 - t) + (to & 0xff) * t);
  return (r << 16) | (g << 8) | b;
}

export function darkenColor(color: number, amount = 0x2a2a2a): number {
  const r = Math.max(0, ((color >> 16) & 0xff) - ((amount >> 16) & 0xff));
  const g = Math.max(0, ((color >> 8) & 0xff) - ((amount >> 8) & 0xff));
  const b = Math.max(0, (color & 0xff) - (amount & 0xff));
  return (r << 16) | (g << 8) | b;
}

/** Health bar colour by ratio. */
export function healthColor(ratio: number): number {
  if (ratio > 0.5) return PALETTE.success;
  if (ratio > 0.25) return PALETTE.gold;
  return PALETTE.danger;
}

export interface SurfaceOptions {
  fill?: number;
  border?: number;
  radius?: number;
  alpha?: number;
  borderAlpha?: number;
  /** Bright accent strip along the top edge. */
  accent?: number;
}

/** Draw the standard rounded surface used by cards, HUD panels and overlays. */
export function drawSurface(
  graphics: Graphics,
  width: number,
  height: number,
  options: SurfaceOptions = {},
): void {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const radius = options.radius ?? RADIUS.panel;
  const fill = options.fill ?? PALETTE.panel;
  const border = options.border ?? PALETTE.line;
  const alpha = options.alpha ?? 0.96;

  graphics.clear();
  graphics
    .roundRect(0, 0, w, h, radius)
    .fill({ color: fill, alpha })
    .stroke({
      width: 1,
      color: border,
      alpha: options.borderAlpha ?? 0.75,
    });
  graphics
    .roundRect(1, 1, w - 2, h - 2, Math.max(1, radius - 1))
    .stroke({ width: 1, color: PALETTE.white, alpha: 0.035 });

  if (options.accent !== undefined) {
    graphics
      .roundRect(14, 0, Math.min(64, w - 28), 2, 1)
      .fill({ color: options.accent, alpha: 0.9 });
  }
}

export function drawPill(
  graphics: Graphics,
  width: number,
  height: number,
  color: number,
  fillAlpha = 0.16,
): void {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  graphics.clear();
  graphics
    .roundRect(0, 0, w, h, h / 2)
    .fill({ color: color, alpha: fillAlpha })
    .stroke({ width: 1, color, alpha: 0.55 });
}
