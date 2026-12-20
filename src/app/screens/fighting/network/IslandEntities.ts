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

function drawBuggy(g: Graphics): void {
  g.roundRect(-44, -26, 98, 64, 14).fill({ color: ink, alpha: 0.24 });
  for (const x of [-40, 16]) {
    for (const y of [-35, 20]) {
      g.roundRect(x, y, 26, 15, 4).fill(ink);
      for (const dx of [5, 12, 19]) {
        g.rect(x + dx, y + 2, 2, 11).fill(0x4d5964);
      }
    }
  }
  g.roundRect(-46, -25, 94, 48, 10).fill(0xe29b31).stroke(line);
  g.roundRect(-34, -20, 62, 38, 7).fill(0x3e4e57).stroke(line);
  g.roundRect(-30, -16, 24, 30, 5).fill(0x85665a).stroke(line);
  g.roundRect(0, -16, 24, 30, 5).fill(0x85665a).stroke(line);
  g.roundRect(18, -21, 9, 42, 4).fill(0x96ced8).stroke(line);
  g.roundRect(28, -18, 16, 36, 4).fill(gold);
  for (const y of [-14, 14]) {
    g.circle(46, y, 5).fill(0xfffbcf).stroke({ color: ink, width: 2 });
    g.rect(-45, y - 4, 6, 8).fill(0xf15344);
  }
  g.circle(-38, 0, 13).fill(ink);
  g.circle(-38, 0, 7).fill(0x65717b);
}

/** Tank hull and tracks; the turret is drawn separately when crewed. */
export function drawTankChassis(g: Graphics): void {
  g.roundRect(-48, -32, 98, 68, 10).fill({ color: ink, alpha: 0.24 });
  for (const y of [-36, 20]) {
    g.roundRect(-46, y, 92, 18, 6).fill(0x2d383f).stroke(line);
    for (let x = -38; x <= 38; x += 12) {
      g.rect(x, y + 3, 6, 12).fill(0x56646d);
    }
  }
  g.roundRect(-40, -20, 82, 38, 7).fill(0x69784f).stroke(line);
  g.roundRect(30, -13, 26, 24, 4).fill(0x586848).stroke(line);
}

/** Turret geometry relative to its pivot so it can rotate independently. */
export function drawTankTurret(g: Graphics): void {
  g.circle(0, 0, 18).fill(0x7e8e5d).stroke(line);
  g.circle(0, 0, 9).fill(0x546440).stroke(line);
  g.roundRect(12, -3, 54, 9, 3).fill(0x3e4a48).stroke(line);
  g.rect(62, -5, 7, 13).fill(0x27343a);
  g.circle(0, 0, 3).fill(0xdfe7cb);
}

function drawTank(g: Graphics): void {
  drawTankChassis(g);
  g.circle(-4, -1, 18).fill(0x7e8e5d).stroke(line);
  g.circle(-4, -1, 9).fill(0x546440).stroke(line);
  g.roundRect(8, -4, 54, 9, 3).fill(0x3e4a48).stroke(line);
  g.rect(58, -6, 7, 13).fill(0x27343a);
  g.circle(-4, -1, 3).fill(0xdfe7cb);
}

