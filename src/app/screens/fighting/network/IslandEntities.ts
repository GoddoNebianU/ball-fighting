import { Container, Graphics, Text } from "pixi.js";
import type {
  GameMap,
  GameSnapshot,
  HouseDef,
  MonsterKind,
  TreeKind,
  VehicleKind,
} from "@shared/sim/types";

const ink = 0x243039;
const line = { color: ink, width: 3, join: "round" as const };
const gold = 0xffc849;

const seam = { color: ink, width: 1.6, join: "round" as const };
const ice = 0xc9faff;
const enamel = 0xf05838;

function drawStall(g: Graphics, x: number, y: number): void {
  g.circle(x, y, 100)
    .fill({ color: gold, alpha: 0.12 })
    .stroke({ color: 0xffe382, width: 3 });
  g.ellipse(x + 6, y + 33, 61, 17).fill({ color: ink, alpha: 0.23 });
  g.roundRect(x - 46, y - 34, 92, 68, 6)
    .fill(0x855134)
    .stroke(line);
  g.rect(x - 36, y - 21, 72, 40).fill(0x392e35);
  for (let i = -1; i <= 1; i++) {
    const px = x + i * 23;
    g.roundRect(px - 5, y - 10, 10, 10, 2)
      .fill(0xdff7fd)
      .stroke(seam);
    g.roundRect(px - 9, y - 4, 18, 20, 5)
      .fill([0x63eac7, gold, 0xff6044][i + 1])
      .stroke(seam);
    g.rect(px - 5, y - 1, 3, 8).fill(0xffffff);
  }
  g.roundRect(x - 52, y + 11, 104, 24, 5)
    .fill(0xd58e44)
    .stroke(line);
  g.roundRect(x - 56, y + 8, 112, 9, 3)
    .fill(0xffcd75)
    .stroke(line);
  for (let i = 0; i < 7; i++) {
    const a = x - 56 + i * 16,
      b = x - 42 + i * 12,
      c = i % 2 ? 0xfff2cd : 0xef473c;
    g.poly([b, y - 56, b + 12, y - 56, a + 16, y - 24, a, y - 24])
      .fill(c)
      .stroke(seam);
    g.roundRect(a, y - 28, 16, 14, 6)
      .fill(c)
      .stroke(seam);
  }
  g.roundRect(x - 45, y - 61, 90, 9, 4)
    .fill(0x71462f)
    .stroke(line);
  g.circle(x, y - 57, 19)
    .fill(gold)
    .stroke(line);
  g.circle(x, y - 57, 14).stroke({ width: 2, color: 0xfff7bc });
  g.poly([x, y - 68, x + 7, y - 57, x, y - 46, x - 7, y - 57]).fill(0xa96414);
}

function drawBuggy(g: Graphics): void {
  g.ellipse(1, 6, 51, 31).fill({ color: ink, alpha: 0.24 });
  for (const side of [-1, 1]) {
    for (const x of [-41, 17]) {
      const y = side * 27;
      g.roundRect(x, y - 8, 26, 16, 5).fill(ink);
      for (let i = 4; i < 25; i += 5)
        g.poly([x + i - 2, y - 6, x + i, y, x + i - 2, y + 6], false).stroke({
          width: 2,
          color: 0x526272,
        });
    }
  }
  g.poly([
    -44, -16, -34, -25, 13, -25, 43, -19, 49, -10, 49, 10, 43, 19, 13, 25, -34,
    25, -44, 16,
  ])
    .fill(0xbb5223)
    .stroke(line);
  g.poly([-40, -15, -33, -23, 12, -23, 44, -16, 46, 11, 14, 18, -38, 18]).fill(
    gold,
  );
  g.poly([-26, -19, 14, -19, 28, -14, 28, 14, 14, 19, -26, 19]).fill(ink);
  for (const s of [-1, 1]) {
    g.roundRect(-21, s * 9 - 7, 23, 14, 4)
      .fill(0x596074)
      .stroke(seam);
    g.rect(-17, s * 9 - 1, 17, 2).fill(enamel);
    g.poly([6, s * 17, 18, s * 16, 24, s * 12, 24, 0]).fill(0x529db0);
    g.poly([8, s * 16, 14, s * 16, 23, s * 6, 23, s * 2]).fill(ice);
    g.roundRect(41, s * 12 - 4, 7, 8, 3)
      .fill(0xfffbd9)
      .stroke(seam);
    g.rect(-42, s * 12 - 3, 5, 6)
      .fill(enamel)
      .stroke(seam);
    g.rect(29, s * 4 - 2, 17, 4).fill(0xfff3cb);
  }
  g.circle(-35, 0, 14).fill(ink);
  g.circle(-35, 0, 9).fill(0x596779);
  g.circle(-35, 0, 5).fill(ink);
  g.rect(-35, -13, 3, 26).fill(0xb39977);
}

