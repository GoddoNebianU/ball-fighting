import { ARENA, getSpawnPoint } from "./config";
import {
  angleDifference,
  distance,
  normalizeAngle,
  segmentCircleHit,
} from "./geometry";
import { clampToArena, stepMovement } from "./movement";
import {
  DEFAULT_WEAPON_INDEX,
  WEAPONS,
  getWeapon,
  type WeaponDef,
} from "./weapons";
import { updateAI } from "./ai";
import {
  createEmptyInput,
  type AIState,
  type GameSnapshot,
  type GameStatus,
  type KillFeedEntry,
  type MoveInput,
  type SimBullet,
  type SimEvent,
  type SimPack,
  type SimPlayer,
} from "./types";

export interface AddPlayerOptions {
  id: string;
  name: string;
  color: number;
  isAI: boolean;
  isHost?: boolean;
  connected?: boolean;
  spawnIndex?: number;
}

export interface WorldOptions {
  maxPlayers?: number;
  random?: () => number;
}

const AI_STEP_SECONDS = 0.1;
const SWITCH_LOCK_MS = 120;
const HIT_FLASH_MS = 150;
const KILL_FEED_LIMIT = 8;
const MAX_STEP_SECONDS = 0.1;
const SPAWN_MARGIN = 80;

function createAIState(): AIState {
  return {
    targetId: null,
    decisionAt: 0,
    strafeDir: 1,
    strafeUntil: 0,
    weaponSwitchAt: 0,
    reactionUntil: 0,
    aimJitter: 0,
  };
}

function sanitizeAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function sanitizeInput(input: MoveInput): MoveInput {
  const weaponIndex = Number.isFinite(input.weaponIndex)
    ? Math.trunc(input.weaponIndex)
    : 0;
  return {
    moveX: sanitizeAxis(input.moveX),
    moveY: sanitizeAxis(input.moveY),
    aim: Number.isFinite(input.aim) ? normalizeAngle(input.aim) : 0,
    attack: Boolean(input.attack),
    block: Boolean(input.block),
    weaponIndex: Math.max(0, Math.min(WEAPONS.length - 1, weaponIndex)),
    reload: Boolean(input.reload),
  };
}

export class World {
  public readonly players = new Map<string, SimPlayer>();
  public readonly bullets = new Map<string, SimBullet>();
  public readonly packs = new Map<string, SimPack>();
  public status: GameStatus = "waiting";
  public tick = 0;
  public serverTime = 0;
  public winnerId: string | null = null;
  public winnerName: string | null = null;
  public events: SimEvent[] = [];
  public killFeed: KillFeedEntry[] = [];

  private readonly maxPlayers: number;
  private readonly random: () => number;
  private spawnCounter = 0;
  private bulletSerial = 0;
  private packSerial = 0;
  private nextPackAt = 0;
  private aiAccumulator = 0;

  constructor(options: WorldOptions = {}) {
    const requested = options.maxPlayers;
    this.maxPlayers =
      typeof requested === "number" && Number.isFinite(requested)
        ? Math.max(1, Math.min(ARENA.maxPlayers, Math.trunc(requested)))
        : ARENA.maxPlayers;
    this.random = options.random ?? Math.random;
  }

  public addPlayer(options: AddPlayerOptions): SimPlayer | null {
    if (this.players.has(options.id)) return null;
    if (this.players.size >= this.maxPlayers) return null;

    const requestedIndex = options.spawnIndex;
    const spawnIndex =
      typeof requestedIndex === "number" && Number.isFinite(requestedIndex)
        ? Math.trunc(requestedIndex)
        : this.spawnCounter;
    this.spawnCounter = Math.max(this.spawnCounter, spawnIndex + 1);

    const spawn = getSpawnPoint(spawnIndex);
    const wantsHost = options.isHost === true;
    const player: SimPlayer = {
      id: options.id,
      name: options.name,
      color: options.color,
      isAI: options.isAI,
      connected: options.connected ?? true,
      isHost: wantsHost && this.getHostId() === null,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      pushVx: 0,
      pushVy: 0,
      aim: 0,
      spawnIndex,
      health: ARENA.maxHealth,
      maxHealth: ARENA.maxHealth,
      weaponIndex: DEFAULT_WEAPON_INDEX,
      ammo: WEAPONS.map((weapon) => weapon.maxAmmo),
      nextAttackAt: 0,
      attackUntil: 0,
      reloadEndAt: 0,
      hitUntil: 0,
      state: "idle",
      isDead: false,
      respawnAt: 0,
      kills: 0,
      deaths: 0,
      input: createEmptyInput(),
      lastProcessedSeq: -1,
      ai: createAIState(),
    };

    this.players.set(player.id, player);
    return player;
  }