function drawHorse(g: Graphics): void {
  g.ellipse(0, 8, 42, 20).fill({ color: ink, alpha: 0.2 });
  for (const x of [-26, -10, 10, 24]) {
    g.roundRect(x, 12, 8, 20, 3).fill(0x5b3827).stroke(line);
  }
  g.ellipse(-2, 0, 32, 16).fill(0x8f5a3a).stroke(line);
  g.poly([18, -8, 34, -20, 42, -12, 30, 2]).fill(0x9e6744).stroke(line);
  g.ellipse(37, -14, 10, 7).fill(0xa66f49).stroke(line);
  g.poly([31, -20, 33, -30, 38, -20]).fill(0x5b3827).stroke(line);
  g.poly([38, -20, 42, -29, 44, -18]).fill(0x5b3827).stroke(line);
  g.circle(42, -13, 1.8).fill(ink);
  g.moveTo(-33, -1)
    .quadraticCurveTo(-48, -8, -46, 4)
    .stroke({ color: 0x3c261d, width: 5, cap: "round" });
  g.roundRect(-12, -9, 20, 16, 5).fill(0x374c5c).stroke(line);
  g.rect(-9, -7, 14, 5).fill(0xc58d4c);
  g.moveTo(-4, 14).lineTo(-4, 23).stroke({ color: 0xd0a46c, width: 2 });
  for (const y of [-4, 4]) {
    g.arc(0, y, 28, -0.35, 0.35).stroke({
      color: 0x2c211d,
      width: 1.6,
      alpha: 0.7,
    });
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
  g.roundRect(-28, -23, 76, 46, 21).fill(0x4f6570).stroke(line);
  g.poly([-28, -10, -28, 10, -34, 5, -34, -5]).fill(0x3c4f58).stroke(line);

  // Cockpit glazing at the nose with a center frame and side windows.
  g.roundRect(20, -16, 23, 32, 12).fill(0x9fd2df).stroke(line);
  g.moveTo(23, 0).lineTo(43, 0).stroke({ color: 0x2f424b, width: 2 });
  g.moveTo(28, -10).lineTo(36, -10).stroke({
    color: 0xf2fbff,
    width: 2,
    alpha: 0.7,
    cap: "round",
  });
  for (const y of [-21, 16]) {
    g.roundRect(2, y, 15, 5, 2).fill(0x9fd2df).stroke({ color: ink, width: 2 });
  }

  // Engine cowling on the roof and exhaust stubs.
  g.rect(-29, -17, 8, 6).fill(0x2b373d).stroke({ color: ink, width: 2 });
  g.rect(-29, 11, 8, 6).fill(0x2b373d).stroke({ color: ink, width: 2 });
  g.roundRect(-24, -14, 36, 28, 10).fill(0x3c4f58).stroke(line);
  g.roundRect(-20, -4, 26, 8, 3).fill(gold).stroke({ color: ink, width: 2 });

  // Main rotor mast and long four-blade rotor.
  g.circle(-4, 0, 13).fill(0x33424a).stroke(line);
  const rotor = { color: 0xdbe8ea, width: 2, alpha: 0.9 };
  g.roundRect(-68, -3, 128, 6, 3).fill(0xdbe8ea).stroke(rotor);
  g.roundRect(-4 - 3, -40, 6, 80, 3)
    .fill(0xdbe8ea)
    .stroke(rotor);
  for (const x of [-62, 54]) {
    g.rect(x, -3, 6, 6).fill(0x5e727c);
  }
  for (const y of [-36, 30]) {
    g.rect(-4 - 3, y, 6, 6).fill(0x5e727c);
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
  switch (kind) {
    case "star_spawn": {
      for (let i = 0; i < 9; i += 1) {
        const angle = (i * Math.PI * 2) / 9;
        const sway = Math.sin(i * 1.7) * 6;
        const tipX = Math.cos(angle) * 34 + Math.cos(angle + 1.57) * sway;
        const tipY = Math.sin(angle) * 34 + Math.sin(angle + 1.57) * sway;
        g.moveTo(Math.cos(angle) * 14, Math.sin(angle) * 14)
          .quadraticCurveTo(
            Math.cos(angle + 0.5) * 27,
            Math.sin(angle + 0.5) * 27,
            tipX,
            tipY,
          )
          .stroke({ color: 0x4c2d68, width: 6, cap: "round" });
        g.circle(tipX, tipY, 4).fill(0x8d5cb5).stroke({ color: ink, width: 2 });
      }
      g.circle(0, 0, 23).fill(0x6b438e).stroke(line);
      g.circle(-4, -4, 14).fill(0x9167b8).stroke({ color: 0x3a2250, width: 2 });
      for (const [ex, ey, er] of [
        [13, -9, 4],
        [16, 1, 5],
        [10, 11, 3.5],
      ] as const) {
        g.circle(ex, ey, er).fill(0xe5ffb5).stroke({ color: ink, width: 1.8 });
        g.circle(ex + 1.2, ey, er * 0.42).fill(ink);
      }
      g.ellipse(5, 12, 9, 5)
        .fill(0x2b163b)
        .stroke({ color: 0xd6b5f2, width: 2 });
      for (let i = -2; i <= 2; i += 1) {
        g.poly([i * 3, 9, i * 3 + 1.5, 14, i * 3 + 3, 9]).fill(0xfff5d8);
      }
      break;
    }
    case "deep_one": {
      g.poly([-26, -4, -40, -18, -20, -12]).fill(0x2c5655).stroke(line);
      g.poly([-24, 4, -38, 18, -18, 12]).fill(0x2c5655).stroke(line);
      g.ellipse(-2, 0, 24, 17).fill(0x3f7f78).stroke(line);
      g.ellipse(14, 0, 16, 15).fill(0x4b9186).stroke(line);
      for (const side of [-1, 1]) {
        g.poly([-8, side * 12, 2, side * 32, 10, side * 15])
          .fill(0x2f8b83)
          .stroke(line);
        g.circle(19, side * 8, 6)
          .fill(0xe9e48a)
          .stroke({ color: ink, width: 2 });
        g.circle(20.5, side * 8, 2.6).fill(ink);
        g.poly([5, side * 6, 12, side * 25, 16, side * 5])
          .fill(0x9ee4c9)
          .stroke({ color: 0x20403f, width: 1.8 });
      }
      g.ellipse(25, 2, 7, 5).fill(0x234846).stroke({ color: ink, width: 2 });
      for (let i = -1; i <= 1; i += 1) {
        g.poly([24 + i * 3, -1, 25 + i * 3, 5, 27 + i * 3, 0]).fill(0xfff2cf);
      }
      for (const side of [-1, 1]) {
        g.moveTo(-15, side * 12)
          .quadraticCurveTo(-20, side * 20, -12, side * 24)
          .stroke({ color: 0x7bd0bd, width: 3, cap: "round" });
        g.circle(8, side * 22, 3).fill(0x9de2d0);
      }
      break;
    }
    case "shoggoth": {
      g.circle(-28, 8, 18).fill(0x243c36).stroke(line);
      g.circle(25, 14, 16).fill(0x243c36).stroke(line);
      g.circle(-6, -24, 15).fill(0x243c36).stroke(line);
      g.ellipse(0, 4, 40, 34).fill(0x2d4a42).stroke(line);
      g.ellipse(-8, -6, 24, 18)
        .fill(0x3c6055)
        .stroke({ color: 0x1a2c28, width: 2 });
      const eyes: Array<[number, number, number]> = [
        [-25, -11, 4],
        [-9, -23, 5],
        [11, -20, 4],
        [27, -8, 5],
        [-19, 14, 4],
        [1, 24, 5],
        [22, 17, 4],
        [34, 7, 3],
        [-32, 5, 3],
      ];
      for (const [ex, ey, er] of eyes) {
        g.circle(ex, ey, er).fill(0xc9f0a5).stroke({ color: ink, width: 1.6 });
        g.circle(ex + 1, ey, er * 0.42).fill(0x16211e);
      }
      for (const [mx, my, mr] of [
        [8, 4, 8],
        [-14, 4, 6],
        [15, -6, 5],
      ] as const) {
        g.ellipse(mx, my, mr, mr * 0.5)
          .fill(0x16211e)
          .stroke({ color: 0x89b899, width: 2 });
      }
      for (let i = 0; i < 7; i += 1) {
        const a = i * 1.31;
        g.circle(Math.cos(a) * 29, Math.sin(a) * 25 + 4, 4).fill({
          color: 0x6a967f,
          alpha: 0.55,
        });
      }
      break;
    }
    case "nightgaunt": {
      for (const side of [-1, 1]) {
        g.poly([
          -8,
          side * 5,
          -40,
          side * 34,
          -12,
          side * 23,
          10,
          side * 29,
          18,
          side * 8,
        ])
          .fill(0x252832)
          .stroke(line);
        g.moveTo(-10, side * 7)
          .lineTo(-30, side * 24)
          .moveTo(0, side * 10)
          .lineTo(-18, side * 24)
          .stroke({ color: 0x4a5060, width: 2 });
        g.poly([10, side * 8, 28, side * 22, 22, side * 5])
          .fill(0x303440)
          .stroke(line);
        g.moveTo(25, side * 10)
          .lineTo(36, side * 18)
          .stroke({ color: 0x191b22, width: 3, cap: "round" });
      }
      g.moveTo(-12, 0)
        .quadraticCurveTo(-38, 14, -48, -2)
        .stroke({ color: 0x1d2028, width: 4, cap: "round" });
      g.ellipse(0, 0, 20, 13).fill(0x30343f).stroke(line);
      g.poly([10, -11, 16, -25, 22, -12]).fill(0x1c1f27).stroke(line);
      g.poly([10, 11, 16, 25, 22, 12]).fill(0x1c1f27).stroke(line);
      g.ellipse(20, 0, 12, 9).fill(0x3b4050).stroke(line);
      g.arc(20, 0, 5, 0.2, 2.9).stroke({ color: 0x8b93a8, width: 1.5 });
      g.poly([27, -4, 36, -7, 30, 0]).fill(0x20232c).stroke(line);
      g.poly([27, 4, 36, 7, 30, 0]).fill(0x20232c).stroke(line);
      g.circle(17, -5, 1.4).circle(17, 5, 1.4).fill(0xbfc9e0);
      break;
    }
    case "elder_thing": {
      for (const side of [-1, 1]) {
        g.poly([-10, side * 8, -34, side * 30, -2, side * 22])
          .fill(0x3f5d45)
          .stroke(line);
        g.poly([6, side * 10, 26, side * 29, 20, side * 8])
          .fill(0x557b56)
          .stroke(line);
        for (const x of [-16, -4, 8]) {
          g.ellipse(x, side * 19, 8, 4)
            .fill(0x9ab27a)
            .stroke({ color: 0x2b3f30, width: 1.4 });
        }
      }
      g.ellipse(0, 0, 26, 23).fill(0x647449).stroke(line);
      for (let i = -2; i <= 2; i += 1) {
        g.arc(0, 0, 18 + Math.abs(i) * 2, -1.2, 1.2).stroke({
          color: i % 2 ? 0x93a36b : 0x384329,
          width: 3,
          alpha: 0.8,
        });
      }
      for (let i = 0; i < 5; i += 1) {
        const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const sx = 26 + Math.cos(angle) * 16;
        const sy = Math.sin(angle) * 16;
        g.poly([
          26,
          0,
          sx,
          sy,
          26 + Math.cos(angle + 0.5) * 9,
          Math.sin(angle + 0.5) * 9,
        ])
          .fill(0x9b4a43)
          .stroke(line);
        g.circle(sx, sy, 3.2).fill(0xffe08a).stroke({ color: ink, width: 1.5 });
        g.circle(sx + 0.8, sy, 1.3).fill(ink);
      }
      for (let i = 0; i < 6; i += 1) {
        const angle = 0.4 + i * 0.85;
        g.moveTo(-18, Math.sin(angle) * 13)
          .quadraticCurveTo(
            -31,
            Math.sin(angle) * 24,
            -32 + Math.cos(angle) * 6,
            Math.sin(angle) * 30,
          )
          .stroke({ color: 0x788858, width: 4, cap: "round" });
      }
      break;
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
    this.shop
      .circle(0, 0, 100)
      .fill({ color: gold, alpha: 0.18 })
      .stroke({ color: 0xa86924, width: 3 });
    this.shop.circle(0, 0, 34).fill(gold).stroke(line);
    this.shop.circle(0, 0, 27).stroke({ color: 0xc98b29, width: 3 });
    this.shop.poly([0, -19, 14, 0, 0, 19, -14, 0]).fill(0xffefa8).stroke(line);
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
    this.addChild(this.chests, this.shop, this.site, this.coins);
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
    this.shop.position.copyFrom(snapshot.shop);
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
      const barY =
        m.kind === "shoggoth" ? -54 : m.kind === "elder_thing" ? -44 : -38;
      const barW = m.kind === "shoggoth" ? 44 : 36;
      hp.position.copyFrom(m);
      hp.clear()
        .roundRect(-barW / 2, barY, barW, 6, 2)
        .fill(ink)
        .rect(-barW / 2 + 1, barY + 1, (barW - 2) * (m.health / m.maxHealth), 4)
        .fill(0xff7257);
    }
  }

  clear(): void {
    this.visible = false;
    this.previous = undefined;
  }
}