export function drawTankChassis(g: Graphics): void {
  g.roundRect(-47, -31, 98, 72, 11).fill({ color: ink, alpha: 0.24 });
  for (const y of [-28, 28]) {
    g.roundRect(-47, y - 9, 94, 18, 6).fill(ink);
    for (let x = -41; x < 44; x += 8) {
      g.roundRect(x, y - 7, 6, 14, 2).fill(0x526269);
      g.rect(x, y - 6, 2, 12).fill(0x879591);
    }
    for (const x of [-39, -12, 15]) {
      g.roundRect(x, y - 5, 25, 10, 2)
        .fill(0x788b54)
        .stroke(seam);
      g.rect(x + 2, y - 4, 21, 2).fill(0xb8c77f);
    }
  }
  g.poly([-43, -22, 35, -22, 46, -12, 46, 12, 35, 22, -43, 22])
    .fill(0x536344)
    .stroke(line);
  g.poly([-41, -20, 34, -20, 43, -11, 43, 10, -41, 15]).fill(0x90a464);
  for (let y = -15; y < 17; y += 5) g.rect(-39, y, 11, 3).fill(ink);
  for (const y of [-15, 15]) g.circle(36, y, 4).fill(gold).stroke(seam);
}

export function drawTankTurret(g: Graphics): void {
  g.roundRect(8, -5, 59, 10, 3).fill(0x465853).stroke(line);
  g.rect(21, -3, 42, 3).fill(0x91a89a);
  g.roundRect(57, -7, 13, 14, 2).fill(ink);
  g.rect(59, -6, 4, 12).fill(enamel);
  g.poly([-23, -13, -13, -19, 9, -19, 22, -9, 22, 9, 9, 19, -13, 19, -23, 13])
    .fill(0x536344)
    .stroke(line);
  g.poly([-21, -12, -13, -17, 8, -17, 19, -8, 19, 5, 8, 12, -21, 10]).fill(
    0xb0bf77,
  );
  g.circle(-6, 0, 11).fill(0x71834e).stroke(seam);
  g.circle(-6, 0, 8).fill(0x94a866);
  g.rect(-11, -3, 10, 6).fill(ink);
  g.rect(10, -6, 5, 12).fill(ice).stroke(seam);
}

function drawTank(g: Graphics): void {
  drawTankChassis(g);
  drawTankTurret(g);
}

