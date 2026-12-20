import { expect, test } from "bun:test";

import { decodeSnapshot } from "./snapshotCodec";

const FIXTURE_HEX =
  "040102030000000700000000000000000000000000c8c3000052c40100e640460000803e020070312a00000000000000004a934000509a4460932e480f0000000100000048410000f0c0010002007631020080a2c4000000000000803e0000f742000000bfcdcc4c3f000052430000b443000001000600747265652d30010000a0410000f04100008c4200008c4201000700686f7573652d300100060077696c642d300000c03f000010c00000003f0000204200007042010100020070310a00e7908320506c61796572ff8844002e02010302000028410000a2c10000a03f00802f43000048430000e0400080bb44000000000200000003000000020000002a00000039300000000000000201010000403f0100020062370200703102000000000078410000a2c1000061440000f1c20100020070330000b0400000d0400000484200606a46010a00e7908320506c617965720400414920310600506973746f6c00c099440102007031010a00e7908320506c61796572";

function fixtureBytes(): Uint8Array {
  const bytes = new Uint8Array(FIXTURE_HEX.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(FIXTURE_HEX.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

test("decodes the encoder fixture shared with the Rust server", () => {
  expect(decodeSnapshot(fixtureBytes())).toEqual({
    mode: "team",
    status: "playing",
    teamScores: [3, 7],
    shop: { x: 0, y: 0 },
    bomb: {
      site: { x: -400, y: -840 },
      planted: true,
      explodesAt: 12345.5,
      progress: 0.25,
      actorId: "p1",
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
        x: 1.5,
        y: -2.25,
        aim: 0.5,
        kind: "star_spawn",
        ranged: true,
        health: 40,
        maxHealth: 60,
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
        isDead: false,
        driving: true,
        state: "attack",
        team: 1,
        skin: 3,
        level: 2,
        x: 10.5,
        y: -20.25,
        aim: 1.25,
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
  expect(bytes[0]).toBe(4);
  expect(() => decodeSnapshot(bytes.subarray(0, bytes.length - 1))).toThrow();
  expect(() =>
    decodeSnapshot(new Uint8Array([5, ...bytes.subarray(1)])),
  ).toThrow("unsupported snapshot version 5");
  expect(() => decodeSnapshot(new Uint8Array([...bytes, 0]))).toThrow(
    "trailing bytes",
  );
});
