import { MONSTER_KINDS, WILD_MOVES, campType } from "../sim/wildlife";
import { VEHICLE_KINDS } from "../sim/vehicles";
import { zombieRole } from "../sim/zombies";
/**
 * Binary decoder for `game:snapshot` payloads.
 *
 * Mirrors `backend/src/snapshot_codec.rs`; both sides share the fixture bytes
 * in their tests. Keep field order and flags in lockstep with the encoder.
 */

import type {
  BulletSnapshot,
  GameMode,
  GameSnapshot,
  GameStatus,
  KillFeedEntry,
  MonsterSnapshot,
  PackSnapshot,
  PlayerAnimState,
  PlayerSnapshot,
  TreeKind,
  TreeSnapshot,
  Vec2,
  VehicleSeat,
  VehicleSnapshot,
} from "../sim/types";

import { FLEET } from "../sim/fleet";
import { OFFENSE, DEFENSE, type ModSocket } from "../sim/types";
export const SNAPSHOT_CODEC_VERSION = 14;
function readSocket(
  reader: SnapshotReader,
  slot: "offense" | "defense",
): ModSocket {
  const code = reader.u8();
  if (!code) return { module: "empty", rank: 0, readyAt: 0 };
  const module =
    slot === "offense"
      ? readEnum(OFFENSE, code - 1, slot)
      : readEnum(DEFENSE, code - 1 - OFFENSE.length, slot);
  const rank = reader.u8();
  if (rank !== 1 && rank !== 2) throw new Error("invalid socket rank");
  return { module, rank, readyAt: reader.f32() };
}

const MODES: readonly GameMode[] = ["ffa", "team", "zombie"];
const TREE_KINDS: readonly TreeKind[] = ["eye_tree", "tentacle_tree"];
const VEHICLE_SEATS: readonly VehicleSeat[] = ["driver", "passenger"];
const STATUSES: readonly GameStatus[] = [
  "waiting",
  "countdown",
  "playing",
  "finished",
];
const PLAYER_STATES: readonly PlayerAnimState[] = [
  "idle",
  "walk",
  "attack",
  "block",
  "hit",
];

const decoder = new TextDecoder();

class SnapshotReader {
  private readonly view: DataView;
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  public get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private ensure(size: number): void {
    if (size < 0 || this.offset + size > this.bytes.length) {
      throw new Error("truncated snapshot");
    }
  }

  public u8(): number {
    this.ensure(1);
    return this.view.getUint8(this.offset++);
  }

