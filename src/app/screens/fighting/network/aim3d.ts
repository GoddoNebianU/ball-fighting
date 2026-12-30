import { wildRadius } from "@shared/sim/wildlife";
import { VEHICLE_SPECS } from "@shared/sim/vehicles";
import { concealed, elevation, sectionAt } from "@shared/sim/terrain";
import type {
  GameMap,
  GameSnapshot,
  HouseDef,
  PlayerSnapshot,
  Vec2,
} from "@shared/sim/types";
import { getWeapon, isLob, placesField } from "@shared/sim/weapons";
import { rayRectDistance } from "@shared/sim/geometry";

// Camera looks down along (0, .8, .6). Screen Y is the orthogonal axis.
export const project = (y: number, z = 0) => 0.8 * y - 0.6 * z;
const roof = (h: HouseDef) => h.roofHeight;
export function screenPoint(x: number, y: number, z: number, yaw: number) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return { x: c * x + s * y, y: project(c * y - s * x, z) };
}
export function groundPoint(x: number, y: number, z: number, yaw: number) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    along = (y + 0.6 * z) / 0.8;
  return { x: c * x - s * along, y: s * x + c * along };
}
export function cutaway(h: HouseDef, p: Vec2, z: number, yaw = 0) {
  if (z >= roof(h)) return false;
  for (let d = 0; d <= (roof(h) - z) * 0.75 + 40; d += 20)
    if (
      Math.abs(p.x - Math.sin(yaw) * d - h.x) < h.width / 2 + 20 &&
      Math.abs(p.y + Math.cos(yaw) * d - h.y) < h.height / 2 + 20
    )
      return true;
  return false;
}
function onRoof(h: HouseDef, p: Vec2) {
  return (
    Math.abs(p.x - h.x) <= h.width / 2 &&
    Math.abs(p.y - h.y) <= h.height / 2 &&
    h.integrity[sectionAt(h, p.x, p.y)] > 0
  );
}
export function coverRange(
  map: GameMap | null,
  p: Vec2,
  z: number,
  angle: number,
  slope: number,
  range: number,
) {
  if (!map) return range;
  const dx = Math.cos(angle),
    dy = Math.sin(angle);
  for (const o of map.obstacles) {
    if (o.kind === "sea") continue;
    const t = rayRectDistance(p.x, p.y, dx, dy, o);
    if (t === null || t > range) continue;
    let height = 450;
    if (o.kind === "wall") {
      const h = map.houses.find(
        (h) =>
          Math.abs(h.x - o.x) <= h.width / 2 &&
          Math.abs(h.y - o.y) <= h.height / 2,
      );
      if (
        h &&
        slope < 0 &&
        z === h.roofHeight + elevation(p.x, p.y) &&
        onRoof(h, p)
      )
        continue;
      height = h ? h.roofHeight - 35 : 300;
    } else if (o.kind === "pine") height = 100;
    else if (o.kind === "pier" || o.kind === "cargo" || o.kind === "lift")
      height = 76;
    else if (o.kind === "rock") height = 18;
    if (z + t * slope < height + elevation(o.x, o.y)) range = t;
  }
  for (let d = 16; d < range; d += 16) {
    const x = p.x + dx * d,
      y = p.y + dy * d;
    if (
      z + slope * d + 31 < elevation(x, y) &&
      !(Math.abs(Math.abs(x) - 525) < 65 && Math.abs(Math.abs(y) - 510) < 210)
    )
      return d;
  }
  return range;
}

// Both thrown attacks land on the highest intact floor at the chosen point.
export function landingHeight(map: GameMap | null, p: Vec2) {
  const house = map?.houses.find((h) => onRoof(h, p));
  return elevation(p.x, p.y) + (house?.roofHeight ?? 0);
}

export function arcHeight(map: GameMap | null, from: Vec2, to: Vec2) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  let height = Math.min(175, 45 + distance * 0.2);
  for (const h of map?.houses ?? []) {
    const t = rayRectDistance(
      from.x,
      from.y,
      (to.x - from.x) / (distance || 1),
      (to.y - from.y) / (distance || 1),
      h,
    );
    if (t !== null && t < distance && !onRoof(h, from) && !onRoof(h, to))
      height = Math.max(height, h.roofHeight + 85);
  }
  return height;
}

