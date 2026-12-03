import { ARENA } from "./config";
import {
  angleDifference,
  distance,
  distanceSq,
  normalizeAngle,
} from "./geometry";
import { getWeapon } from "./weapons";
import type { World } from "./world";
import type { MoveInput, SimBullet, SimPack, SimPlayer } from "./types";

const HEALTH_PACK_SEEK_RATIO = 0.55;
const HEALTH_PACK_SEEK_RANGE = 520;
const DODGE_RANGE = 280;
const DODGE_WIDTH = 48;
const REACTION_MIN_MS = 120;
const REACTION_MAX_MS = 260;
const STRAFE_MIN_MS = 550;
const STRAFE_MAX_MS = 1100;
const WEAPON_SWITCH_MIN_MS = 1600;
const WEAPON_SWITCH_MAX_MS = 2800;

function clearActionInput(input: MoveInput): void {
  input.moveX = 0;
  input.moveY = 0;
  input.attack = false;
  input.block = false;
  input.reload = false;
}

function findNearestTarget(
  ai: SimPlayer,
  players: readonly SimPlayer[],
): SimPlayer | null {
  let best: SimPlayer | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const player of players) {
    if (player.id === ai.id) continue;
    if (player.isDead || !player.connected) continue;
    const d = distanceSq(ai.x, ai.y, player.x, player.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = player;
    }
  }
  return best;
}

function findNearestPack(
  ai: SimPlayer,
  packs: readonly SimPack[],
): SimPack | null {
  let best: SimPack | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const pack of packs) {
    const d = distanceSq(ai.x, ai.y, pack.x, pack.y);
    if (d > HEALTH_PACK_SEEK_RANGE * HEALTH_PACK_SEEK_RANGE) continue;
    if (d < bestDistance) {
      bestDistance = d;
      best = pack;
    }
  }
  return best;
}

function findDodgeDirection(
  ai: SimPlayer,
  bullets: Iterable<SimBullet>,
): { x: number; y: number } | null {
  let bestBullet: SimBullet | null = null;
  let bestTime = Number.POSITIVE_INFINITY;

  for (const bullet of bullets) {
    if (bullet.ownerId === ai.id) continue;
    const speed = Math.hypot(bullet.vx, bullet.vy);
    if (speed < 1) continue;
    const dirX = bullet.vx / speed;
    const dirY = bullet.vy / speed;
    const relX = ai.x - bullet.x;
    const relY = ai.y - bullet.y;
    const along = relX * dirX + relY * dirY;
    if (along < 0 || along > DODGE_RANGE) continue;
    const perpendicular = Math.abs(relX * dirY - relY * dirX);
    if (perpendicular > ARENA.playerRadius + DODGE_WIDTH) continue;
    const time = along / speed;
    if (time < bestTime) {
      bestTime = time;
      bestBullet = bullet;
    }
  }

  if (!bestBullet) return null;
  const speed = Math.hypot(bestBullet.vx, bestBullet.vy) || 1;
  const dirX = bestBullet.vx / speed;
  const dirY = bestBullet.vy / speed;
  const side =
    (ai.x - bestBullet.x) * dirY - (ai.y - bestBullet.y) * dirX >= 0 ? 1 : -1;
  return { x: -dirY * side, y: dirX * side };
}

function chooseWeapon(ai: SimPlayer, targetDistance: number): number {
  const hasAmmo = (index: number): boolean => (ai.ammo[index] ?? 0) > 0;

  if (targetDistance < 120) {
    return targetDistance < 82 ? 1 : 0;
  }
  if (targetDistance < 520) {
    if (targetDistance > 240 && hasAmmo(3)) return 3;
    return 2;
  }
  if (hasAmmo(4)) return 4;
  return 2;
}

function setMove(input: MoveInput, dx: number, dy: number): void {
  const length = Math.hypot(dx, dy);
  if (length < 1) {
    input.moveX = 0;
    input.moveY = 0;
    return;
  }
  const nx = dx / length;
  const ny = dy / length;
  input.moveX = nx > 0.35 ? 1 : nx < -0.35 ? -1 : 0;
  input.moveY = ny > 0.35 ? 1 : ny < -0.35 ? -1 : 0;
}

