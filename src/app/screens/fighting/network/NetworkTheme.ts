/**
 * Network-mode visual constants. Everything resolves to the shared printed
 * poster tokens so lobby, HUD and arena cannot drift apart.
 */

import {
  FONT_DISPLAY,
  FONT_FAMILY,
  INK,
  INK_DEEP,
  INK_SOFT,
  PAPER,
  PAPER_DIM,
  RED,
  RED_BRIGHT,
  RED_DEEP,
  YELLOW,
  PALETTE,
  RADIUS,
  darkenColor,
  healthColor,
} from "../../../ui/theme";

export { darkenColor, healthColor };

export const NETWORK_THEME = {
  colors: {
    arenaBase: PAPER,
    arenaInner: PAPER_DIM,
    arenaCenter: PAPER,
    arenaGrid: INK,
    arenaBorder: INK,
    arenaAccent: RED,

    hudPanel: INK,
    hudPanelSoft: INK_SOFT,
    hudBorder: INK,
    hudOverlay: INK_DEEP,

    text: PALETTE.text,
    textDim: PALETTE.textDim,
    textMuted: PALETTE.textMuted,
    accent: RED,
    accentSoft: RED_DEEP,
    danger: RED_BRIGHT,
    success: PALETTE.success,
    warning: YELLOW,
    gold: YELLOW,

    localRing: RED_DEEP,
    shadow: INK_DEEP,
    white: PAPER,
    darkText: INK,
  },
  font: {
    family: FONT_FAMILY,
    display: FONT_DISPLAY,
    mono: FONT_DISPLAY,
  },
  radius: {
    panel: RADIUS.panel,
    bar: RADIUS.small,
    pill: RADIUS.control,
  },
} as const;

/** Ink-first projectile colours: readable on the paper court. */
export const BULLET_COLORS = [INK, RED_DEEP, INK, RED, RED_DEEP] as const;

export function bulletColor(weaponIndex: number): number {
  return BULLET_COLORS[
    Math.max(0, Math.min(BULLET_COLORS.length - 1, weaponIndex))
  ];
}