export function resolveAim(
  map: GameMap | null,
  s: GameSnapshot,
  me: PlayerSnapshot,
  p: Vec2,
  angle: number,
  touch: boolean,
  x: number,
  screenY: number,
  index: number,
  yaw = 0,
  stickRange = 0,
) {
  const weapon = getWeapon(index),
    range = weapon.placementRange ?? weapon.range,
    z = me.z + elevation(p.x, p.y),
    lob = isLob(index),
    height = lob || placesField(index) ? 0 : 32;
  let targetZ = z,
    aim = Math.atan2(Math.sin(angle) / 0.8, Math.cos(angle)) + yaw,
    distance = range;
  let locked = false;
  if (touch && placesField(index) && stickRange > 0)
    return { aim, distance: stickRange, slope: 0, locked: false };
  if (!touch) {
    // Follow the orthographic ray down to the nearest visible level.
    let dest = groundPoint(x, screenY, height, yaw);
    for (let i = 640; i >= 0; i -= 8) {
      const candidate = groundPoint(x, screenY, height + i, yaw);
      const ground = elevation(candidate.x, candidate.y);
      if (i <= ground) {
        targetZ = ground;
        dest = groundPoint(x, screenY, height + ground, yaw);
        break;
      }
    }
    if (
      Math.abs(Math.abs(dest.x) - 525) < 65 &&
      Math.abs(Math.abs(dest.y) - 510) < 210
    ) {
      targetZ -= 32;
      dest = groundPoint(x, screenY, height + targetZ, yaw);
    }
    for (const h of map?.houses ?? []) {
      const top = roof(h) + elevation(h.x, h.y);
      if (top <= targetZ) continue;
      const q = groundPoint(x, screenY, top + height, yaw);
      if (
        Math.abs(q.x - h.x) <= h.width / 2 &&
        Math.abs(q.y - h.y) <= h.height / 2 &&
        h.integrity[sectionAt(h, q.x, q.y)] &&
        !cutaway(h, p, me.z, yaw)
      ) {
        targetZ = top;
        dest = q;
      }
    }
    distance = Math.hypot(dest.x - p.x, dest.y - p.y);
    aim = Math.atan2(dest.y - p.y, dest.x - p.x);
  }
  const direction = aim;
  const cone =
    index === 4
      ? 0.105
      : weapon.kind === "melee"
        ? 0.65
        : index === 1
          ? 0.38
          : 0.24;
  const elevated = touch && me.z > 0;
  const home =
    elevated && !me.vehicleKind
      ? map?.houses.find((h) => h.roofHeight === me.z && onRoof(h, p))
      : undefined;
  const start = screenPoint(p.x, p.y, z, yaw);
  // At different heights the visible bearing can differ from the map bearing.
  function consider(target: Vec2, ez: number, halfAngle: number) {
    const dx = target.x - p.x,
      dy = target.y - p.y,
      d = Math.hypot(dx, dy);
    // A short drag and a long throw along the same bearing must stay distinct.
    if (lob && stickRange > 0 && Math.abs(d - stickRange) > 75) return;
    if (
      d > distance ||
      d < 1 ||
      (weapon.kind === "melee" && Math.abs(ez - z) > 40)
    )
      return;
    if (
      !lob &&
      home &&
      ez < z - 40 &&
      Math.abs(target.x - home.x) <= home.width / 2 &&
      Math.abs(target.y - home.y) <= home.height / 2
    )
      return;
    const end = screenPoint(target.x, target.y, ez, yaw);
    const visibleAngle = Math.atan2(end.y - start.y, end.x - start.x);
    const bearing = Math.atan2(dy, dx);
    const threshold = Math.cos(halfAngle);
    if (
      Math.cos(bearing - direction) < threshold &&
      Math.cos(visibleAngle - angle) < threshold
    )
      return;
    if (!lob && coverRange(map, p, z, bearing, (ez - z) / d, d) < d - 1) return;
    aim = bearing;
    distance = d;
    targetZ = ez;
    locked = true;
  }
  const enemies = [...s.players, ...s.monsters];
  for (const enemy of enemies) {
    if (
      "team" in enemy
        ? enemy.id === me.id ||
          !enemy.connected ||
          enemy.isDead ||
          concealed(map, me, enemy) ||
          (me.team !== 0 && enemy.team === me.team) ||
          enemy.protectedUntil > s.serverTime
        : enemy.health <= 0 ||
          (enemy.kind === "grove" &&
            (enemy.ownerId === me.id ||
              (me.team !== 0 &&
                s.players.some(
                  (p) => p.id === enemy.ownerId && p.team === me.team,
                ))))
    )
      continue;
    const ez = elevation(enemy.x, enemy.y) + (enemy.z ?? 0);
    if (!touch) {
      // Intersect the projected body at chest height without horizontal snapping.
      const point = screenPoint(enemy.x, enemy.y, ez + 28, yaw);
      const chassis =
        "team" in enemy && enemy.vehicleKind
          ? s.vehicles.find((v) => v.driverId === enemy.id)
          : null;
      const inside = chassis
        ? [-1, 0, 1].some((i) => {
            const spec = VEHICLE_SPECS[chassis.kind];
            const dx = i * spec.axleOffset * Math.cos(chassis.aim),
              dy = i * spec.axleOffset * Math.sin(chassis.aim);
            const offset = screenPoint(dx, dy, 0, yaw);
            return (
              Math.hypot(
                x - point.x - offset.x,
                (screenY - point.y - offset.y) / 0.8,
              ) <= spec.bodyRadius
            );
          })
        : Math.hypot(x - point.x, screenY - point.y) <
          ("team" in enemy ? 26 : wildRadius(enemy.kind));
      if (inside) {
        const q = lob ? enemy : groundPoint(x, screenY, ez + height, yaw);
        aim = Math.atan2(q.y - p.y, q.x - p.x);
        distance = Math.hypot(q.x - p.x, q.y - p.y);
        targetZ = ez;
        break;
      }
      continue;
    }
    consider(enemy, ez, cone);
  }
  const aimDown = elevated && weapon.kind !== "melee" && !lob;
  if (aimDown && !locked) {
    for (const tree of s.trees ?? []) {
      if (tree.health > 0) consider(tree, elevation(tree.x, tree.y), 0.12);
    }
  }
  if (aimDown && !locked) {
    distance = Math.min(range, 480);
    const gx = p.x + Math.cos(aim) * distance,
      gy = p.y + Math.sin(aim) * distance;
    targetZ = elevation(gx, gy);
    if (Math.abs(Math.abs(gx) - 525) < 65 && Math.abs(Math.abs(gy) - 510) < 210)
      targetZ -= 32;
  }
  return {
    aim,
    distance,
    slope: (targetZ - z) / Math.max(1, distance),
    locked,
  };
}
