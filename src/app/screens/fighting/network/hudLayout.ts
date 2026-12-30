// Shared CSS-pixel slots for the Pixi HUD and minimap. Reserve the largest
// vitals card (vehicle plus perks) so pickups never push the map into a stick.
export const VITALS_W = 266;
export const VEHICLE_H = 112;
export const PERKS_H = 22;
export const TIMER_W_COMPACT = 122;
export const TIMER_H_COMPACT = 46;
export const TIMER_W = 152;

export function hudLayout(w: number, h: number, touch: boolean) {
  const compact = touch || w < 720;
  const stacked = compact && w < 520 && h >= 460;
  const timerWidth = compact ? TIMER_W_COMPACT : TIMER_W;
  const leftWidth = stacked ? w - timerWidth - 24 : (w - timerWidth) / 2 - 20;
  const vitalsScale = compact ? Math.min(0.68, leftWidth / VITALS_W) : 0.9;
  const vitalsTop = stacked ? TIMER_H_COMPACT + 16 : 8;
  const chatTop =
    Math.ceil(vitalsTop + (VEHICLE_H + 2 * PERKS_H) * vitalsScale) + 5;
  const mapY = stacked ? 100 : compact ? chatTop + 23 : 16;
  const stick =
    h <= 350 && w > h ? 76 : Math.min(124, Math.max(96, Math.min(w, h) * 0.26));
  const mapScale = stacked
    ? 0.69
    : compact
      ? Math.max(0.4, Math.min(0.84, (h - stick - 30 - mapY) / 108))
      : w < 800
        ? 0.8
        : 1.15;
  const feedWidth = stacked ? w - 24 : (w - timerWidth) / 2 - 24;
  const feedTop = stacked ? Math.max(chatTop + 22, 184) : 64;
  return {
    compact,
    stacked,
    vitalsScale,
    vitalsTop,
    chatTop,
    chatWidth: compact ? leftWidth : Math.min(440, w - 36),
    mapX: stacked ? w - 124 : compact ? 12 : 16,
    mapY,
    mapScale,
    feedTop,
    feedWidth,
    feedRight: stacked ? w - 12 : w - 14,
  };
}
