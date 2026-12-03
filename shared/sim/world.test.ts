import { describe, expect, test } from "bun:test";

import { ARENA } from "./config";
import {
  createEmptyInput,
  type MoveInput,
  type SimPack,
  type SimPlayer,
} from "./types";
import { World } from "./world";

const STEP = 1 / 60;

function input(overrides: Partial<MoveInput> = {}): MoveInput {
  return { ...createEmptyInput(), ...overrides };
}

interface Fixture {
  world: World;
  attacker: SimPlayer;
  target: SimPlayer;
}

function makeFixture(): Fixture {
  const world = new World({ maxPlayers: 4, random: () => 0.5 });
  const attacker = world.addPlayer({
    id: "attacker",
    name: "Attacker",
    color: 0xff0000,
    isAI: false,
    isHost: true,
  });
  const target = world.addPlayer({
    id: "target",
    name: "Target",
    color: 0x00ff00,
    isAI: false,
  });
  if (!attacker || !target) {
    throw new Error("test fixture failed to create players");
  }
  world.startMatch();
  return { world, attacker, target };
}

function placeDuel(attacker: SimPlayer, target: SimPlayer): void {
  attacker.x = 0;
  attacker.y = 0;
  target.x = 200;
  target.y = 0;
}

function stepFor(world: World, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds; elapsed += STEP) {
    world.step(STEP);
  }
}

function firePistol(world: World, attacker: SimPlayer): void {
  world.setInput(
    attacker.id,
    1,
    input({ weaponIndex: 2, aim: 0, attack: true }),
  );
}

function packAt(pack: SimPack, x: number, y: number): SimPack {
  return { ...pack, x, y };
}

describe("World input ordering", () => {
  test("ignores input packets that are not newer than the last processed one", () => {
    const { world, attacker } = makeFixture();

    expect(world.setInput(attacker.id, 2, input({ moveX: 1 }))).toBe(true);
    expect(world.setInput(attacker.id, 2, input({ moveX: -1 }))).toBe(false);
    expect(world.setInput(attacker.id, 1, input({ moveX: -1 }))).toBe(false);

    expect(attacker.input.moveX).toBe(1);
    expect(attacker.lastProcessedSeq).toBe(2);
  });
});

describe("World combat", () => {
  test("does not attack without attack input", () => {
    const { world, attacker, target } = makeFixture();
    placeDuel(attacker, target);
    world.setInput(attacker.id, 1, input({ weaponIndex: 3 }));

    stepFor(world, 1);

    expect(world.bullets.size).toBe(0);
    expect(target.health).toBe(ARENA.maxHealth);
    expect(attacker.ammo[3]).toBe(30);
  });

  test("a projectile hit reduces health by the weapon damage", () => {
    const { world, attacker, target } = makeFixture();
    placeDuel(attacker, target);
    firePistol(world, attacker);

    stepFor(world, 0.3);

    expect(target.health).toBe(ARENA.maxHealth - 15);
    expect(world.bullets.size).toBe(0);
  });

  test("blocking halves projectile damage", () => {
    const { world, attacker, target } = makeFixture();
    placeDuel(attacker, target);
    world.setInput(target.id, 1, input({ block: true }));
    firePistol(world, attacker);

    stepFor(world, 0.3);

    expect(target.health).toBe(ARENA.maxHealth - 8);
  });

  test("a kill credits the attacker, records a death, and respawns after the delay", () => {
    const { world, attacker, target } = makeFixture();
    placeDuel(attacker, target);
    target.health = 10;
    firePistol(world, attacker);

    stepFor(world, 0.3);
    const deathEvents = world.drainEvents();

    expect(target.isDead).toBe(true);
    expect(attacker.kills).toBe(1);
    expect(target.deaths).toBe(1);
    expect(world.killFeed).toHaveLength(1);
    expect(
      deathEvents.some(
        (event) => event.type === "death" && event.playerId === target.id,
      ),
    ).toBe(true);

    world.setInput(attacker.id, 2, input({ weaponIndex: 2 }));
    stepFor(world, ARENA.respawnMs / 1000 + 0.2);
    const respawnEvents = world.drainEvents();

    expect(target.isDead).toBe(false);
    expect(target.health).toBe(ARENA.maxHealth);
    expect(
      respawnEvents.some(
        (event) => event.type === "respawn" && event.playerId === target.id,
      ),
    ).toBe(true);
  });

  test("reaching the score limit finishes the match immediately", () => {
    const { world, attacker, target } = makeFixture();
    placeDuel(attacker, target);
    attacker.kills = ARENA.scoreLimit - 1;
    target.health = 1;
    firePistol(world, attacker);

    stepFor(world, 0.3);

    expect(world.status).toBe("finished");
    expect(world.winnerId).toBe(attacker.id);
  });

  test("the match finishes when its duration elapses", () => {
    const { world } = makeFixture();
    world.serverTime = ARENA.matchDurationMs - 1;

    world.step(0.05);

    expect(world.status).toBe("finished");
  });
});

describe("World health packs", () => {
  test("heals a wounded player and ignores full-health players", () => {
    const { world, attacker, target } = makeFixture();
    world.packs.clear();
    const template: SimPack = {
      id: "pack",
      x: 0,
      y: 0,
      healAmount: ARENA.healthPackHeal,
      spawnAt: 0,
      expiresAt: ARENA.matchDurationMs,
    };
    world.packs.set(
      "wounded",
      packAt({ ...template, id: "wounded" }, attacker.x, attacker.y),
    );
    world.packs.set(
      "full",
      packAt({ ...template, id: "full" }, target.x, target.y),
    );
    attacker.health = 100;

    world.step(STEP);

    expect(attacker.health).toBe(100 + ARENA.healthPackHeal);
    expect(world.packs.has("wounded")).toBe(false);
    expect(world.packs.has("full")).toBe(true);
  });
});

describe("World match lifecycle", () => {
  test("startMatch resets scores, health, and ammo", () => {
    const { world, attacker, target } = makeFixture();
    attacker.kills = 5;
    target.deaths = 3;
    attacker.health = 1;
    attacker.ammo[3] = 0;

    world.startMatch();

    expect(attacker.kills).toBe(0);
    expect(target.deaths).toBe(0);
    expect(attacker.health).toBe(ARENA.maxHealth);
    expect(attacker.ammo[3]).toBe(30);
  });

  test("the machine gun consumes one round per shot", () => {
    const { world, attacker, target } = makeFixture();
    placeDuel(attacker, target);
    world.setInput(
      attacker.id,
      1,
      input({ weaponIndex: 3, aim: 0, attack: true }),
    );

    stepFor(world, 0.2);

    expect(attacker.ammo[3]).toBe(29);
  });
});
