import { strict as assert } from "node:assert";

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
    this.opened = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error(`cannot connect to ${url}`));
    });
    this.ws.onmessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(String(event.data)) as WireMessage;
        if (!message || typeof message.event !== "string") return;
        this.buffer.push(message);
        if (this.buffer.length > 1000) this.buffer.shift();
        this.flush();
      } catch {
        return;
      }
    };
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
  status: string;
  players: Array<{
    id: string;
    isAI: boolean;
    isDead: boolean;
    x: number;
    kills: number;
    lastProcessedSeq: number;
  }>;
  bullets: Array<{ id: string; ownerId: string }>;
  packs: unknown[];
}
interface RoomResumed {
  roomId: string;
  yourPlayerId: string;
}

const url = process.env.WS_URL ?? "ws://localhost:3000/ws";
const clientA = new TestClient(url);
const clientB = new TestClient(url);

try {
  await clientA.opened;
  await clientB.opened;
  clientA.waitFor("session");
  clientB.waitFor("session");

  await clientA.send("room:create", {
    roomName: "Smoke Room",
    maxPlayers: 4,
    aiDifficulty: "hard",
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
  const started = await clientA.waitFor<{ snapshot: Snapshot }>("game:started");
  assert.equal(started.snapshot.players.length, 4, "AI was not filled");
  assert.equal(
    started.snapshot.players.filter((p) => p.isAI).length,
    2,
    "expected 2 AI players",
  );
  assert.ok(
    started.snapshot.players
      .filter((p) => p.isAI)
      .every((p) => (p as { name?: string }).name?.includes("困难")),
    "room AI difficulty was not applied",
  );

  const before = started.snapshot.players.find(
    (p) => p.id === joined.yourPlayerId,
  );
  assert.ok(before, "joined player missing from snapshot");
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
        weaponIndex: 3,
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
  assert.ok(
    Math.abs(after.x - startX) > 5,
    `player did not move (before=${startX}, after=${after.x})`,
  );

  const withBullets = await clientA.waitFor<Snapshot>(
    "game:snapshot",
    (data) => (data as Snapshot).bullets.length > 0,
    10000,
  );
  assert.ok(withBullets.bullets.length > 0, "no bullets after firing");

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
  assert.equal(resumed.yourPlayerId, joined.yourPlayerId);
  clientB2.close();

  await clientA.send("room:leave", {});
  clientA.close();

  console.log(
    "SMOKE PASS: create/join/start/AI/input/move/bullets/restart-guard/reconnect/leave",
  );
  process.exit(0);
} catch (error) {
  console.error("SMOKE FAIL", error);
  clientA.close();
  clientB.close();
  process.exit(1);
}
