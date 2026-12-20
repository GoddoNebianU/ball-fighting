import { Container, Graphics, Text } from "pixi.js";
import type { GameSnapshot, VehicleKind } from "@shared/sim/types";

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

function drawTank(g: Graphics): void {
  g.roundRect(-48, -32, 98, 68, 10).fill({ color: ink, alpha: 0.24 });
  for (const y of [-36, 20]) {
    g.roundRect(-46, y, 92, 18, 6).fill(0x2d383f).stroke(line);
    for (let x = -38; x <= 38; x += 12) {
      g.rect(x, y + 3, 6, 12).fill(0x56646d);
    }
  }
  g.roundRect(-40, -20, 82, 38, 7).fill(0x69784f).stroke(line);
  g.roundRect(30, -13, 26, 24, 4).fill(0x586848).stroke(line);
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
  g.ellipse(0, 10, 58, 21).fill({ color: ink, alpha: 0.18 });
  for (const y of [-18, 18]) {
    g.moveTo(-26, y)
      .lineTo(18, y)
      .stroke({ color: 0x303c43, width: 4, cap: "round" });
    g.moveTo(-22, y)
      .lineTo(-20, y < 0 ? -11 : 11)
      .stroke({ color: 0x303c43, width: 3 });
    g.moveTo(8, y)
      .lineTo(8, y < 0 ? -13 : 13)
      .stroke({ color: 0x46545c, width: 3 });
  }
  g.roundRect(-54, -4, 66, 9, 4).fill(0x47575f).stroke(line);
  g.poly([-54, -5, -64, 1, -54, 7]).fill(0xb64a3c).stroke(line);
  g.roundRect(-20, -21, 56, 42, 17).fill(0x4f6570).stroke(line);
  g.roundRect(6, -15, 24, 30, 12).fill(0x9fd2df).stroke(line);
  g.roundRect(-18, -13, 16, 26, 6).fill(0x3c4f58).stroke(line);
  g.circle(14, -2, 3).fill(0x223138);
  const rotor = { color: 0xdbe8ea, width: 4, alpha: 0.85 };
  g.moveTo(-48, 0).lineTo(30, 0).stroke(rotor);
  g.moveTo(-8, -22).lineTo(-8, 22).stroke(rotor);
  g.circle(-8, 0, 7).fill(0x26353d).stroke(line);
  g.circle(-8, 0, 3).fill(0xa9c4cc);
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

function drawMonster(g: Graphics, ranged: boolean): void {
  if (ranged) {
    // A violet urchin with a projecting dart tube.
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.poly([
        Math.cos(a - 0.41) * 17,
        Math.sin(a - 0.41) * 17,
        Math.cos(a) * 29,
        Math.sin(a) * 29,
        Math.cos(a + 0.41) * 17,
        Math.sin(a + 0.41) * 17,
      ])
        .fill(0x8559ad)
        .stroke(line);
    }
    g.circle(0, 0, 20).fill(0xa17ece).stroke(line);
    g.roundRect(9, -6, 22, 12, 3).fill(0x744a95).stroke(line);
    g.rect(26, -8, 5, 16).fill(ink);
  } else {
    // The boar's tusks point along the authoritative attack direction.
    g.ellipse(0, 0, 23, 20).fill(0x9d5743).stroke(line);
    for (const side of [-1, 1]) {
      g.poly([-11, side * 11, -15, side * 24, 0, side * 16])
        .fill(0xdb8c67)
        .stroke(line);
      g.poly([11, side * 13, 29, side * 16, 19, side * 5])
        .fill(0xfff6db)
        .stroke(line);
    }
    g.roundRect(12, -9, 13, 18, 6).fill(0xee9b80).stroke(line);
    g.circle(20, -4, 2).circle(20, 4, 2).fill(ink);
  }
  for (const side of [-1, 1]) {
    g.ellipse(5, 10 * side, 5, 6).fill(0xfff7d5);
    g.circle(7, 10 * side, 3).fill(ink);
    g.moveTo(8, 5 * side)
      .lineTo(-1, 13 * side)
      .stroke(line);
  }
}

/** Objective circles and stationary pickups sit below players. */
export class IslandEntities extends Container {
  private readonly coins = new Graphics();
  private readonly shop = new Graphics();
  private readonly site = new Container();
  private readonly charge = new Graphics();
  private readonly progress = new Graphics();
  private readonly vehicles = new Map<
    string,
    { body: Graphics; fuel: Graphics; kind: VehicleKind }
  >();
  private readonly monsters = new Map<
    string,
    { body: Graphics; hp: Graphics }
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
    this.addChild(this.shop, this.site, this.coins);
    this.clear();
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
    for (const { body, hp } of this.monsters.values())
      body.visible = hp.visible = false;
    for (const m of snapshot.monsters) {
      if (m.health <= 0) continue;
      let view = this.monsters.get(m.id);
      if (!view) {
        view = {
          body: this.addChild(new Graphics()),
          hp: this.addChild(new Graphics()),
        };
        drawMonster(view.body, m.ranged);
        this.monsters.set(m.id, view);
      }
      const { body, hp } = view;
      body.visible = hp.visible = true;
      body.position.copyFrom(m);
      body.rotation = m.aim;
      hp.position.copyFrom(m);
      hp.clear()
        .roundRect(-18, -38, 36, 6, 2)
        .fill(ink)
        .rect(-17, -37, (34 * m.health) / m.maxHealth, 4)
        .fill(0xff7257);
    }
  }

  clear(): void {
    this.visible = false;
    this.previous = undefined;
  }
}
