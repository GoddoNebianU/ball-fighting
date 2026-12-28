import type { GameSnapshot } from "./types";

// Match sim/world/fields.rs. Later entries take precedence.
export const FROST_LOCK = 6,
  ICE = 9,
  VINES = 10,
  FIELD_RADIUS = 155;
export type Fields = GameSnapshot["strikes"];
export function surfaceAt(fields: Fields, x: number, y: number, time: number) {
  for (let i = fields.length - 1; i >= 0; i--) {
    const { kind, target, due } = fields[i];
    if (
      (kind === ICE || kind === VINES) &&
      due > time &&
      Math.hypot(x - target.x, y - target.y) <= FIELD_RADIUS
    )
      return kind;
  }
  return 0;
}
