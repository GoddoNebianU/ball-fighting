/**
 * 网络对战模式的视觉常量。
 * 所有新增的网络渲染代码只从这里取颜色/字体/圆角，避免散落的魔法值。
 */

export const NETWORK_THEME = {
  colors: {
    arenaBase: 0x0a1020,
    arenaInner: 0x101a31,
    arenaCenter: 0x152442,
    arenaGrid: 0x8fb8ff,
    arenaBorder: 0x2c4f7c,
    arenaAccent: 0x53d8ff,

    hudPanel: 0x0b1526,
    hudPanelSoft: 0x122138,
    hudBorder: 0x2b466b,
    hudOverlay: 0x050a14,

    text: 0xe8f1ff,
    textDim: 0x9db4d0,
    accent: 0x53d8ff,
    accentSoft: 0x1d6f8c,
    danger: 0xff5d73,
    success: 0x54e39a,
    warning: 0xffc857,
    gold: 0xffd166,

    localRing: 0x53d8ff,
    shadow: 0x000000,
    white: 0xffffff,
  },
  font: {
    family:
      '"Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    mono: '"JetBrains Mono", "Cascadia Code", ui-monospace, monospace',
  },
  radius: {
    panel: 10,
    bar: 4,
    pill: 8,
  },
} as const;

/** 血条颜色（按比例）。 */
export function healthColor(ratio: number): number {
  if (ratio > 0.5) return NETWORK_THEME.colors.success;
  if (ratio > 0.25) return NETWORK_THEME.colors.warning;
  return NETWORK_THEME.colors.danger;
}

/** 把颜色整体压暗，用于身体描边/手臂。 */
export function darkenColor(color: number, amount = 0x2a2a2a): number {
  const r = Math.max(0, ((color >> 16) & 0xff) - ((amount >> 16) & 0xff));
  const g = Math.max(0, ((color >> 8) & 0xff) - ((amount >> 8) & 0xff));
  const b = Math.max(0, (color & 0xff) - (amount & 0xff));
  return (r << 16) | (g << 8) | b;
}
