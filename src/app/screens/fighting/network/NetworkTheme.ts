/**
 * Network-mode visual constants. Everything resolves to the shared design
 * tokens so lobby and HUD can never drift apart.
 */

import {
  FONT_FAMILY,
  FONT_MONO,
  PALETTE,
  RADIUS,
  darkenColor,
  healthColor,
} from "../../../ui/theme";

export { darkenColor, healthColor };

export const NETWORK_THEME = {
  colors: {
    arenaBase: PALETTE.bg0,
    arenaInner: PALETTE.bg1,
    arenaCenter: 0x13223a,
    arenaGrid: 0x8fb8ff,
    arenaBorder: 0x2a4a70,
    arenaAccent: PALETTE.accent,

    hudPanel: PALETTE.panel,
    hudPanelSoft: PALETTE.panelRaised,
    hudBorder: PALETTE.line,
    hudOverlay: 0x030710,

    text: PALETTE.text,
    textDim: PALETTE.textDim,
    textMuted: PALETTE.textMuted,
    accent: PALETTE.accent,
    accentSoft: PALETTE.accentDim,
    danger: PALETTE.danger,
    success: PALETTE.success,
    warning: PALETTE.gold,
    gold: PALETTE.gold,

    localRing: PALETTE.accent,
    shadow: 0x000000,
    white: PALETTE.white,
    darkText: PALETTE.darkText,
  },
  font: {
    family: FONT_FAMILY,
    mono: FONT_MONO,
  },
  radius: {
    panel: RADIUS.panel,
    bar: RADIUS.small,
    pill: RADIUS.control,
  },
} as const;