function drawHorse(g: Graphics): void {
  g.ellipse(0, 6, 41, 19).fill({ color: ink, alpha: 0.22 });
  g.moveTo(-22, 0)
    .bezierCurveTo(-43, -18, -41, 4, -54, 2)
    .quadraticCurveTo(-46, 15, -22, 4)
    .fill(0x573341)
    .stroke(seam);
  for (const s of [-1, 1]) {
    g.roundRect(-34, s * 13 - 4, 21, 8, 4)
      .fill(0x813f33)
      .stroke(seam);
    g.roundRect(10, s * 13 - 4, 20, 8, 4)
      .fill(0x813f33)
      .stroke(seam);
  }
  g.ellipse(-4, 0, 29, 17).fill(0x98422c).stroke(line);
  g.ellipse(-6, -3, 25, 12).fill(0xd47942);
  g.roundRect(-17, -18, 23, 36, 5).fill(0x177f82).stroke(seam);
  g.roundRect(-14, -14, 17, 28, 4)
    .fill(0x653838)
    .stroke({ color: gold, width: 2 });
  g.moveTo(5, 0)
    .bezierCurveTo(20, -25, 29, -8, 42, -6)
    .lineTo(42, 6)
    .bezierCurveTo(26, 10, 16, 18, 5, 0)
    .fill(0xcf7144)
    .stroke(line);
  g.poly([
    25, -7, 16, -17, 19, -7, 3, -10, 8, -5, -3, 0, 13, 2, 7, 7, 18, 7, 15, 15,
    26, 6,
  ])
    .fill(0x543039)
    .stroke(seam);
  g.ellipse(40, 0, 7, 8).fill(0x633938).stroke(seam);
  g.rect(33, -8, 3, 16).fill(gold);
  g.poly([24, -4, 34, 0, 24, 3]).fill(0xffe9c9);
  for (const s of [-1, 1]) {
    g.circle(28, s * 6, 2.3).fill(ink);
    g.circle(43, s * 3, 1.6).fill(ink);
    g.moveTo(34, s * 7)
      .quadraticCurveTo(22, s * 20, 1, s * 14)
      .stroke(seam);
  }
}

function drawHelicopter(g: Graphics): void {
  g.ellipse(-6, 10, 66, 22).fill({ color: ink, alpha: 0.16 });

  // Landing skids peeking out on both sides.
  for (const y of [-30, 30]) {
    g.roundRect(-30, y - 3, 58, 6, 3)
      .fill(0x303c43)
      .stroke(line);
    for (const x of [-14, 12]) {
      g.rect(x - 3, y < 0 ? y + 3 : y - 13, 6, 10)
        .fill(0x46545c)
        .stroke({
          color: ink,
          width: 2,
        });
    }
  }

  // Tail boom tapering back from the cabin.
  g.poly([-26, -12, -60, -6, -60, 6, -26, 12]).fill(0x47575f).stroke(line);
  g.rect(-52, -2, 22, 4).fill(gold);

  // Swept tail fin with small tail rotor at the boom tip.
  g.poly([-56, -5, -68, -12, -76, -8, -74, 0, -76, 8, -68, 12, -56, 5])
    .fill(0xb64a3c)
    .stroke(line);
  const tailRotor = {
    color: 0xdbe8ea,
    width: 3,
    alpha: 0.85,
    cap: "round" as const,
  };
  g.moveTo(-75, 0).lineTo(-57, 0).stroke(tailRotor);
  g.moveTo(-66, -9).lineTo(-66, 9).stroke(tailRotor);
  g.circle(-66, 0, 3.5).fill(0x26353d).stroke({ color: ink, width: 2 });

  // Fuselage and nose.
  g.roundRect(-28, -23, 76, 46, 21).fill(0xb33236).stroke(line);
  g.roundRect(-26, -21, 72, 36, 17).fill(enamel);
  g.rect(-15, -22, 9, 44).fill(0xffedc4);
  g.roundRect(19, -19, 28, 38, 14).fill(ink);
  g.poly([-28, -10, -28, 10, -34, 5, -34, -5]).fill(0x3c4f58).stroke(line);

  // Cockpit glazing at the nose with a center frame and side windows.
  g.roundRect(20, -16, 23, 32, 12).fill(0x51aabc).stroke(line);
  g.moveTo(23, 0).lineTo(43, 0).stroke({ color: 0x2f424b, width: 2 });
  g.moveTo(28, -10).lineTo(36, -10).stroke({
    color: 0xf2fbff,
    width: 2,
    alpha: 0.7,
    cap: "round",
  });
  for (const y of [-21, 16]) {
    g.roundRect(2, y, 15, 5, 2).fill(0x51aabc).stroke({ color: ink, width: 2 });
  }

  // Engine cowling on the roof and exhaust stubs.
  g.rect(-29, -17, 8, 6).fill(0x2b373d).stroke({ color: ink, width: 2 });
  g.rect(-29, 11, 8, 6).fill(0x2b373d).stroke({ color: ink, width: 2 });
  g.roundRect(-24, -14, 36, 28, 10).fill(0x3c4f58).stroke(line);
  g.roundRect(-20, -4, 26, 8, 3).fill(gold).stroke({ color: ink, width: 2 });

  // Main rotor mast and long four-blade rotor.
  g.circle(-4, 0, 13).fill(0x33424a).stroke(line);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.48,
      x = Math.cos(a),
      y = Math.sin(a);
    g.poly([
      -4 - y * 3,
      x * 3,
      -4 + x * 53 - y * 5,
      y * 53 + x * 5,
      -4 + x * 57 + y * 3,
      y * 57 - x * 3,
      -4 + y * 3,
      -x * 3,
    ])
      .fill(0x354453)
      .stroke(seam);
    g.moveTo(-4 + x * 48 - y * 4, y * 48 + x * 4)
      .lineTo(-4 + x * 48 + y * 3, y * 48 - x * 3)
      .stroke({ width: 5, color: gold });
  }
  g.circle(-4, 0, 8).fill(0x26353d).stroke(line);
  g.circle(-4, 0, 3.5).fill(0xa9c4cc);
}

