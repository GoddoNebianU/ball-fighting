import { Container, Graphics, Text } from "pixi.js";
import type { GameSnapshot } from "@shared/sim/types";

const ink = 0x243039;
const line = { color: ink, width: 3, join: "round" as const };
const gold = 0xffc849;

// Open beach buggy. Occupants are drawn over the central seat by PlayerView.
export function drawVehicle(g: Graphics): void {
  g.roundRect(-40, -24, 90, 60, 14).fill({ color: ink, alpha: 0.24 });
  for (const x of [-37, 15]) {
    for (const y of [-34, 19]) {
      g.roundRect(x, y, 24, 15, 4).fill(ink);
      for (const dx of [5, 11, 17]) {
        g.rect(x + dx, y + 2, 2, 11).fill(0x4d5964);
      }
    }
  }
  g.roundRect(-43, -24, 89, 48, 10).fill(0xe29b31).stroke(line);
  g.roundRect(-28, -20, 50, 40, 7).fill(0x3e4e57).stroke(line);
  g.roundRect(-24, -16, 23, 32, 5).fill(0x85665a).stroke(line);
  g.roundRect(16, -21, 9, 42, 4).fill(0x96ced8).stroke(line);
  g.roundRect(26, -18, 16, 36, 4).fill(gold);
  for (const y of [-14, 14]) {
    g.circle(43, y, 5).fill(0xfffbcf).stroke({ color: ink, width: 2 });
    g.rect(-42, y - 4, 6, 8).fill(0xf15344);
  }
  g.circle(-36, 0, 13).fill(ink);
  g.circle(-36, 0, 7).fill(0x65717b);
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
  private readonly vehicles: Graphics[] = [];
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
    this.vehicles.forEach((v) => (v.visible = false));
    snapshot.vehicles.forEach((p, i) => {
      let v = this.vehicles[i];
      if (!v) {
        v = this.addChild(new Graphics());
        drawVehicle(v);
        this.vehicles.push(v);
      }
      v.position.copyFrom(p);
      v.visible = true;
    });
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
