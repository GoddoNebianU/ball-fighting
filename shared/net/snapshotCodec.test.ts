import { expect, test } from "bun:test";

import { decodeSnapshot, SNAPSHOT_CODEC_VERSION } from "./snapshotCodec";

import { fixtureBytes } from "./snapshotFixture";

test("decodes the encoder fixture shared with the Rust server", () => {
  expect(decodeSnapshot(fixtureBytes())).toEqual({
    mode: "team",
    status: "playing",
    teamScores: [3, 7],
    shops: [
      { x: 0, y: 0 },
      { x: 20, y: 40 },
    ],
    strikes: [
      {
        origin: { x: 0, y: 0 },
        target: { x: 50, y: -40 },
        start: 100,
        due: 680,
        kind: 2,
      },
    ],
    defense: {
      base: { x: -400, y: -840 },
      health: 100,
      wave: 2,
      waves: 5,
      pending: 3,
      nextWaveAt: 12345.5,
    },
    tick: 42,
    serverTime: 1234.5,
    elapsedMs: 1234.5,
    timeLeftMs: 178765.5,
    scoreLimit: 15,
    coins: [{ x: 12.5, y: -7.5 }],
    vehicles: [
      {
        id: "v1",
        kind: "tank",
        x: -1300,
        y: 0,
        aim: 0.25,
        speed: 123.5,
        turnRate: -0.5,
        fuel: Math.fround(0.8),
        health: 210,
        maxHealth: 360,
        driverId: null,
        passengerId: null,
        ramReadyAt: 450,
        service: 67,
        equipment: {
          id: "rigShield",
          ready: 2000,
          active: 1500,
          target: { x: 1, y: -2 },
          cargo: 120,
          speedLimit: 145,
          origin: { x: 0, y: 0 },
          direction: 0.5,
        },
      },
    ],
    trees: [
      {
        id: "tree-0",
        kind: "eye_tree",
        x: 20,
        y: 30,
        health: 70,
        maxHealth: 70,
      },
    ],
    searchedHouses: ["house-0"],
    monsters: [
      {
        id: "wild-0",
        z: 42,
        x: 1.5,
        y: -2.25,
        aim: 0.5,
        kind: "pallmoth",
        cast: {
          kind: "volley",
          origin: { x: 1.5, y: -2.25 },
          target: { x: 80, y: 120 },
          start: 1100,
          due: 1620,
        },
        ranged: true,
        health: 40,
        maxHealth: 84,
      },
      {
        id: "grove-p1",
        z: 0,
        ownerId: "p1",
        kind: "grove",
        ranged: false,
        health: 72,
        maxHealth: 72,
        x: 0,
        y: 0,
        aim: 0,
      },
    ],
    players: [
      {
        id: "p1",
        name: "球 Player",
        color: 0x4488ff,
        isAI: false,
        connected: true,
        isHost: true,
        reloading: true,
        reloadEndAt: 2400,
        isDead: false,
        driving: true,
        state: "attack",
        team: 1,
        skin: 3,
        swing: { weapon: 21, angle: 0.5, reach: 114, back: 0, width: 12 },
        seal: "target",
        level: 2,
        x: 10.5,
        y: -20.25,
        aim: 1.25,
        z: 240,
        health: 175.5,
        maxHealth: 200,
        ammo: 7,
        protectedUntil: 1500,
        respawnAt: 0,
        weaponIndex: 2,
        kills: 3,
        deaths: 2,
        gold: 42,
        lastProcessedSeq: 12345,
        vitalityLevel: 2,
        bounty: 8,
        shieldReadyAt: 1000,
        vehicleReadyAt: 25000,
        offense: { module: "siege", rank: 2, readyAt: 1000 },
        defense: { module: "guard", rank: 1, readyAt: 0 },
        shield: 50,
        frenzy: 8,
        barrage: 1,
        storm: 2,
        buff: "haste",
        buffUntil: 12500,
        vehicleKind: "buggy",
        vehicleSeat: "driver",
        vehicleFuel: 0.75,
      },
    ],
    bullets: [
      {
        id: "b7",
        ownerId: "p1",
        weaponIndex: 2,
        x: 15.5,
        y: -20.25,
        vx: 900,
        vy: -120.5,
        z: 120,
      },
    ],
    packs: [
      {
        id: "p3",
        x: 5.5,
        y: 6.5,
        healAmount: 50,
        expiresAt: 15000,
      },
    ],
    killFeed: [
      {
        killerName: "球 Player",
        victimName: "AI 1",
        weaponName: "Pistol",
        at: 1230,
      },
    ],
    winnerId: "p1",
    winnerName: "球 Player",
  });
});

test("rejects unknown versions, truncation, and trailing bytes", () => {
  const bytes = fixtureBytes();
  expect(bytes[0]).toBe(SNAPSHOT_CODEC_VERSION);
  const unknownVersion = SNAPSHOT_CODEC_VERSION + 1;
  expect(() => decodeSnapshot(bytes.subarray(0, bytes.length - 1))).toThrow();
  expect(() =>
    decodeSnapshot(new Uint8Array([unknownVersion, ...bytes.subarray(1)])),
  ).toThrow(`unsupported snapshot version ${unknownVersion}`);
  expect(() => decodeSnapshot(new Uint8Array([...bytes, 0]))).toThrow(
    "trailing bytes",
  );
});