/** Each vehicle has its own silhouette and role; none is a reskin. */
export function drawVehicle(g: Graphics, kind: VehicleKind = "buggy"): void {
  switch (kind) {
    case "tank":
      drawTank(g);
      break;
    case "horse":
      drawHorse(g);
      break;
    case "heli":
      drawHelicopter(g);
      break;
    default:
      drawBuggy(g);
      break;
  }
}

function drawMonster(g: Graphics, kind: MonsterKind): void {
  const eye = (x: number, y: number, r: number, color = gold) => {
    g.circle(x, y, r + 2).fill(ink);
    g.circle(x, y, r).fill(color);
    g.ellipse(x + r * 0.18, y, r * 0.54, r * 0.73).fill(0x311935);
    g.circle(x + r * 0.35, y - r * 0.35, r * 0.24).fill(0xffffff);
  };
  const shell = (
    x: number,
    y: number,
    w: number,
    h: number,
    shadow: number,
    light: number,
  ) => {
    g.ellipse(x, y, w, h).fill(shadow).stroke(seam);
    g.ellipse(x - w * 0.08, y - h * 0.18, w * 0.86, h * 0.74).fill(light);
    g.ellipse(x - w * 0.35, y - h * 0.6, w * 0.28, h * 0.1).fill({
      color: 0xffffff,
      alpha: 0.32,
    });
  };
  g.ellipse(
    2,
    6,
    kind === "shoggoth" ? 38 : 25,
    kind === "shoggoth" ? 35 : 22,
  ).fill({ color: ink, alpha: 0.22 });
  switch (kind) {
    case "star_spawn":
    case "shoggoth": {
      const dark = kind === "shoggoth";
      const r = dark ? 30 : 18;
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5;
        const x = Math.cos(a),
          y = Math.sin(a);
        if (dark) {
          shell(x * r, y * r, 8 + (i % 4), 9, 0x281d43, 0x564585);
          if (i % 2 === 0) eye(x * r, y * r, 4, 0x78ffcf);
        } else {
          g.moveTo(x * 12 - y * 7, y * 12 + x * 7)
            .bezierCurveTo(
              x * 28 - y * 8,
              y * 28 + x * 8,
              x * 25 + y * 13,
              y * 25 - x * 13,
              x * 37,
              y * 37,
            )
            .quadraticCurveTo(
              x * 31 - y * 14,
              y * 31 + x * 14,
              x * 9 - y * 13,
              y * 9 + x * 13,
            )
            .fill(0xd74868)
            .stroke(seam);
          g.circle(x * 22 - y * 7, y * 22 + x * 7, 2).fill(0xffba82);
        }
      }
      shell(0, 0, r, r, dark ? 0x291c42 : 0x981e51, dark ? 0x433568 : 0xf47771);
      if (dark) {
        eye(-10, -10, 10, 0x78ffcf);
        eye(-12, 12, 6, 0x78ffcf);
        eye(5, 5, 5, 0x78ffcf);
        g.ellipse(19, 0, 8, 19).fill(ink);
        for (let y = -12; y <= 12; y += 6)
          g.poly([14, y - 3, 22, y, 14, y + 3]).fill(ice);
      } else eye(3, 0, 11);
      break;
    }
    case "deep_one": {
      for (const s of [-1, 1]) {
        g.poly([-7, 0, -30, 16 * s, -25, 0, -34, -5 * s])
          .fill(0x15878b)
          .stroke(seam);
        g.poly([15, s * 10, -8, s * 31, -4, s * 23, -20, s * 23, -12, s * 7])
          .fill(0x57ded2)
          .stroke(seam);
        g.moveTo(4, s * 13)
          .lineTo(-7, s * 23)
          .stroke(seam);
      }
      shell(3, 0, 24, 17, 0x15677e, 0x2fb8ae);
      for (const s of [-1, 1]) {
        eye(13, s * 11, 5);
        for (const x of [-14, -7, 0])
          g.poly([x, s * 3, x + 4, s * 9, x + 4, s * 3]).fill(ice);
      }
      g.poly([17, 0, 23, -7, 24, 0, 23, 7]).fill(ink);
      break;
    }
    case "nightgaunt": {
      for (const s of [-1, 1]) {
        g.moveTo(8, 0)
          .quadraticCurveTo(20, 27 * s, -18, 39 * s)
          .quadraticCurveTo(-9, 27 * s, -30, 23 * s)
          .quadraticCurveTo(-15, 19 * s, -23, 7 * s)
          .lineTo(0, 0)
          .fill(0x483265)
          .stroke(line);
        g.moveTo(-17, 29 * s)
          .quadraticCurveTo(14, 13 * s, -18, 19 * s)
          .lineTo(6, s * 7)
          .fill(0xb957a8)
          .stroke(seam);
        g.poly([14, 0, 25, 17 * s, 9, 10 * s, -4, 0])
          .fill(0x392947)
          .stroke(seam);
      }
      shell(0, 0, 22, 10, 0x211837, 0x504167);
      g.poly([8, -9, 15, 0, 8, 9, 20, 5, 24, 0, 20, -5])
        .fill(0xffa3bb)
        .stroke(seam);
      break;
    }
    case "elder_thing": {
      for (const s of [-1, 1]) {
        for (const x of [-21, -11, -1]) {
          g.moveTo(x + 12, 9 * s)
            .quadraticCurveTo(x + 6, 32 * s, x - 13, 33 * s)
            .lineTo(x - 4, 11 * s)
            .fill(0x80b070)
            .stroke(seam);
          g.moveTo(x + 6, 13 * s)
            .lineTo(x - 8, 29 * s)
            .stroke({ width: 2, color: 0xe7ebac });
        }
      }
      for (const x of [-21, -10, 1]) shell(x, 0, 11, 19, 0x315859, 0x489380);
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5,
          x = Math.cos(a),
          y = Math.sin(a);
        g.moveTo(17 - y * 10, x * 10)
          .quadraticCurveTo(
            17 + x * 20 - y * 12,
            y * 20 + x * 12,
            17 + x * 26,
            y * 26,
          )
          .quadraticCurveTo(
            17 + x * 20 + y * 12,
            y * 20 - x * 12,
            17 + y * 10,
            -x * 10,
          )
          .fill(0xffb64b)
          .stroke(seam);
        g.circle(17 + x * 17, y * 17, 3).fill(enamel);
      }
      eye(17, 0, 10, 0xff7954);
    }
  }
}