export function updateAI(world: World, deltaSeconds: number): void {
  const dt = Math.max(0, Math.min(0.5, deltaSeconds));
  const players = world.getPlayers();

  for (const ai of players) {
    if (!ai.isAI) continue;

    if (ai.isDead || !ai.connected) {
      clearActionInput(ai.input);
      continue;
    }

    const target = findNearestTarget(ai, players);
    clearActionInput(ai.input);
    if (!target) continue;

    const now = world.serverTime;
    if (ai.ai.targetId !== target.id) {
      ai.ai.targetId = target.id;
      ai.ai.reactionUntil =
        now +
        REACTION_MIN_MS +
        Math.random() * (REACTION_MAX_MS - REACTION_MIN_MS);
      ai.ai.strafeUntil =
        now + STRAFE_MIN_MS + Math.random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
      ai.ai.decisionAt = now + 400 + Math.random() * 400;
    }

    if (now >= ai.ai.strafeUntil) {
      ai.ai.strafeDir = Math.random() < 0.5 ? -1 : 1;
      ai.ai.strafeUntil =
        now + STRAFE_MIN_MS + Math.random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
    }

    if (now >= ai.ai.weaponSwitchAt) {
      ai.input.weaponIndex = chooseWeapon(
        ai,
        distance(ai.x, ai.y, target.x, target.y),
      );
      ai.ai.weaponSwitchAt =
        now +
        WEAPON_SWITCH_MIN_MS +
        Math.random() * (WEAPON_SWITCH_MAX_MS - WEAPON_SWITCH_MIN_MS);
    }

    const weapon = getWeapon(ai.input.weaponIndex);
    const targetDistance = distance(ai.x, ai.y, target.x, target.y);
    const dx = target.x - ai.x;
    const dy = target.y - ai.y;

    let aimX = target.x;
    let aimY = target.y;
    if (weapon.kind === "projectile" && weapon.projectileSpeed > 0) {
      const travel = targetDistance / weapon.projectileSpeed;
      aimX += target.vx * travel * 0.85;
      aimY += target.vy * travel * 0.85;
    }

    ai.ai.aimJitter *= Math.exp(-4 * dt);
    if (now >= ai.ai.decisionAt) {
      ai.ai.aimJitter = (Math.random() - 0.5) * 0.12;
      ai.ai.decisionAt = now + 500 + Math.random() * 500;
    }
    ai.input.aim = normalizeAngle(
      Math.atan2(aimY - ai.y, aimX - ai.x) + ai.ai.aimJitter,
    );

    const healthRatio = ai.health / ai.maxHealth;
    const pack =
      healthRatio < HEALTH_PACK_SEEK_RATIO
        ? findNearestPack(ai, Array.from(world.packs.values()))
        : null;

    if (pack) {
      const packDistance = distance(ai.x, ai.y, pack.x, pack.y);
      if (packDistance > 30) {
        setMove(ai.input, pack.x - ai.x, pack.y - ai.y);
      }
    } else if (targetDistance > weapon.preferredRange + 70) {
      setMove(ai.input, dx, dy);
    } else if (targetDistance < weapon.preferredRange - 60) {
      setMove(ai.input, -dx, -dy);
    } else {
      const length = Math.hypot(dx, dy) || 1;
      setMove(
        ai.input,
        (-dy / length) * ai.ai.strafeDir,
        (dx / length) * ai.ai.strafeDir,
      );
    }

    const dodge = findDodgeDirection(ai, world.bullets.values());
    if (dodge) {
      setMove(ai.input, dodge.x, dodge.y);
      if (Math.random() < 0.35) ai.input.block = true;
    }

    const ammo = ai.ammo[ai.input.weaponIndex] ?? 0;
    if (ammo <= 0 && weapon.reloadMs > 0) {
      ai.input.reload = true;
    }

    const lowHealth = ai.health < ai.maxHealth * 0.35;
    const reloading =
      ai.reloadEndAt > now || (ammo <= 0 && weapon.reloadMs > 0);
    if (lowHealth && targetDistance < 240 && reloading && Math.random() < 0.5) {
      ai.input.block = true;
    }

    const angleToTarget = Math.atan2(dy, dx);
    const aimError = angleDifference(ai.input.aim, angleToTarget);
    const inRange = targetDistance <= weapon.range + ARENA.playerRadius;
    if (
      inRange &&
      aimError < 0.35 &&
      now >= ai.ai.reactionUntil &&
      !ai.input.block &&
      ammo > 0
    ) {
      ai.input.attack = true;
    }
  }
}
