// All slots are CSS pixels. The Pixi canvas can have a larger logical minimum.
export interface SafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
const empty: SafeArea = { top: 0, right: 0, bottom: 0, left: 0 };

export function hudLayout(w: number, h: number, touch: boolean, safe = empty) {
  const compact = touch || w < 720;
  const gap = compact ? 10 : 16;
  const top = Math.max(gap, safe.top);
  const left = Math.max(gap, safe.left);
  const right = w - Math.max(gap, safe.right);
  const width = right - left;
  const mapWidth = Math.min(
    compact ? (h <= 350 ? 92 : 110) : 150,
    width * 0.28,
  );
  const mapScale = mapWidth / 160;
  const vitalsWidth = compact ? Math.min(182, width - 56) : 210;
  const menuX = right - 44;
  const stacked = compact && width < mapWidth + vitalsWidth + 172;
  const vitalsX = compact ? (stacked ? right : menuX - 8) - vitalsWidth : left;
  const vitalsY = compact
    ? top + (stacked ? 52 : 0)
    : h - Math.max(safe.bottom, gap);
  const timerLeft = left + mapWidth + 8;
  const timerRight = (compact && !stacked ? vitalsX : menuX) - 8;
  const timerWidth = Math.min(
    compact ? 132 : 152,
    Math.max(80, timerRight - timerLeft),
  );
  const timerX = Math.max(
    timerLeft,
    Math.min((w - timerWidth) / 2, timerRight - timerWidth),
  );
  // Touch uses a single transient line below the clock. Desktop gets a feed by the menu.
  const feedWidth = compact
    ? stacked
      ? width
      : timerRight - timerLeft
    : Math.min(400, right - timerX - timerWidth - 12);
  const feedRight = compact && !stacked ? timerRight : right;
  const feedTop = compact ? (stacked ? vitalsY + 56 : top + 50) : top + 52;
  return {
    compact,
    stacked,
    mapX: left,
    mapY: top,
    mapScale,
    menuX,
    vitalsX,
    vitalsY,
    vitalsWidth,
    timerX,
    timerY: top,
    timerWidth,
    feedTop,
    feedRight,
    feedWidth,
    chatTop: compact ? feedTop + 18 : vitalsY - 150,
    chatWidth: compact ? feedWidth : Math.min(420, width),
  };
}
export type HudLayout = ReturnType<typeof hudLayout>;