function drawTree(g: Graphics, kind: TreeKind): void {
  g.ellipse(6, 16, 30, 14).fill({ color: 0x163c42, alpha: 0.24 });
  if (kind === "eye_tree") {
    g.poly([
      -10, 18, -6, -12, -18, -26, -4, -18, 2, -34, 4, -14, 16, -22, 8, 0, 10,
      18,
    ])
      .fill(0x4c3b3a)
      .stroke(line);
    g.poly([-4, 16, 0, -8, 10, 16])
      .fill(0x6a5350)
      .stroke({ color: 0x2e2222, width: 2 });
    g.circle(-2, -8, 8).fill(0xd7c97a).stroke({ color: ink, width: 2 });
    g.ellipse(-1, -8, 3, 5).fill(ink);
    g.circle(-1, -10, 1.2).fill(0xffffff);
    for (const [x, y] of [
      [-14, -15],
      [9, -4],
      [4, -18],
    ] as const) {
      g.circle(x, y, 3.6).fill(0xe7e0a0).stroke({ color: ink, width: 1.5 });
      g.circle(x, y, 1.4).fill(ink);
    }
    g.moveTo(-16, -2)
      .quadraticCurveTo(-26, -10, -22, -19)
      .stroke({ color: 0x4c3b3a, width: 5, cap: "round" });
    g.moveTo(8, -10)
      .quadraticCurveTo(18, -17, 22, -9)
      .stroke({ color: 0x4c3b3a, width: 4, cap: "round" });
  } else {
    for (let i = 0; i < 6; i += 1) {
      const a = -1.2 + i * 0.48;
      g.moveTo(-2, 4)
        .quadraticCurveTo(
          Math.cos(a) * 22,
          -18 + Math.sin(a) * 18,
          Math.cos(a) * 34,
          Math.sin(a) * 26,
        )
        .stroke({ color: 0x2b4a45, width: 7, cap: "round" });
      g.circle(Math.cos(a) * 34, Math.sin(a) * 26, 3).fill(0x7fb8a7);
    }
    g.ellipse(0, 0, 14, 18).fill(0x2b4a45).stroke(line);
    g.ellipse(0, 2, 7, 10).fill(0x15231f).stroke({ color: 0x9ed1c1, width: 2 });
    for (const side of [-1, 1]) {
      g.circle(4, side * 10, 4)
        .fill(0xb7e8a8)
        .stroke({ color: ink, width: 1.6 });
      g.circle(4, side * 10, 1.6).fill(ink);
    }
  }
}

