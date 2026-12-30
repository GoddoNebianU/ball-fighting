import { campType } from "../shared/sim/wildlife";
import { ARENA } from "../shared/sim/config";
import { strict as assert } from "node:assert";

import { FLAME } from "../shared/sim/fields";
import { FIRE_WALL } from "../shared/sim/weapons";
import { decodeSnapshot } from "../shared/net/snapshotCodec";

import type { GameSnapshot, GameMap, SimEvent } from "../shared/sim/types";

type WireMessage = { event: string; data?: unknown };

class TestClient {
  private ws: WebSocket;
  private buffer: WireMessage[] = [];
  private waiters = new Set<{
    event: string;
    predicate?: (data: unknown) => boolean;
    resolve: (data: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  public readonly opened: Promise<void>;

  constructor(private url: string) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = "arraybuffer";
    this.opened = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error(`cannot connect to ${url}`));
    });
    this.ws.onmessage = (event: MessageEvent) => {
      const data: unknown = event.data;
      if (typeof data !== "string") {
        let bytes: Uint8Array | null = null;
        if (data instanceof ArrayBuffer) {
          bytes = new Uint8Array(data);
        } else if (ArrayBuffer.isView(data)) {
          bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        }
        if (!bytes) return;
        try {
          this.push({
            event: "game:snapshot",
            data: decodeSnapshot(bytes),
          });
        } catch {
          return;
        }
        return;
      }
      try {
        const message = JSON.parse(data) as WireMessage;
        if (!message || typeof message.event !== "string") return;
        if (message.event === "ping") void this.send("pong", message.data);
        this.push(message);
      } catch {
        return;
      }
    };
  }

  private push(message: WireMessage): void {
    this.buffer.push(message);
    if (this.buffer.length > 1000) this.buffer.shift();
    this.flush();
  }

  public clearBuffer(): void {
    this.buffer.length = 0;
  }

  public async send(event: string, data?: unknown): Promise<void> {
    await this.opened;
    this.ws.send(JSON.stringify({ event, data }));
  }

  public waitFor<T = unknown>(
    event: string,
    predicate?: (data: unknown) => boolean,
    timeoutMs = 8000,
  ): Promise<T> {
    const existingIndex = this.buffer.findIndex(
      (m) => m.event === event && (!predicate || predicate(m.data)),
    );
    if (existingIndex >= 0) {
      const [message] = this.buffer.splice(existingIndex, 1);
      return Promise.resolve(message.data as T);
    }

    return new Promise<T>((resolve, reject) => {
      const waiter = {
        event,
        predicate,
        resolve: resolve as (data: unknown) => void,
        reject,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          reject(new Error(`timeout waiting for ${event}`));
        }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  public close(): void {
    this.ws.close();
  }

  private flush(): void {
    for (const waiter of [...this.waiters]) {
      const index = this.buffer.findIndex(
        (m) =>
          m.event === waiter.event &&
          (!waiter.predicate || waiter.predicate(m.data)),
      );
      if (index < 0) continue;
      const [message] = this.buffer.splice(index, 1);
      this.waiters.delete(waiter);
      clearTimeout(waiter.timer);
      waiter.resolve(message.data);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RoomCreated {
  roomId: string;
  yourPlayerId: string;
  sessionToken: string;
  players: unknown[];
}
interface Snapshot {
  mode: string;
  vehicles: Array<{
    equipment?: { id: string };
    kind: string;
    driverId: string | null;
    ramReadyAt: number;
    service: number;
    health: number;
    maxHealth: number;
    speed: number;
    turnRate: number;
  }>;
  trees: Array<{ kind: string; health: number }>;
  searchedHouses: string[];
  monsters: Array<{ kind: string; ranged: boolean }>;
  shops: { x: number; y: number }[];
  strikes: unknown[];
  status: string;
  players: Array<{
    id: string;
    skin: number;
    weaponIndex: number;
    ammo: number;
    team: number;
    isAI: boolean;
    isDead: boolean;
    x: number;
    z: number;
    kills: number;
    lastProcessedSeq: number;
    vehicleReadyAt: number;
  }>;
  bullets: Array<{ z: number; id: string; ownerId: string }>;
  packs: unknown[];
}
interface RoomResumed {
  map: GameMap;
  snapshot: Snapshot;
  roomId: string;
  yourPlayerId: string;
}
interface RoomJoinedMidGame {
  roomId: string;
  yourPlayerId: string;
  status: string;
  allowAiTakeover: boolean;
  snapshot?: Snapshot;
}

const url = process.env.WS_URL ?? "ws://localhost:3000/ws";
async function smokeZombieDefense(): Promise<void> {
  const host = new TestClient(url);
  const partner = new TestClient(url);
  try {
    await host.send("room:create", {
      roomName: "Smoke Defense",
      playerName: "Host",
      mode: "zombie",
      maxPlayers: 3,
    });
    const { roomId } = await host.waitFor<RoomCreated>("room:created");
    await partner.send("room:join", { roomId, playerName: "Partner" });
    const { yourPlayerId } = await partner.waitFor<{ yourPlayerId: string }>(
      "room:joined",
    );
    await host.send("game:start", {});
    const { snapshot, map } = await host.waitFor<{
      snapshot: GameSnapshot;
      map: GameMap;
    }>("game:started");
    assert.equal(map.season, "bastion");
    assert.equal(map.state.coils.length, 3);
    assert.equal(snapshot.mode, "zombie");
    assert.equal(snapshot.players.length, 3);
    assert.ok(snapshot.players.some((p) => p.id === yourPlayerId));
    assert.equal(snapshot.players.filter((p) => p.isAI).length, 1);
    assert.ok(snapshot.players.every((p) => p.team === 1));
    assert.equal(snapshot.defense.health, 100);
    assert.equal(snapshot.defense.wave, 0);
    assert.equal(snapshot.defense.waves, 20);
    assert.equal(snapshot.timeLeftMs + snapshot.serverTime, 600_000);
    assert.ok(snapshot.defense.nextWaveAt > snapshot.serverTime);
    assert.equal(snapshot.monsters.length, 0);

    const initial = snapshot.players.find((p) => p.id === yourPlayerId)!;
    assert.deepEqual(initial.offense, { module: "empty", rank: 0, readyAt: 0 });
    assert.equal(initial.bounty, 0);
    await partner.send("shop:buy", { item: "siege" });
    await partner.send("shop:buy", { item: "guard" });
    const receipt = await host.waitFor<{ events: SimEvent[] }>(
      "game:events",
      (data) =>
        (data as { events: SimEvent[] }).events.some(
          (e) => e.type === "trade" && e.playerId === yourPlayerId,
        ),
    );
    assert.deepEqual(
      receipt.events.find(
        (e) => e.type === "trade" && e.playerId === yourPlayerId,
      ),
      { type: "trade", playerId: yourPlayerId, item: "siege", cost: 10 },
    );
    // Compare the partner's binary wave state with the host's JSON start payload.
    const wave = await partner.waitFor<GameSnapshot>(
      "game:snapshot",
      (data) => (data as GameSnapshot).defense.wave === 1,
    );
    const equipped = wave.players.find((p) => p.id === yourPlayerId)!;
    assert.equal(equipped.gold, 0);
    assert.deepEqual(equipped.offense, {
      module: "siege",
      rank: 1,
      readyAt: 0,
    });
    assert.equal(equipped.defense.rank, 0);
    assert.equal(wave.mode, "zombie");
    assert.equal(wave.defense.waves, 20);
    assert.deepEqual(wave.defense.base, snapshot.defense.base);
    assert.equal(wave.defense.nextWaveAt, 0);
    assert.ok(wave.defense.pending > 0);
    assert.ok(
      wave.monsters.every(
        (m) => m.kind === "zombie" && m.x < wave.defense.base.x && m.health > 0,
      ),
    );
    assert.equal(new Set(wave.monsters.map((m) => m.y)).size, 3);
    const next = await host.waitFor<GameSnapshot>("game:snapshot", (data) => {
      const d = (data as GameSnapshot).defense;
      return d.wave === 1 && d.pending < wave.defense.pending;
    });
    assert.equal(
      next.monsters.length + next.defense.pending,
      wave.monsters.length + wave.defense.pending,
    );
    const alert = await host.waitFor<{ events: SimEvent[] }>(
      "game:events",
      (data) =>
        (data as { events: SimEvent[] }).events.some(
          (e) => e.type === "field_changed" && e.reason === "incoming",
        ),
      10000,
    );
    const field = alert.events.find((e) => e.type === "field_changed");
    assert.ok(
      field?.state.drop &&
        field.state.drop.landsAt < field.state.drop.expiresAt,
    );
    await partner.send("room:leave", {});
    await host.send("room:leave", {});
  } finally {
    partner.close();
    host.close();
  }
}

const clientA = new TestClient(url);
const clientB = new TestClient(url);

try {
  await clientA.opened;
  await clientB.opened;
  clientA.waitFor("session");
  clientB.waitFor("session");

  await clientA.send("room:create", {
    roomName: "Smoke Room",
    mode: "team",
    skin: 4,
    maxPlayers: 4,
    aiDifficulty: "hard",
    aiDifficulties: ["easy", "hard", "normal"],
    playerName: "SmokeA",
    color: 0x4488ff,
  });
  const created = await clientA.waitFor<RoomCreated>("room:created");
  await clientA.waitFor(
    "room:state",
    (data) => (data as { aiDifficulty?: string }).aiDifficulty === "hard",
  );
  assert.ok(created.roomId, "room id missing");
  assert.ok(created.sessionToken, "session token missing");
  assert.equal(created.players.length, 1);

  await clientB.send("room:join", {
    roomId: created.roomId,
    playerName: "SmokeB",
    skin: 5,
    color: 0xff8844,
  });
  const joined = await clientB.waitFor<{
    yourPlayerId: string;
    sessionToken: string;
  }>("room:joined");
  assert.ok(joined.yourPlayerId, "joined player id missing");
  assert.ok(joined.sessionToken, "joined session token missing");
  await clientA.waitFor(
    "room:state",
    (data) => (data as { players: unknown[] }).players.length === 2,
  );

  await clientA.send("game:start", {});
  await clientA.waitFor("game:starting");
  const started = await clientA.waitFor<{
    snapshot: Snapshot;
    map: GameMap;
  }>("game:started");
  const mage = started.snapshot.players.find(
    (p) => p.id === created.yourPlayerId,
  );
  assert.ok(
    mage && mage.skin === 4 && mage.weaponIndex === 9 && mage.ammo === 100,
  );
  await clientA.send("player:input", {
    seq: 1,
    input: { weaponIndex: 10, aim: 0, attack: true },
  });
  await clientA.waitFor("game:snapshot", (data) => {
    const cast = data as Snapshot;
    return (
      cast.players.some(
        (p) =>
          p.id === created.yourPlayerId &&
          p.weaponIndex === 10 &&
          p.ammo < 80 &&
          p.ammo >= 76,
      ) && cast.bullets.some((b) => b.ownerId === created.yourPlayerId)
    );
  });
  await clientA.send("player:input", {
    seq: 2,
    input: { weaponIndex: 11, attack: false },
  });
  await clientA.waitFor("game:snapshot", (data) =>
    (data as Snapshot).players.some(
      (p) =>
        p.id === created.yourPlayerId && p.weaponIndex === 11 && p.ammo < 100,
    ),
  );
  // Let the opening salvo recover before placing a short wall near spawn.
  await sleep(1100);
  await clientA.send("player:input", {
    seq: 3,
    input: { weaponIndex: FIRE_WALL, attack: true, aim: 0, throwRange: 80 },
  });
  await clientB.waitFor("game:snapshot", (data) =>
    (data as GameSnapshot).strikes.some(
      (s) => s.kind === FLAME && s.due > s.start,
    ),
  );
  await clientA.send("player:input", {
    seq: 4,
    input: { weaponIndex: 11, attack: false },
  });
  assert.equal(started.map.season, "strait");
  assert.equal(started.map.width, 3200);
  assert.ok(started.map.obstacles.length);
  assert.equal(started.map.height, 2100);
  assert.equal(started.map.roads.length, 5);
  assert.equal(started.map.decks.length, 5);
  assert.equal(started.map.state.gates.length, 2);
  assert.equal(started.map.houses.length, 4);
  assert.deepEqual(
    new Set(started.map.houses.map((h) => h.roofHeight)),
    new Set([120, 240]),
  );
  assert.ok(started.snapshot.players.every((p) => Number.isFinite(p.z)));
  assert.equal(started.snapshot.mode, "team");
  assert.ok(started.snapshot.players.every((p) => p.vehicleReadyAt === 0));
  assert.equal(started.snapshot.vehicles.length, 4);
  const vehicleKinds = new Set(
    started.snapshot.vehicles.map((vehicle) => vehicle.kind),
  );
  for (const kind of ["buggy", "horse"]) {
    assert.ok(vehicleKinds.has(kind), `missing vehicle kind ${kind}`);
  }
  assert.ok(
    started.snapshot.vehicles.every(
      (vehicle) =>
        vehicle.driverId === null &&
        vehicle.equipment === undefined &&
        vehicle.health === vehicle.maxHealth &&
        vehicle.ramReadyAt === 0 &&
        vehicle.service === 0 &&
        vehicle.speed === 0 &&
        vehicle.turnRate === 0,
    ),
    "fresh vehicles should start empty, stationary and at full durability",
  );
  for (const [i, m] of started.snapshot.monsters.entries()) {
    assert.equal(campType(m.kind), i);
    assert.equal(m.health, m.maxHealth);
    assert.equal(m.cast, undefined);
    assert.equal(
      m.ranged,
      i === 0 || m.kind === "dredger" || m.kind === "hydra",
    );
  }
  assert.ok(started.snapshot.trees.length > 0, "harvest trees missing");
  assert.deepEqual(started.snapshot.searchedHouses, []);
  assert.equal(started.snapshot.shops.length, 3);
  assert.equal(started.snapshot.monsters.length, 3);
  assert.deepEqual(started.snapshot.strikes, []);
  for (const player of started.snapshot.players) {
    assert.equal(Reflect.get(player, "gold"), 10);
    assert.equal(Reflect.get(player, "maxHealth"), ARENA.maxHealth);
  }
  for (const player of started.snapshot.players)
    for (const key of ["shield", "frenzy", "barrage", "storm"])
      assert.equal(Reflect.get(player, key), 0);
  assert.equal(started.snapshot.players.filter((p) => p.team === 1).length, 2);
  assert.equal(started.snapshot.players.length, 4, "AI was not filled");
  assert.equal(
    started.snapshot.players.filter((p) => p.isAI).length,
    2,
    "expected 2 AI players",
  );
  const bots = started.snapshot.players.filter((p) => p.isAI);
  assert.deepEqual(
    bots.map((p) => (p as { name?: string }).name),
    ["AI 1·简单", "AI 2·困难"],
  );
  assert.ok(bots.every((p) => [0, 4, 5, 6, 7, 8, 9, 10].includes(p.skin)));

  const before = started.snapshot.players.find(
    (p) => p.id === joined.yourPlayerId,
  );
  assert.ok(before, "joined player missing from snapshot");
  assert.equal(before.skin, 5);
  assert.equal(before.weaponIndex, 12);
  assert.equal(before.team, 2);
  const startX = before.x;

  for (let seq = 1; seq <= 30; seq++) {
    await clientB.send("player:input", {
      seq,
      input: {
        moveX: 1,
        moveY: 0,
        aim: 0,
        attack: true,
        block: false,
        weaponIndex: seq === 1 ? 3 : 12,
        reload: false,
      },
    });
    await sleep(40);
  }

  const moved = await clientB.waitFor<Snapshot>(
    "game:snapshot",
    (data) => {
      const player = (data as Snapshot).players.find(
        (p) => p.id === joined.yourPlayerId,
      );
      return !!player && player.lastProcessedSeq >= 20;
    },
    8000,
  );
  const after = moved.players.find((p) => p.id === joined.yourPlayerId);
  assert.ok(after, "player missing after input");
  assert.equal(after.weaponIndex, 12);
  assert.ok(
    Math.abs(after.x - startX) > 5,
    `player did not move (before=${startX}, after=${after.x})`,
  );

  const withBullets = await clientA.waitFor<Snapshot>(
    "game:snapshot",
    (data) => (data as Snapshot).bullets.length > 0,
    10000,
  );
  assert.ok(withBullets.bullets.every((b) => Number.isFinite(b.z)));
  assert.ok(withBullets.bullets.length > 0, "no bullets after firing");

  const heartbeat = await clientA.waitFor<{ tickHz: number; rttMs: number }>(
    "ping",
    (data) => typeof (data as { tickHz?: number }).tickHz === "number",
  );
  assert.ok(heartbeat.tickHz > 0 && heartbeat.tickHz <= 65);
  assert.ok(Number.isFinite(heartbeat.rttMs));

  // Non-hosts cannot change room settings.
  await clientB.send("room:settings", { allowAiTakeover: false });
  const notHost = await clientB.waitFor<{ error: string }>("room:error");
  assert.equal(notHost.error, "not_host", "non-host changed room settings");

  await clientA.send("room:settings", {
    allowAiTakeover: false,
    aiDifficulties: ["easy"],
  });
  assert.equal(
    (await clientA.waitFor<{ error: string }>("room:error")).error,
    "invalid_request",
  );
  await clientA.send("room:settings", {
    aiDifficulties: ["normal", "easy", "hard"],
  });
  await clientB.waitFor("room:state", (data) => {
    const s = data as {
      aiDifficulties: string[];
      allowAiTakeover: boolean;
      players: { aiSlot?: number; name: string }[];
    };
    return (
      s.aiDifficulties.join() === "normal,easy,hard" &&
      s.allowAiTakeover &&
      s.players.some((p) => p.aiSlot === 0 && p.name === "AI 1·普通") &&
      s.players.some((p) => p.aiSlot === 1 && p.name === "AI 2·简单")
    );
  });
  // Turn AI takeover off, then back on, observing room state.
  await clientA.send("room:settings", { allowAiTakeover: false });
  await clientA.waitFor(
    "room:state",
    (data) => (data as { allowAiTakeover?: boolean }).allowAiTakeover === false,
  );

  const clientD = new TestClient(url);
  await clientD.opened;
  clientD.waitFor("session");
  const takeoverListed = (enabled: boolean) => (payload: unknown) =>
    (
      payload as {
        rooms: { id: string; status: string; canTakeOverAi: boolean }[];
      }
    ).rooms.some(
      (room) =>
        room.id === created.roomId &&
        room.status === "playing" &&
        room.canTakeOverAi === enabled,
    );
  await clientD.send("room:list", {});
  await clientD.waitFor("room:list", takeoverListed(false));
  await clientD.send("room:join", {
    roomId: created.roomId,
    playerName: "SmokeD",
    color: 0x88cc44,
  });
  const blocked = await clientD.waitFor<{ error: string }>("room:error");
  assert.equal(
    blocked.error,
    "game_already_started",
    "mid-game join allowed with takeover disabled",
  );
  await clientA.send("room:settings", {
    allowAiTakeover: true,
    aiDifficulty: "easy",
    teams: { [created.yourPlayerId]: 2, [joined.yourPlayerId]: 1 },
  });
  await clientD.waitFor("room:list", takeoverListed(true));
  await clientA.waitFor("room:state", (data) => {
    const state = data as {
      allowAiTakeover: boolean;
      aiDifficulty: string;
      aiDifficulties: string[];
      players: { id: string; team: number; isAI: boolean; name: string }[];
    };
    return (
      state.allowAiTakeover &&
      state.aiDifficulty === "easy" &&
      state.aiDifficulties.length === 0 &&
      state.players
        .filter((p) => p.isAI)
        .every((p) => p.name.endsWith("简单")) &&
      state.players.find((p) => p.id === created.yourPlayerId)?.team === 2 &&
      state.players.find((p) => p.id === joined.yourPlayerId)?.team === 1
    );
  });

  // A third player joins mid-match and takes over one of the AI slots.
  const clientC = new TestClient(url);
  await clientC.opened;
  clientC.waitFor("session");
  await clientC.send("room:join", {
    roomId: created.roomId,
    playerName: "SmokeC",
    color: 0xcc44ff,
  });
  const midJoin = await clientC.waitFor<RoomJoinedMidGame>("room:joined");
  assert.equal(midJoin.status, "playing", "mid-game join status");
  assert.equal(midJoin.allowAiTakeover, true, "takeover flag missing");
  assert.ok(midJoin.snapshot, "mid-game join did not include a snapshot");
  const takeover = midJoin.snapshot.players.find(
    (p) => p.id === midJoin.yourPlayerId,
  );
  assert.ok(takeover, "mid-game joiner missing from snapshot");
  assert.equal(takeover.isAI, false, "mid-game joiner is still an AI");
  assert.equal(
    midJoin.snapshot.players.filter((p) => p.isAI).length,
    1,
    "AI slot was not replaced",
  );
  await clientA.waitFor("room:state", (data) =>
    (data as { players: Array<{ id: string }> }).players.some(
      (p) => p.id === midJoin.yourPlayerId,
    ),
  );

  assert.equal(
    midJoin.snapshot.players.find((p) => p.id === created.yourPlayerId)?.team,
    2,
  );
  await clientD.send("room:join", {
    roomId: created.roomId,
    playerName: "SmokeD",
  });
  await clientD.waitFor("room:joined");
  await clientD.waitFor("room:list", takeoverListed(false));
  const late = new TestClient(url);
  await late.send("room:join", {
    roomId: created.roomId,
    playerName: "SmokeLate",
  });
  assert.equal(
    (await late.waitFor<{ error: string }>("room:error")).error,
    "room_full",
  );
  late.close();
  clientA.clearBuffer();
  await clientD.send("room:leave", {});
  await clientA.waitFor("room:list", takeoverListed(true));
  await clientA.waitFor("game:snapshot", (data) =>
    (data as { players: { isAI: boolean }[] }).players.some((p) => p.isAI),
  );
  clientD.close();
  clientC.close();

  // Drop countdown pings buffered before the match started.
  clientA.clearBuffer();
  let restartedLiveMatch = false;
  await clientA.send("game:restart", {});
  try {
    await clientA.waitFor("game:starting", undefined, 700);
    restartedLiveMatch = true;
  } catch {
    // Expected: a host must not reset a live match.
  }
  assert.equal(restartedLiveMatch, false, "host restarted a live match");

  clientB.close();
  await sleep(350);
  const clientB2 = new TestClient(url);
  await clientB2.opened;
  clientB2.waitFor("session");
  await clientB2.send("session:resume", { token: joined.sessionToken });
  await sleep(50);
  const resumed = await clientB2.waitFor<RoomResumed>(
    "room:resumed",
    undefined,
    6000,
  );
  assert.equal(resumed.roomId, created.roomId);
  assert.equal(resumed.map.season, "strait");
  for (const g of resumed.map.state.gates)
    assert.equal(
      resumed.map.obstacles.some(
        (o) => o.kind === "lift" && o.y === g.barrier.y,
      ),
      !g.openUntil,
    );
  assert.equal(resumed.snapshot.mode, "team");
  assert.equal(
    resumed.snapshot.players.find((p) => p.id === joined.yourPlayerId)?.skin,
    5,
  );
  assert.equal(resumed.yourPlayerId, joined.yourPlayerId);
  clientB2.close();

  await clientA.send("room:leave", {});
  clientA.close();

  const solo = new TestClient(url);
  try {
    await solo.send("room:create", {
      roomName: "Smoke Market",
      playerName: "Scout",
      maxPlayers: 2,
      mode: "ffa",
    });
    const market = await solo.waitFor<{ mapId: string }>("room:created");
    assert.equal(market.mapId, "delta");
    await solo.send("game:start", {});
    const { map } = await solo.waitFor<{ map: GameMap }>("game:started");
    assert.equal(map.season, "delta");
    assert.equal(map.state.gates.length, 0);
    assert.equal(map.decks.length, 9);
    await solo.send("room:leave", {});
  } finally {
    solo.close();
  }
  await smokeZombieDefense();
  console.log(
    "SMOKE PASS: delta/strait/bastion/ffa/team/zombie/skin/mage/monsters/vehicles/shop/create/join/start/AI/input/move/bullets/restart-guard/mid-join-takeover/settings/reconnect/leave",
  );
  process.exit(0);
} catch (error) {
  console.error("SMOKE FAIL", error);
  clientA.close();
  clientB.close();
  process.exit(1);
}
