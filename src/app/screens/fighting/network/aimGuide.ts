import { elevation } from "@shared/sim/terrain";
import { ARENA } from "@shared/sim/config";
import { screenPoint, coverRange, landingHeight, arcHeight } from "./aim3d";
import type { GameMap, PlayerSnapshot } from "@shared/sim/types";
import {
  WHIRLWIND,
  BLOOD_RITE,
  OATH,
  BLOOM,
  placesField,
  SNARE,
  isLob,
  getWeapon,
} from "@shared/sim/weapons";

export interface AimGuide {
  locked: boolean;
  spread: number;
  blast: number;
  blasts: { x: number; y: number }[];
  arc: number;
  /** Screen-space start (local player centre). */
  x0: number;
  y0: number;
  /** Screen-space end (weapon range, clipped to the arena). */
  x1: number;
  y1: number;
  color: number;
}

interface GuideInput {
  activeWeapon: number;
  lockDistance: number;
  throwPreview: number;
  slope: number;
  yaw: number;
}
export function projectAimGuide(
  map: GameMap | null,
  focus: { x: number; y: number },
  aim: number,
  localSnapshot: Pick<PlayerSnapshot, "z" | "barrage">,
  input: GuideInput,
  scale: number,
  { x: offsetX, y: offsetY }: { x: number; y: number },
): AimGuide | null {
  const weapon = getWeapon(input.activeWeapon);
  if ([WHIRLWIND, BLOOD_RITE, OATH, BLOOM].includes(weapon.index)) return null;
  const dirX = Math.cos(aim);
  const dirY = Math.sin(aim);
  const halfW = ARENA.width / 2;
  const halfH = ARENA.height / 2;
  let distance = input.lockDistance || weapon.range;
  const lob = isLob(weapon.index);
  const placement = placesField(weapon.index) && input.throwPreview > 0;
  const groundTarget = lob || placement;
  if (groundTarget) {
    distance = input.throwPreview;
    if (!distance) return null;
  }

  if (!groundTarget) {
    if (dirX > 1e-4) distance = Math.min(distance, (halfW - focus.x) / dirX);
    else if (dirX < -1e-4)
      distance = Math.min(distance, (-halfW - focus.x) / dirX);
    if (dirY > 1e-4) distance = Math.min(distance, (halfH - focus.y) / dirY);
    else if (dirY < -1e-4)
      distance = Math.min(distance, (-halfH - focus.y) / dirY);

    distance = coverRange(
      map,
      focus,
      localSnapshot.z + elevation(focus.x, focus.y),
      aim,
      input.slope,
      distance,
    );
  }
  distance = Math.max(0, distance);

  const base = elevation(focus.x, focus.y) + localSnapshot.z;
  const start = screenPoint(focus.x, focus.y, base + 32, input.yaw);
  const target = {
    x: Math.max(-halfW, Math.min(halfW, focus.x + dirX * distance)),
    y: Math.max(-halfH, Math.min(halfH, focus.y + dirY * distance)),
  };
  const end = screenPoint(
    target.x,
    target.y,
    groundTarget
      ? landingHeight(map, target)
      : base + 32 + distance * input.slope,
    input.yaw,
  );
  const blasts = [];
  if (groundTarget) {
    const offsets =
      weapon.index === 6 && localSnapshot.barrage > 0
        ? [
            [0, 0],
            [175, 0],
            [-175, 0],
            [0, 175],
            [0, -175],
          ]
        : [[0, 0]];
    for (const [dx, dy] of offsets) {
      const point = {
        x: Math.max(-halfW, Math.min(halfW, focus.x + dirX * distance + dx)),
        y: Math.max(-halfH, Math.min(halfH, focus.y + dirY * distance + dy)),
      };
      const screen = screenPoint(
        point.x,
        point.y,
        landingHeight(map, point),
        input.yaw,
      );
      blasts.push({
        x: screen.x * scale + offsetX,
        y: screen.y * scale + offsetY,
      });
    }
  }
  return {
    x0: start.x * scale + offsetX,
    y0: start.y * scale + offsetY,
    x1: end.x * scale + offsetX,
    y1: end.y * scale + offsetY,
    locked:
      input.lockDistance > 0 && Math.abs(distance - input.lockDistance) < 1,
    spread: weapon.spreadDeg,
    blast: groundTarget ? (weapon.index === SNARE ? 85 : 155) * scale : 0,
    blasts,
    arc: lob ? arcHeight(map, focus, target) * 0.6 * scale : 0,
    color: weapon.projectileColor,
  };
}