/** Objective circles and stationary pickups sit below players. */
export class IslandEntities extends Container {
  private readonly coins = new Graphics();
  private readonly chests = new Graphics();
  private readonly shop = new Graphics();
  private shopKey = "";
  private readonly warnings = new Graphics();
  private readonly site = new Container();
  private readonly charge = new Graphics();
  private readonly progress = new Graphics();
  private houses: HouseDef[] = [];
  private chestKey: string | null = null;
  private readonly vehicles = new Map<
    string,
    { body: Graphics; fuel: Graphics; kind: VehicleKind }
  >();
  private readonly trees = new Map<
    string,
    { body: Graphics; hp: Graphics; kind: TreeKind }
  >();
  private readonly monsters = new Map<
    string,
    { body: Graphics; hp: Graphics; kind: MonsterKind }
  >();
  private previous?: GameSnapshot;

  constructor() {
    super();
    this.eventMode = "none";
    const ring = new Graphics()
      .circle(0, 0, 100)
      .fill({ color: 0xf05339, alpha: 0.15 })
      .stroke({ color: 0xcc4935, width: 3 });
    const a = new Text({
      text: "A",
      style: {
        fontFamily: "sans-serif",
        fontSize: 64,
        fontWeight: "bold",
        fill: 0xac3e2a,
      },
    });
    a.anchor.set(0.5);
    this.charge.roundRect(-20, -16, 40, 32, 5).fill(ink);
    this.charge.rect(-13, -10, 26, 9).fill(0xff5948);
    this.charge.rect(-13, 3, 16, 5).fill(gold);
    this.site.addChild(ring, a, this.charge, this.progress);
    this.addChild(this.chests, this.shop, this.site, this.coins, this.warnings);
    this.clear();
  }

  setMap(map: GameMap): void {
    this.houses = map.houses ?? [];
    this.chestKey = null;
    this.previous = undefined;
  }