  public removePlayer(playerId: string): void {
    if (!this.players.delete(playerId)) return;
    const orphaned: string[] = [];
    for (const [id, bullet] of this.bullets) {
      if (bullet.ownerId === playerId) orphaned.push(id);
    }
    for (const id of orphaned) this.bullets.delete(id);
  }

  public getPlayer(playerId: string): SimPlayer | undefined {
    return this.players.get(playerId);
  }

  public getPlayers(): SimPlayer[] {
    return Array.from(this.players.values());
  }

  public getHumanCount(): number {
    let count = 0;
    for (const player of this.players.values()) {
      if (!player.isAI) count += 1;
    }
    return count;
  }

  public getHostId(): string | null {
    for (const player of this.players.values()) {
      if (player.isHost) return player.id;
    }
    return null;
  }

  public setHost(playerId: string, isHost: boolean): void {
    const player = this.players.get(playerId);
    if (!player) return;
    if (isHost) {
      for (const other of this.players.values()) {
        other.isHost = other.id === playerId;
      }
      return;
    }
    player.isHost = false;
  }

  public setConnected(playerId: string, connected: boolean): void {
    const player = this.players.get(playerId);
    if (player) player.connected = connected;
  }

  public setInput(playerId: string, seq: number, input: MoveInput): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    if (!Number.isFinite(seq)) return false;
    const sequence = Math.trunc(seq);
    if (sequence <= player.lastProcessedSeq) return false;
    player.input = sanitizeInput(input);
    player.lastProcessedSeq = sequence;
    return true;
  }

  public startMatch(): void {
    this.status = "playing";
    this.tick = 0;
    this.serverTime = 0;
    this.winnerId = null;
    this.winnerName = null;
    this.events = [];
    this.killFeed = [];
    this.bullets.clear();
    this.packs.clear();
    this.bulletSerial = 0;
    this.packSerial = 0;
    this.aiAccumulator = 0;
    this.nextPackAt = ARENA.healthPackSpawnMs;

    for (const player of this.players.values()) {
      this.resetPlayer(player);
    }

    this.spawnPack();
  }

  public resetToWaiting(): void {
    this.status = "waiting";
    this.tick = 0;
    this.serverTime = 0;
    this.winnerId = null;
    this.winnerName = null;
    this.events = [];
    this.killFeed = [];
    this.bullets.clear();
    this.packs.clear();
    this.bulletSerial = 0;
    this.packSerial = 0;
    this.aiAccumulator = 0;
    this.nextPackAt = 0;

    for (const player of this.players.values()) {
      this.resetPlayer(player);
    }
  }

  public step(deltaSeconds: number): void {
    if (this.status !== "playing") return;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    const dt = Math.min(MAX_STEP_SECONDS, deltaSeconds);

    this.tick += 1;
    this.serverTime += dt * 1000;
    this.aiAccumulator += dt;
    if (this.aiAccumulator >= AI_STEP_SECONDS) {
      const aiDt = this.aiAccumulator;
      this.aiAccumulator = 0;
      updateAI(this, aiDt);
    }

    for (const player of this.players.values()) {
      if (player.isDead) {
        player.vx = 0;
        player.vy = 0;
        player.pushVx = 0;
        player.pushVy = 0;
        player.state = "idle";
        if (this.serverTime >= player.respawnAt) this.respawnPlayer(player);
        continue;
      }

      if (!player.connected) {
        player.vx = 0;
        player.vy = 0;
        player.pushVx = 0;
        player.pushVy = 0;
        player.state = "idle";
        continue;
      }

      this.updatePlayer(player, dt);
      if (this.status !== "playing") return;
    }

    this.updateBullets(dt);
    if (this.status !== "playing") return;
    this.updatePacks();
    this.checkMatchEnd();
  }

  public getSnapshot(): GameSnapshot {
    const players = this.getPlayers().map((player) => {
      const weapon = getWeapon(player.weaponIndex);
      const rawAmmo = player.ammo[player.weaponIndex] ?? 0;
      const ammo =
        Number.isFinite(weapon.maxAmmo) && Number.isFinite(rawAmmo)
          ? rawAmmo
          : -1;
      return {
        id: player.id,
        name: player.name,
        color: player.color,
        isAI: player.isAI,
        connected: player.connected,
        isHost: player.isHost,
        x: player.x,
        y: player.y,
        aim: player.aim,
        health: Math.max(0, player.health),
        maxHealth: player.maxHealth,
        weaponIndex: player.weaponIndex,
        ammo,
        reloading: player.reloadEndAt > this.serverTime,
        isDead: player.isDead,
        respawnAt: player.respawnAt,
        kills: player.kills,
        deaths: player.deaths,
        state: player.state,
        lastProcessedSeq: player.lastProcessedSeq,
      };
    });

    const bullets = Array.from(this.bullets.values(), (bullet) => ({
      id: bullet.id,
      ownerId: bullet.ownerId,
      weaponIndex: bullet.weapon.index,
      x: bullet.x,
      y: bullet.y,
      vx: bullet.vx,
      vy: bullet.vy,
    }));

    const packs = Array.from(this.packs.values(), (pack) => ({
      id: pack.id,
      x: pack.x,
      y: pack.y,
      healAmount: pack.healAmount,
      expiresAt: pack.expiresAt,
    }));

    const snapshot: GameSnapshot = {
      tick: this.tick,
      serverTime: this.serverTime,
      status: this.status,
      elapsedMs: this.serverTime,
      timeLeftMs: Math.max(0, ARENA.matchDurationMs - this.serverTime),
      scoreLimit: ARENA.scoreLimit,
      players,
      bullets,
      packs,
      killFeed: this.killFeed.slice(-KILL_FEED_LIMIT).map((entry) => ({
        ...entry,
      })),
    };

    if (this.winnerId !== null) snapshot.winnerId = this.winnerId;
    if (this.winnerName !== null) snapshot.winnerName = this.winnerName;
    return snapshot;
  }

  public drainEvents(): SimEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  public isPlaying(): boolean {
    return this.status === "playing";
  }

  public isFinished(): boolean {
    return this.status === "finished";
  }

  private resetPlayer(player: SimPlayer): void {
    const spawn = getSpawnPoint(player.spawnIndex);
    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.pushVx = 0;
    player.pushVy = 0;
    player.aim = 0;
    player.health = player.maxHealth;
    player.weaponIndex = DEFAULT_WEAPON_INDEX;
    player.ammo = WEAPONS.map((weapon) => weapon.maxAmmo);
    player.nextAttackAt = 0;
    player.attackUntil = 0;
    player.reloadEndAt = 0;
    player.hitUntil = 0;
    player.state = "idle";
    player.isDead = false;
    player.respawnAt = 0;
    player.kills = 0;
    player.deaths = 0;
    player.input = createEmptyInput();
    player.lastProcessedSeq = -1;
    player.ai = createAIState();
  }

  private updatePlayer(player: SimPlayer, dt: number): void {
    const input = player.input;
    player.aim = normalizeAngle(input.aim);

    if (
      input.weaponIndex !== player.weaponIndex &&
      input.weaponIndex >= 0 &&
      input.weaponIndex < WEAPONS.length
    ) {
      player.weaponIndex = input.weaponIndex;
      player.reloadEndAt = 0;
      player.nextAttackAt = Math.max(
        player.nextAttackAt,
        this.serverTime + SWITCH_LOCK_MS,
      );
    }

    const weapon = getWeapon(player.weaponIndex);

    if (player.reloadEndAt > 0 && this.serverTime >= player.reloadEndAt) {
      player.ammo[player.weaponIndex] = weapon.maxAmmo;
      player.reloadEndAt = 0;
    }

    const currentAmmo = player.ammo[player.weaponIndex] ?? 0;
    if (
      weapon.reloadMs > 0 &&
      player.reloadEndAt === 0 &&
      (currentAmmo <= 0 || (input.reload && currentAmmo < weapon.maxAmmo))
    ) {
      player.reloadEndAt = this.serverTime + weapon.reloadMs;
    }

    const oldX = player.x;
    const oldY = player.y;
    const moved = stepMovement(player.x, player.y, input, dt, {
      speed: ARENA.playerSpeed,
      blocking: input.block,
      radius: ARENA.playerRadius,
    });
    const clamped = clampToArena(
      moved.x + player.pushVx * dt,
      moved.y + player.pushVy * dt,
      ARENA.playerRadius,
    );
    player.x = clamped.x;
    player.y = clamped.y;
    if (dt > 0) {
      player.vx = (player.x - oldX) / dt;
      player.vy = (player.y - oldY) / dt;
    }

    const decay = Math.exp(-9 * dt);
    player.pushVx *= decay;
    player.pushVy *= decay;
    if (Math.abs(player.pushVx) < 0.5) player.pushVx = 0;
    if (Math.abs(player.pushVy) < 0.5) player.pushVy = 0;

    this.tryAttack(player, weapon);
    this.updatePlayerState(player);
  }

  private tryAttack(player: SimPlayer, weapon: WeaponDef): void {
    const input = player.input;
    if (!input.attack) return;
    if (input.block) return;
    if (this.serverTime < player.nextAttackAt) return;
    if (player.reloadEndAt > 0) return;

    const ammo = player.ammo[player.weaponIndex] ?? 0;
    if (ammo <= 0) return;

    player.nextAttackAt = this.serverTime + weapon.cooldownMs;
    player.attackUntil = this.serverTime + weapon.durationMs;
    player.state = "attack";

    if (weapon.kind === "melee") {
      this.performMelee(player, weapon);
      return;
    }

    this.spawnBullet(player, weapon);
    if (Number.isFinite(ammo)) {
      player.ammo[player.weaponIndex] = ammo - 1;
    }
    if (weapon.reloadMs > 0 && (player.ammo[player.weaponIndex] ?? 0) <= 0) {
      player.reloadEndAt = this.serverTime + weapon.reloadMs;
    }
  }

  private performMelee(player: SimPlayer, weapon: WeaponDef): void {
    this.events.push({
      type: "melee",
      playerId: player.id,
      weaponIndex: weapon.index,
      x: player.x,
      y: player.y,
      aim: player.aim,
    });

    for (const target of this.players.values()) {
      if (target.id === player.id) continue;
      if (target.isDead || !target.connected) continue;
      const dist = distance(player.x, player.y, target.x, target.y);
      if (dist > weapon.range + ARENA.playerRadius) continue;
      const angleToTarget = Math.atan2(
        target.y - player.y,
        target.x - player.x,
      );
      if (angleDifference(player.aim, angleToTarget) > 0.9) continue;
      this.applyDamage(
        player,
        target,
        weapon,
        weapon.damage,
        Math.cos(angleToTarget),
        Math.sin(angleToTarget),
      );
      if (this.status !== "playing") return;
    }
  }

  private spawnBullet(player: SimPlayer, weapon: WeaponDef): void {
    const speed = weapon.projectileSpeed;
    const muzzleX = player.x + Math.cos(player.aim) * (ARENA.playerRadius + 8);
    const muzzleY = player.y + Math.sin(player.aim) * (ARENA.playerRadius + 8);
    const bullet: SimBullet = {
      id: `b${this.bulletSerial}`,
      ownerId: player.id,
      weapon,
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(player.aim) * speed,
      vy: Math.sin(player.aim) * speed,
      damage: weapon.damage,
      radius: ARENA.bulletRadius,
      bornAt: this.serverTime,
      diesAt: this.serverTime + (weapon.range / speed) * 1000,
    };
    this.bulletSerial += 1;
    this.bullets.set(bullet.id, bullet);
    this.events.push({
      type: "shot",
      playerId: player.id,
      weaponIndex: weapon.index,
      x: muzzleX,
      y: muzzleY,
      aim: player.aim,
    });
  }

  private updateBullets(dt: number): void {
    const halfWidth = ARENA.width / 2;
    const halfHeight = ARENA.height / 2;

    for (const bullet of Array.from(this.bullets.values())) {
      if (this.serverTime >= bullet.diesAt) {
        this.bullets.delete(bullet.id);
        continue;
      }

      const oldX = bullet.x;
      const oldY = bullet.y;
      const newX = oldX + bullet.vx * dt;
      const newY = oldY + bullet.vy * dt;
      const hit = this.findBulletHit(bullet, oldX, oldY, newX, newY);

      if (hit) {
        const speed = Math.hypot(bullet.vx, bullet.vy) || 1;
        this.applyDamage(
          this.players.get(bullet.ownerId),
          hit,
          bullet.weapon,
          bullet.damage,
          bullet.vx / speed,
          bullet.vy / speed,
        );
        this.bullets.delete(bullet.id);
        if (this.status !== "playing") return;
        continue;
      }

      if (
        newX < -halfWidth ||
        newX > halfWidth ||
        newY < -halfHeight ||
        newY > halfHeight
      ) {
        this.bullets.delete(bullet.id);
        continue;
      }

      bullet.x = newX;
      bullet.y = newY;
    }
  }

  private findBulletHit(
    bullet: SimBullet,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): SimPlayer | null {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;
    let best: SimPlayer | null = null;
    let bestT = Number.POSITIVE_INFINITY;

    for (const player of this.players.values()) {
      if (player.id === bullet.ownerId) continue;
      if (player.isDead || !player.connected) continue;
      if (
        !segmentCircleHit(
          x1,
          y1,
          x2,
          y2,
          player.x,
          player.y,
          ARENA.playerRadius + bullet.radius,
        )
      ) {
        continue;
      }
      let t = 0;
      if (lengthSq > 0) {
        t = ((player.x - x1) * dx + (player.y - y1) * dy) / lengthSq;
      }
      t = Math.max(0, Math.min(1, t));
      if (t < bestT) {
        bestT = t;
        best = player;
      }
    }

    return best;
  }

  private updatePacks(): void {
    if (this.serverTime >= this.nextPackAt) {
      if (this.packs.size < ARENA.maxHealthPacks) this.spawnPack();
      this.nextPackAt = this.serverTime + ARENA.healthPackSpawnMs;
    }

    for (const pack of Array.from(this.packs.values())) {
      if (this.serverTime >= pack.expiresAt) {
        this.packs.delete(pack.id);
        continue;
      }

      for (const player of this.players.values()) {
        if (player.isDead || !player.connected) continue;
        if (player.health >= player.maxHealth) continue;
        const dist = distance(player.x, player.y, pack.x, pack.y);
        if (dist > ARENA.playerRadius + ARENA.healthPackRadius) continue;
        const healed =
          Math.min(player.maxHealth, player.health + pack.healAmount) -
          player.health;
        player.health += healed;
        this.packs.delete(pack.id);
        this.events.push({
          type: "pack_pickup",
          packId: pack.id,
          playerId: player.id,
          amount: healed,
          x: pack.x,
          y: pack.y,
        });
        break;
      }
    }
  }

  private spawnPack(): void {
    if (this.packs.size >= ARENA.maxHealthPacks) return;
    const rx = Math.min(0.999999, Math.max(0, this.random()));
    const ry = Math.min(0.999999, Math.max(0, this.random()));
    const x = (rx * 2 - 1) * (ARENA.width / 2 - SPAWN_MARGIN);
    const y = (ry * 2 - 1) * (ARENA.height / 2 - SPAWN_MARGIN);
    const pack: SimPack = {
      id: `p${this.packSerial}`,
      x,
      y,
      healAmount: ARENA.healthPackHeal,
      spawnAt: this.serverTime,
      expiresAt: this.serverTime + ARENA.healthPackLifetimeMs,
    };
    this.packSerial += 1;
    this.packs.set(pack.id, pack);
    this.events.push({
      type: "pack_spawn",
      packId: pack.id,
      x: pack.x,
      y: pack.y,
    });
  }

  private applyDamage(
    attacker: SimPlayer | undefined,
    target: SimPlayer,
    weapon: WeaponDef,
    damage: number,
    dirX: number,
    dirY: number,
  ): void {
    if (target.isDead || !target.connected) return;
    if (attacker && attacker.id === target.id) return;

    const blocked = target.input.block;
    const amount = blocked ? Math.max(1, Math.round(damage * 0.5)) : damage;
    const push = weapon.knockback * (blocked ? 0.5 : 1);

    target.health = Math.max(0, target.health - amount);
    target.hitUntil = this.serverTime + HIT_FLASH_MS;

    const length = Math.hypot(dirX, dirY) || 1;
    target.pushVx += (dirX / length) * push;
    target.pushVy += (dirY / length) * push;

    this.events.push({
      type: "damage",
      targetId: target.id,
      attackerId: attacker?.id ?? "",
      amount,
      weaponIndex: weapon.index,
      x: target.x,
      y: target.y,
    });

    if (target.health > 0) return;

    target.isDead = true;
    target.deaths += 1;
    target.respawnAt = this.serverTime + ARENA.respawnMs;
    target.input = createEmptyInput();
    target.attackUntil = 0;
    target.reloadEndAt = 0;
    target.nextAttackAt = 0;
    target.vx = 0;
    target.vy = 0;
    target.pushVx = 0;
    target.pushVy = 0;
    target.state = "idle";

    if (attacker && attacker.id !== target.id) attacker.kills += 1;

    this.events.push({
      type: "death",
      playerId: target.id,
      killerId: attacker?.id ?? "",
      killerName: attacker?.name ?? "",
      victimName: target.name,
      weaponName: weapon.name,
      x: target.x,
      y: target.y,
    });

    this.killFeed.push({
      killerName: attacker?.name || "环境",
      victimName: target.name,
      weaponName: weapon.name,
      at: this.serverTime,
    });
    if (this.killFeed.length > KILL_FEED_LIMIT) {
      this.killFeed.splice(0, this.killFeed.length - KILL_FEED_LIMIT);
    }

    if (attacker && attacker.kills >= ARENA.scoreLimit) {
      this.finishMatch();
    }
  }

  private respawnPlayer(player: SimPlayer): void {
    const spawn = getSpawnPoint(player.spawnIndex);
    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.pushVx = 0;
    player.pushVy = 0;
    player.health = player.maxHealth;
    player.ammo = WEAPONS.map((weapon) => weapon.maxAmmo);
    player.nextAttackAt = 0;
    player.attackUntil = 0;
    player.reloadEndAt = 0;
    player.hitUntil = 0;
    player.state = "idle";
    player.isDead = false;
    player.respawnAt = 0;
    this.events.push({
      type: "respawn",
      playerId: player.id,
      x: player.x,
      y: player.y,
    });
  }

  private updatePlayerState(player: SimPlayer): void {
    if (player.isDead) {
      player.state = "idle";
      return;
    }
    if (player.hitUntil > this.serverTime) {
      player.state = "hit";
      return;
    }
    if (player.attackUntil > this.serverTime) {
      player.state = "attack";
      return;
    }
    if (player.input.block) {
      player.state = "block";
      return;
    }
    const moving =
      Math.abs(player.input.moveX) > 0.01 ||
      Math.abs(player.input.moveY) > 0.01;
    player.state = moving ? "walk" : "idle";
  }

  private checkMatchEnd(): void {
    if (this.serverTime >= ARENA.matchDurationMs) {
      this.finishMatch();
      return;
    }
    for (const player of this.players.values()) {
      if (player.kills >= ARENA.scoreLimit) {
        this.finishMatch();
        return;
      }
    }
  }

  private finishMatch(): void {
    if (this.status !== "playing") return;
    this.status = "finished";

    let winner: SimPlayer | null = null;
    for (const player of this.players.values()) {
      if (
        !winner ||
        player.kills > winner.kills ||
        (player.kills === winner.kills && player.deaths < winner.deaths)
      ) {
        winner = player;
      }
    }

    this.winnerId = winner?.id ?? null;
    this.winnerName = winner?.name ?? null;
    this.events.push({
      type: "match_over",
      winnerId: this.winnerId ?? "",
      winnerName: this.winnerName ?? "",
    });
  }
}
