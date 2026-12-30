/** Shared colors and type for the arena and overlays. */
import type { Graphics } from "pixi.js";

export const PALETTE = {
  bg0: 0xf6f6ef,
  bg1: 0xe0ebe7,
  panel: 0x192f40,
  panelRaised: 0x263f50,
  panelDeep: 0x102734,
  line: 0x192f40,
  lineSoft: 0x385762,
  lineBright: 0x07584c,
  accent: 0x087565,
  accentDim: 0x07584c,
  gold: 0xf0b429,
  danger: 0xff7867,
  success: 0x58b696,
  text: 0xf6f6ef,
  textDim: 0xc4d9d6,
  textMuted: 0x92b7b5,
  white: 0xffffff,
  darkText: 0x192f40,
} as const;

/** Named tokens for new code. */
export const INK = PALETTE.panel;
export const INK_SOFT = PALETTE.panelRaised;
export const INK_DEEP = PALETTE.panelDeep;
export const PAPER = PALETTE.bg0;
export const PAPER_DIM = PALETTE.bg1;
export const PAPER_MUTED = PALETTE.textDim;
export const RED = 0xd75042;
export const RED_DEEP = 0xa83930;
export const RED_BRIGHT = PALETTE.danger;
export const YELLOW = PALETTE.gold;

export const FONT_FAMILY =
  '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif';

export const FONT_DISPLAY =
  '"Arial Black", "Helvetica Neue", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';

const SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 18,
  xl: 26,
  xxl: 40,
} as const;

const TYPE = {
  micro: 10,
  caption: 11,
  small: 12,
  body: 14,
  label: 15,
  title: 19,
  heading: 26,
  hero: 42,
} as const;

export function drawSurface(
  graphics: Graphics,
  width: number,
  height: number,
  options: { fill: number; alpha?: number; border?: number },
): void {
  graphics
    .clear()
    .rect(0, 0, width, height)
    .fill({
      color: options.fill,
      alpha: options.alpha ?? 1,
    });
  if (options.border !== undefined)
    graphics.stroke({ width: 1, color: options.border });
}

/** Project Pixi colors and sizing into the DOM, including native dialogs. */
export function installTheme() {
  const style = document.documentElement.style;
  for (const [key, color] of Object.entries({
    paper: PAPER,
    "paper-dim": PAPER_DIM,
    "paper-muted": PAPER_MUTED,
    ink: INK,
    "ink-soft": INK_SOFT,
    "ink-deep": INK_DEEP,
    accent: PALETTE.accent,
    "accent-deep": PALETTE.accentDim,
    danger: RED_DEEP,
    yellow: YELLOW,
    muted: 0x526875,
    line: 0xcbd8d4,
  }))
    style.setProperty("--bf-" + key, "#" + color.toString(16).padStart(6, "0"));
  style.setProperty("--bf-font", FONT_FAMILY);
  style.setProperty("--bf-display", FONT_DISPLAY);
  for (const [key, value] of Object.entries({
    gap: SPACE.md,
    body: TYPE.body,
    label: TYPE.label,
    heading: TYPE.title,
  }))
    style.setProperty("--bf-" + key, value + "px");
}