  sync(snapshot: GameSnapshot): void {
    this.visible = true;
    if (this.previous === snapshot) return;
    this.previous = snapshot;
    const key = snapshot.shops.map((p) => p.x + "," + p.y).join("/");
    if (this.shopKey !== key) {
      this.shopKey = key;
      this.shop.clear();
      for (const { x, y } of snapshot.shops) drawStall(this.shop, x, y);
    }
    this.drawWarnings(snapshot, snapshot.serverTime);
    const b = snapshot.bomb;
    this.site.visible = snapshot.mode === "bomb";
    this.site.position.copyFrom(b.site);
    this.charge.visible = b.planted;
    this.progress.clear();
    if (b.progress > 0) {
      this.progress
        .arc(0, 0, 94, -Math.PI / 2, Math.PI * (2 * b.progress - 0.5))
        .stroke({ width: 8, color: 0xffffff });
    }
    this.coins.clear();
    for (const { x, y } of snapshot.coins) {
      this.coins
        .circle(x, y + 2, 13)
        .fill(0xb9752e)
        .stroke({ color: ink, width: 2 });
      this.coins.circle(x, y - 1, 12).fill(gold);
      this.coins.circle(x, y - 1, 9).stroke({ color: 0xffef88, width: 2 });
      this.coins.roundRect(x - 2, y - 7, 4, 12, 2).fill(0x995023);
    }
    const chestKey = snapshot.searchedHouses.join("|");
    if (chestKey !== this.chestKey) {
      this.chestKey = chestKey;
      const searched = new Set(snapshot.searchedHouses);
      const g = this.chests.clear();
      for (const house of this.houses) {
        const done = searched.has(house.id);
        const x = house.x;
        const y = house.y;
        if (!done) {
          g.circle(x, y, 46)
            .fill({ color: gold, alpha: 0.12 })
            .stroke({ color: 0xa86924, width: 2, alpha: 0.65 });
          g.circle(x, y, 48).stroke({
            color: 0x7a3f8f,
            width: 2,
            alpha: 0.55,
          });
        }
        g.roundRect(x - 22, y - 10, 44, 25, 4)
          .fill(done ? 0x453b31 : 0x745130)
          .stroke({ color: ink, width: 3 });
        g.roundRect(x - 24, y - 16, 48, 12, 4)
          .fill(done ? 0x3b3028 : 0x9d6b3a)
          .stroke({ color: ink, width: 3 });
        g.rect(x - 24, y - 6, 48, 4).fill(done ? 0x231d18 : 0x4a3320);
        if (!done) {
          g.circle(x, y + 2, 5)
            .fill(gold)
            .stroke({ color: ink, width: 1.8 });
          g.circle(x, y + 2, 2).fill(0x7a5326);
          g.circle(x - 14, y - 20, 3)
            .circle(x + 13, y - 22, 2.4)
            .fill(0xd9c2ff);
        } else {
          g.moveTo(x - 12, y + 5)
            .lineTo(x + 12, y - 3)
            .moveTo(x + 12, y + 5)
            .lineTo(x - 12, y - 3)
            .stroke({ color: 0x1d1814, width: 2.5 });
        }
      }
    }
    for (const view of this.trees.values()) {
      view.body.visible = false;
      view.hp.visible = false;
    }
    for (const tree of snapshot.trees) {
      if (tree.health <= 0) continue;
      let view = this.trees.get(tree.id);
      if (!view) {
        view = {
          body: this.addChild(new Graphics()),
          hp: this.addChild(new Graphics()),
          kind: tree.kind,
        };
        drawTree(view.body, tree.kind);
        this.trees.set(tree.id, view);
      } else if (view.kind !== tree.kind) {
        view.kind = tree.kind;
        view.body.clear();
        drawTree(view.body, tree.kind);
      }
      view.body.position.set(tree.x, tree.y);
      view.body.visible = true;
      if (tree.health < tree.maxHealth) {
        view.hp.visible = true;
        view.hp.position.set(tree.x, tree.y - 32);
        view.hp.clear();
        view.hp
          .roundRect(-18, -4, 36, 6, 2)
          .fill(ink)
          .rect(-17, -3, (34 * tree.health) / tree.maxHealth, 4)
          .fill(0xd8a53a);
      } else {
        view.hp.visible = false;
      }
    }
    for (const view of this.vehicles.values()) {
      view.body.visible = false;
      view.fuel.visible = false;
    }
    for (const vehicle of snapshot.vehicles) {
      if (vehicle.driverId !== null) continue;
      let view = this.vehicles.get(vehicle.id);
      if (!view) {
        view = {
          body: this.addChild(new Graphics()),
          fuel: this.addChild(new Graphics()),
          kind: vehicle.kind,
        };
        drawVehicle(view.body, vehicle.kind);
        this.vehicles.set(vehicle.id, view);
      } else if (view.kind !== vehicle.kind) {
        view.kind = vehicle.kind;
        view.body.clear();
        drawVehicle(view.body, vehicle.kind);
      }
      view.body.position.set(vehicle.x, vehicle.y);
      view.body.rotation = vehicle.aim;
      view.body.visible = true;
      const refueling =
        view.kind === "heli" && vehicle.fuel < 0.999 ? vehicle.fuel : null;
      if (refueling !== null) {
        view.fuel.visible = true;
        view.fuel.position.set(vehicle.x, vehicle.y - 32);
        view.fuel.clear();
        view.fuel
          .roundRect(-20, -3, 40, 6, 2)
          .fill({ color: ink, alpha: 0.75 });
        view.fuel
          .rect(-18, -1.5, 36 * Math.max(0, Math.min(1, refueling)), 3)
          .fill({ color: 0xf0b429 });
      } else {
        view.fuel.visible = false;
      }
    }
    for (const view of this.monsters.values())
      view.body.visible = view.hp.visible = false;
    for (const m of snapshot.monsters) {
      if (m.health <= 0) continue;
      let view = this.monsters.get(m.id);
      if (!view) {
        view = {
          body: this.addChild(new Graphics()),
          hp: this.addChild(new Graphics()),
          kind: m.kind,
        };
        drawMonster(view.body, m.kind);
        this.monsters.set(m.id, view);
      } else if (view.kind !== m.kind) {
        view.kind = m.kind;
        view.body.clear();
        drawMonster(view.body, m.kind);
      }
      const { body, hp } = view;
      body.visible = hp.visible = true;
      body.position.copyFrom(m);
      body.rotation = m.aim;
      body.scale.set(m.kind === "shoggoth" ? 86 / 38 : 1);
      const barY =
        m.kind === "shoggoth" ? -116 : m.kind === "elder_thing" ? -44 : -38;
      const barW = m.kind === "shoggoth" ? 134 : 36;
      hp.position.copyFrom(m);
      hp.clear()
        .roundRect(-barW / 2, barY, barW, 6, 2)
        .fill(ink)
        .rect(-barW / 2 + 1, barY + 1, (barW - 2) * (m.health / m.maxHealth), 4)
        .fill(m.kind === "shoggoth" ? 0xff50c0 : 0xff7257);
      if (m.kind === "shoggoth") {
        hp.poly([
          -17, -143, -8, -134, 0, -148, 8, -134, 17, -143, 13, -124, -13, -124,
        ])
          .fill(gold)
          .stroke(line);
      }
    }
  }

