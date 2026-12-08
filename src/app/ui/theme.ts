/**
 * One visual language for every surface: the printed fight poster.
 *
 * Paper, ink and vermilion. Hard edges, offset shadows, no gradients, no
 * glow and no blur. Screens pull colours, type and geometry from here.
 */

import { Graphics, Text, type TextStyleOptions } from "pixi.js";

export const PALETTE = {
  bg0: 0xf3e6c9,
  bg1: 0xe4d2ac,
  panel: 0x191410,
  panelRaised: 0x2a211a,
  panelDeep: 0x120e0b,
  line: 0x191410,
  lineSoft: 0x3a2c20,
  lineBright: 0xa62b1e,
  accent: 0xd6402c,
  accentDim: 0xa62b1e,
  gold: 0xf0b429,
  danger: 0xff6b4a,
  success: 0x7f9b57,
  text: 0xf3e6c9,
  textDim: 0xc9b48d,
  textMuted: 0x9b8668,
  white: 0xfff8e8,
  darkText: 0x191410,
} as const;

/** Named tokens for new code. */
export const INK = 0x191410;
export const INK_SOFT = 0x2a211a;
export const INK_DEEP = 0x0e0a07;
export const PAPER = 0xf3e6c9;
export const PAPER_DIM = 0xe4d2ac;
export const PAPER_MUTED = 0xc9b48d;
export const RED = 0xd6402c;
export const RED_DEEP = 0xa62b1e;
export const RED_BRIGHT = 0xff6b4a;
export const YELLOW = 0xf0b429;
export const OLIVE = 0x7f9b57;

export const FONT_FAMILY =
  '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif';

/** Numerals and trophies shout like a fight card. No monospace. */
export const FONT_DISPLAY =
  '"Arial Black", "Helvetica Neue", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';

export const RADIUS = {
  panel: 4,
  control: 3,
  small: 2,
  pill: 3,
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

/** Health colour on ink surfaces (HUD, scoreboard). */
export function healthColor(ratio: number): number {
  if (ratio > 0.5) return PALETTE.text;
  if (ratio > 0.25) return PALETTE.gold;
  return PALETTE.danger;
}

/** Health colour on paper surfaces (player name plates). */
export function healthColorOnPaper(ratio: number): number {
  if (ratio > 0.5) return INK;
  if (ratio > 0.25) return 0x8a5a00;
  return RED_DEEP;
}

export interface SurfaceOptions {
  fill?: number;
  border?: number;
  radius?: number;
  alpha?: number;
  borderAlpha?: number;
  borderWidth?: number;
  /** Square print mark in the top-left corner of the card. */
  accent?: number;
  shadow?: boolean;
  shadowOffset?: number;
  shadowColor?: number;
  shadowAlpha?: number;
  /** Hairline inset. Off for dense rows. */
  inner?: boolean;
}

const DEFAULT_SHADOW = 0x0c0907;

/** Draw the standard paper/ink card: 2px ink edge, hard offset shadow. */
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
  const alpha = options.alpha ?? 1;
  const shadow = options.shadow ?? true;
  const offset = shadow ? (options.shadowOffset ?? 4) : 0;

  graphics.clear();

  if (shadow) {
    graphics.roundRect(offset, offset, w, h, radius).fill({
      color: options.shadowColor ?? DEFAULT_SHADOW,
      alpha: options.shadowAlpha ?? 0.92,
    });
  }

  graphics
    .roundRect(0, 0, w, h, radius)
    .fill({ color: fill, alpha })
    .stroke({
      width: options.borderWidth ?? 2,
      color: border,
      alpha: options.borderAlpha ?? 1,
    });

  if (options.inner ?? true) {
    graphics
      .roundRect(4, 4, w - 8, h - 8, Math.max(1, radius - 1))
      .stroke({ width: 1, color: PALETTE.white, alpha: 0.06 });
  }

  if (options.accent !== undefined) {
    graphics.rect(10, 10, 7, 7).fill({ color: options.accent, alpha: 1 });
  }
}

/** Square status tag. No capsules, no glow dot. */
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
    .roundRect(0, 0, w, h, RADIUS.small)
    .fill({ color, alpha: fillAlpha })
    .stroke({ width: 1.5, color, alpha: 0.95 });
}