  public u16(): number {
    this.ensure(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  public u32(): number {
    this.ensure(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  public i32(): number {
    this.ensure(4);
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }

  public i64(): number {
    this.ensure(8);
    const value = Number(this.view.getBigInt64(this.offset, true));
    this.offset += 8;
    return value;
  }

  public f32(): number {
    this.ensure(4);
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  public f64(): number {
    this.ensure(8);
    const value = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return value;
  }

  public string(): string {
    const length = this.u16();
    this.ensure(length);
    const start = this.offset;
    this.offset += length;
    return decoder.decode(this.bytes.subarray(start, this.offset));
  }

  public optionalString(): string | undefined {
    return this.u8() === 1 ? this.string() : undefined;
  }

  public point(): Vec2 {
    return { x: this.f32(), y: this.f32() };
  }
}

function readEnum<T extends string>(
  names: readonly T[],
  value: number,
  label: string,
): T {
  const name = names[value];
  if (name === undefined)
    throw new Error(`invalid snapshot ${label}: ${value}`);
  return name;
}

function readVehicle(reader: SnapshotReader): VehicleSnapshot {
  const id = reader.string();
  const kind = readEnum(VEHICLE_KINDS, reader.u8() - 1, "vehicle kind");
  const x = reader.f32();
  const y = reader.f32();
  const aim = reader.f32();
  const speed = reader.f32();
  const turnRate = reader.f32();
  const fuel = reader.f32();
  const health = reader.f32();
  const maxHealth = reader.f32();
  const ramReadyAt = reader.f32(),
    service = reader.u8();
  const driverId = reader.optionalString() ?? null;
  const passengerId = reader.optionalString() ?? null;
  const rig = reader.u8();
  if (rig > FLEET.length) throw new Error("invalid vehicle equipment");
  const equipment = rig
    ? {
        id: FLEET[rig - 1].id,
        ready: reader.f32(),
        active: reader.f32(),
        target: { x: reader.f32(), y: reader.f32() },
        cargo: reader.u16(),
        speedLimit: reader.u16(),
        origin: { x: reader.f32(), y: reader.f32() },
        direction: reader.f32(),
      }
    : undefined;
  return {
    id,
    kind,
    x,
    y,
    aim,
    speed,
    turnRate,
    fuel,
    health,
    maxHealth,
    ramReadyAt,
    service,
    driverId,
    passengerId,
    ...(equipment ? { equipment } : {}),
  };
}

function readTree(reader: SnapshotReader): TreeSnapshot {
  const id = reader.string();
  const kind = readEnum(TREE_KINDS, reader.u8() - 1, "tree kind");
  const x = reader.f32();
  const y = reader.f32();
  const health = reader.f32();
  const maxHealth = reader.f32();
  return { id, kind, x, y, health, maxHealth };
}

function readMonster(reader: SnapshotReader): MonsterSnapshot {
  const id = reader.string();
  const x = reader.f32();
  const y = reader.f32();
  const z = reader.f32();
  const aim = reader.f32();
  const health = reader.f32();
  const maxHealth = reader.f32();
  const kind = readEnum(MONSTER_KINDS, reader.u8() - 1, "monster kind");
  const ranged =
    (kind === "zombie" && zombieRole(id) === "bloater") ||
    campType(kind) === 0 ||
    kind === "dredger" ||
    kind === "hydra";
  const code = kind === "grove" || kind === "zombie" ? 0 : reader.u8();
  const cast = code
    ? {
        kind: readEnum(WILD_MOVES, code - 1, "wild move"),
        origin: reader.point(),
        target: reader.point(),
        start: reader.f32(),
        due: reader.f32(),
      }
    : undefined;
  return {
    id,
    x,
    y,
    aim,
    z,
    kind,
    ranged,
    ...(cast ? { cast } : {}),
    health,
    maxHealth,
    ...(kind === "grove" ? { ownerId: reader.string() } : {}),
  };
}

function readPlayer(reader: SnapshotReader): PlayerSnapshot {
  const id = reader.string();
  const name = reader.string();
  const color = reader.u32();
  const flags = reader.u8();
  const state = readEnum(PLAYER_STATES, reader.u8(), "player state");
  const team = reader.u8();
  const skin = reader.u8();
  const level = reader.u8();
  const x = reader.f32();
  const y = reader.f32();
  const aim = reader.f32();
  const z = reader.f32();
  const health = reader.f32();
  const maxHealth = reader.f32();
  const ammo = reader.f32();
  const protectedUntil = reader.f32();
  const respawnAt = reader.f32();
  const weaponIndex = reader.i32();
  const reloadEndAt = flags & 8 ? reader.f32() : undefined;
  const swing =
    flags & 64
      ? {
          weapon: reader.u8(),
          angle: reader.f32(),
          reach: reader.f32(),
          back: reader.f32(),
          width: reader.f32(),
        }
      : undefined;
  const seal = flags & 128 ? reader.string() : undefined;
  const kills = reader.u32();
  const deaths = reader.u32();
  const gold = reader.u32();
  const lastProcessedSeq = reader.i64();
  const vitalityLevel = reader.u8();
  const bounty = reader.u8();
  const shieldReadyAt = reader.f32();
  const vehicleReadyAt = reader.f32();
  const offense = readSocket(reader, "offense");
  const defense = readSocket(reader, "defense");
  const shield = reader.u8(),
    frenzy = reader.u8(),
    barrage = reader.u8(),
    storm = reader.u8();
  const buff = readEnum(
    ["none", "bless", "stoneskin", "haste"] as const,
    reader.u8(),
    "buff",
  );
  const buffUntil = reader.f32();
  const vehicleKindCode = reader.u8();
  const vehicleKind =
    vehicleKindCode === 0
      ? null
      : readEnum(VEHICLE_KINDS, vehicleKindCode - 1, "player vehicle kind");
  const vehicleSeatCode = reader.u8();
  const vehicleSeat =
    vehicleSeatCode === 0
      ? null
      : readEnum(VEHICLE_SEATS, vehicleSeatCode - 1, "player vehicle seat");
  const vehicleFuel = reader.f32();
  return {
    id,
    name,
    color,
    isAI: (flags & 1) !== 0,
    connected: (flags & 2) !== 0,
    isHost: (flags & 4) !== 0,
    ...(reloadEndAt !== undefined ? { reloadEndAt } : {}),
    reloading: (flags & 8) !== 0,
    isDead: (flags & 16) !== 0,
    driving: (flags & 32) !== 0,
    state,
    team,
    skin,
    level,
    x,
    y,
    aim,
    z,
    health,
    maxHealth,
    ammo,
    protectedUntil,
    respawnAt,
    weaponIndex,
    ...(swing ? { swing } : {}),
    ...(seal ? { seal } : {}),
    kills,
    deaths,
    gold,
    lastProcessedSeq,
    vitalityLevel,
    bounty,
    offense,
    defense,
    shieldReadyAt,
    vehicleReadyAt,
    shield,
    frenzy,
    barrage,
    storm,
    buff,
    buffUntil,
    vehicleKind,
    vehicleSeat,
    vehicleFuel,
  };
}

function readBullet(reader: SnapshotReader): BulletSnapshot {
  return {
    id: reader.string(),
    ownerId: reader.string(),
    weaponIndex: reader.i32(),
    x: reader.f32(),
    y: reader.f32(),
    vx: reader.f32(),
    vy: reader.f32(),
    z: reader.f32(),
  };
}

function readPack(reader: SnapshotReader): PackSnapshot {
  return {
    id: reader.string(),
    x: reader.f32(),
    y: reader.f32(),
    healAmount: reader.f32(),
    expiresAt: reader.f32(),
  };
}

function readKill(reader: SnapshotReader): KillFeedEntry {
  return {
    killerName: reader.string(),
    victimName: reader.string(),
    weaponName: reader.string(),
    at: reader.f32(),
  };
}

export function decodeSnapshot(bytes: Uint8Array): GameSnapshot {
  const reader = new SnapshotReader(bytes);
  const version = reader.u8();
  if (version !== SNAPSHOT_CODEC_VERSION) {
    throw new Error(`unsupported snapshot version ${version}`);
  }
  const mode = readEnum(MODES, reader.u8(), "mode");
  const status = readEnum(STATUSES, reader.u8(), "status");
  const teamScores: [number, number] = [reader.u32(), reader.u32()];
  const shops = Array.from({ length: reader.u8() }, () => reader.point());
  const strikes = Array.from({ length: reader.u16() }, () => ({
    origin: reader.point(),
    target: reader.point(),
    start: reader.f32(),
    due: reader.f32(),
    kind: reader.u8(),
  }));
  const defense = {
    base: reader.point(),
    health: reader.u8(),
    wave: reader.u8(),
    waves: reader.u8(),
    pending: reader.u8(),
    nextWaveAt: reader.f32(),
  };
  const tick = reader.u32();
  const serverTime = reader.f64();
  const elapsedMs = reader.f32();
  const timeLeftMs = reader.f32();
  const scoreLimit = reader.u32();

  const coins: Vec2[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    coins.push(reader.point());
  }
  const vehicles: VehicleSnapshot[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    vehicles.push(readVehicle(reader));
  }
  const trees: TreeSnapshot[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    trees.push(readTree(reader));
  }
  const searchedHouses: string[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    searchedHouses.push(reader.string());
  }
  const monsters: MonsterSnapshot[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    monsters.push(readMonster(reader));
  }
  const players: PlayerSnapshot[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    players.push(readPlayer(reader));
  }
  const bullets: BulletSnapshot[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    bullets.push(readBullet(reader));
  }
  const packs: PackSnapshot[] = [];
  for (let i = 0, count = reader.u16(); i < count; i += 1) {
    packs.push(readPack(reader));
  }
  const killFeed: KillFeedEntry[] = [];
  for (let i = 0, count = reader.u8(); i < count; i += 1) {
    killFeed.push(readKill(reader));
  }
  const winnerId = reader.optionalString();
  const winnerName = reader.optionalString();
  if (reader.remaining !== 0) {
    throw new Error(`snapshot has ${reader.remaining} trailing bytes`);
  }

  return {
    mode,
    teamScores,
    monsters,
    vehicles,
    trees,
    searchedHouses,
    coins,
    shops,
    strikes,
    defense,
    tick,
    serverTime,
    status,
    elapsedMs,
    timeLeftMs,
    scoreLimit,
    players,
    bullets,
    packs,
    killFeed,
    ...(winnerId === undefined ? {} : { winnerId }),
    ...(winnerName === undefined ? {} : { winnerName }),
  };
}