  drawWarnings(snapshot: GameSnapshot, time: number): void {
    const g = this.warnings.clear();
    for (const { origin, target, start, due, kind } of snapshot.strikes) {
      const f = Math.max(0, Math.min(1, (time - start) / (due - start)));
      const { x, y } = target;
      const color = [0xff7734, 0xff343e, 0x6555ff, 0xb226da][kind];
      g.circle(x, y, 155)
        .fill({ color, alpha: 0.12 + 0.15 * f })
        .stroke({ width: 3, color });
      g.circle(x, y, 155 * (1 - f) + 2).stroke({
        color: 0xffffff,
        width: 3,
        alpha: 0.9,
      });
      g.moveTo(x - 17, y)
        .lineTo(x + 17, y)
        .moveTo(x, y - 17)
        .lineTo(x, y + 17)
        .stroke({ color, width: 4 });
      if (kind === 0 || kind === 1) {
        const px = origin.x + (x - origin.x) * f,
          py = origin.y + (y - origin.y) * f;
        const h = 4 * 135 * f * (1 - f);
        g.ellipse(px, py, 10, 6).fill({ color: ink, alpha: 0.35 });
        g.circle(px, py - h, 10)
          .fill(color)
          .stroke(line);
        g.circle(px - 3, py - h - 3, 3).fill(0xffffff);
      }
    }
  }

  clear(): void {
    this.visible = false;
    this.previous = undefined;
  }
}
