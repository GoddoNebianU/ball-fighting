import { campType, CAMP_RESPAWN, ELITE_RESPAWN } from "@shared/sim/wildlife";
import { ARENA } from "@shared/sim/config";
import type { HudLayout } from "./hudLayout";
import { Container, Graphics } from "pixi.js";
import type { GameMap, GameSnapshot } from "@shared/sim/types";

const W = 160,
  H = (W * ARENA.height) / ARENA.width;
const sea = 0x25495a;
const ink = 0x172f3d;

/** Vehicles broadcast their heading. Enemy infantry stay off the map. */
export class IslandMinimap extends Container {
  private readonly terrain = new Graphics();
  private readonly markers = new Graphics();
  private ratio = 1;
  private yaw = 0;
  private previous?: GameSnapshot;
  private map?: GameMap;

  constructor() {
    super();
    this.eventMode = "none";
    this.position.set(16, 16);
    this.addChild(this.terrain, this.markers);
  }

  setViewport({ mapX, mapY, mapScale }: HudLayout, scale: number): void {
    this.scale.set(mapScale * scale);
    this.position.set(mapX * scale, mapY * scale);
    this.alpha = 0.9;
  }
  setMap(map: GameMap): void {
    this.map = map;
    this.previous = undefined;
    this.ratio = W / map.width;
    const g = this.terrain.clear();
    g.rect(-3, -3, W + 6, H + 6).fill(ink);
    g.rect(0, 0, W, H).fill(0x85a681);
    const road = (x: number, y: number, width: number, height: number) =>
      g
        .rect(
          W / 2 + (x - width / 2) * this.ratio,
          H / 2 + (y - height / 2) * this.ratio,
          width * this.ratio,
          height * this.ratio,
        )
        .fill(0x737871);
    for (const r of map.decks) road(...r);
    for (const r of map.roads) road(...r);
    for (const o of map.obstacles) {
      g.rect(
        W / 2 + (o.x - o.width / 2) * this.ratio,
        H / 2 + (o.y - o.height / 2) * this.ratio,
        o.width * this.ratio,
        o.height * this.ratio,
      ).fill(o.kind === "sea" ? sea : o.kind === "wall" ? 0x835442 : 0x506864);
    }
    g.rect(0, 0, W, H).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
  }

  update(
    snapshot: GameSnapshot | null | undefined,
    localId: string,
    yaw = 0,
  ): void {
    if (!snapshot) {
      this.markers.clear();
      this.previous = undefined;
      return;
    }
    if (snapshot === this.previous && yaw === this.yaw) return;
    this.yaw = yaw;
    this.previous = snapshot;
    const g = this.markers.clear();
    const me = snapshot.players.find((p) => p.id === localId);
    const x = (v: number) => W / 2 + v * this.ratio;
    const y = (v: number) => H / 2 + v * this.ratio;
    const line = { width: 1.5, color: ink };
    const state = this.map?.state;
    if (state) {
      for (const gate of state.gates) {
        const { x: gx, y: gy } = gate.barrier;
        g.rect(x(gx) - 3, y(gy) - 4, 6, 8)
          .fill(
            gate.openUntil
              ? snapshot.serverTime > gate.openUntil - 3000
                ? 0xffd54e
                : 0x6affd2
              : 0xff8856,
          )
          .stroke(line);
      }
      for (const c of state.coils)
        g.circle(x(c.x), y(c.y), 3)
          .fill(c.ready ? 0x72eaff : 0x8e929c)
          .stroke(line);
      const a = state.drop;
      if (a) {
        const u = x(a.x),
          v = y(a.y);
        const tint =
          a.kind === "arsenal"
            ? 0xff9554
            : a.kind === "guarded"
              ? 0xe2a2ff
              : 0x58ffb3;
        g.circle(u, v, 6)
          .fill(ink)
          .stroke({
            width: 1.5,
            color: snapshot.serverTime < a.landsAt ? 0xfdeb77 : tint,
          });
        g.rect(u - 1, v - 4, 2, 8)
          .rect(u - 4, v - 1, 8, 2)
          .fill(tint);
      }
    }
    for (const p of snapshot.vehicles) {
      const u = x(p.x),
        v = y(p.y);
      if (!p.driverId) {
        g.rect(u - 3.5, v - 2.5, 7, 5)
          .fill(p.health < p.maxHealth * 0.3 ? 0xffae73 : 0xffffff)
          .stroke(line);
        continue;
      }
      const dx = Math.cos(p.aim),
        dy = Math.sin(p.aim);
      const ally =
        p.driverId === localId ||
        (me?.team &&
          snapshot.players.some(
            (q) => q.id === p.driverId && q.team === me.team,
          ));
      g.poly([
        u + 5 * dx,
        v + 5 * dy,
        u - 3 * dx - 3 * dy,
        v - 3 * dy + 3 * dx,
        u - 3 * dx + 3 * dy,
        v - 3 * dy - 3 * dx,
      ])
        .fill(ally ? 0x5af7fc : 0xff7254)
        .stroke(line);
    }
    if (snapshot.mode === "zombie") {
      const { base, health } = snapshot.defense;
      const bx = x(base.x),
        by = y(base.y);
      g.poly([
        bx - 6,
        by - 6,
        bx + 6,
        by - 6,
        bx + 6,
        by + 1,
        bx,
        by + 7,
        bx - 6,
        by + 1,
      ])
        .fill(health <= 30 ? 0xff795e : 0xfbe9a1)
        .stroke(line);
      for (const m of snapshot.monsters)
        if (m.kind === "zombie")
          g.circle(x(m.x), y(m.y), 2.5)
            .fill(0xff806f)
            .stroke({ color: ink, width: 1 });
    }
    for (const shop of snapshot.shops) {
      const sx = x(shop.x),
        sy = y(shop.y);
      g.poly([sx, sy - 4, sx + 4, sy, sx, sy + 4, sx - 4, sy])
        .fill(0xffda5b)
        .stroke(line);
    }
    for (const m of snapshot.monsters)
      if (
        m.kind === "grove" &&
        me &&
        (m.ownerId === me.id ||
          (me.team !== 0 &&
            snapshot.players.some(
              (p) => p.id === m.ownerId && p.team === me.team,
            )))
      )
        g.circle(x(m.x), y(m.y), 2.5).fill(0x80ff89).stroke(line);
      else if (
        m.kind !== "zombie" &&
        m.kind !== "grove" &&
        m.id !== "wild-guard"
      ) {
        const type = campType(m.kind);
        const mx = x(m.x),
          my = y(m.y);
        if (type === 2) g.circle(mx, my, 5).fill(0xd44bfd).stroke(line);
        else if (type === 0)
          g.poly([
            mx - 4,
            my - 4,
            mx + 4,
            my - 4,
            mx + 4,
            my + 1,
            mx,
            my + 5,
            mx - 4,
            my + 1,
          ])
            .fill(0x64e6ff)
            .stroke(line);
        else
          g.rect(mx - 4, my - 4, 8, 8)
            .fill(0x8de980)
            .stroke(line)
            .rect(mx - 3, my - 1, 6, 2)
            .rect(mx - 1, my - 3, 2, 6)
            .fill(ink);
      }
    for (const c of snapshot.strikes) {
      if (c.kind !== CAMP_RESPAWN && c.kind !== ELITE_RESPAWN) continue;
      const r = c.kind === ELITE_RESPAWN ? 5 : 4,
        mx = x(c.target.x),
        my = y(c.target.y);
      const t = Math.min(
        1,
        Math.max(0, (snapshot.serverTime - c.start) / (c.due - c.start)),
      );
      g.circle(mx, my, r)
        .fill(ink)
        .arc(mx, my, r, -Math.PI / 2, Math.PI * (2 * t - 0.5))
        .stroke({ width: 1.8, color: 0xffdf90 });
    }
    if (!me) return;
    for (const p of snapshot.players) {
      if (me.team && p.team === me.team && p !== me && !p.isDead)
        g.circle(x(p.x), y(p.y), 3).fill(0x58e8f7).stroke(line);
    }
    if (!me.isDead) {
      const px = x(me.x),
        py = y(me.y);
      const north = yaw - Math.PI / 2;
      g.poly([
        px,
        py,
        px + 16 * Math.cos(north - 0.43),
        py + 16 * Math.sin(north - 0.43),
        px + 16 * Math.cos(north + 0.43),
        py + 16 * Math.sin(north + 0.43),
      ]).fill({ color: 0xffffac, alpha: 0.74 });
      g.moveTo(px, py)
        .lineTo(px + 9 * Math.cos(me.aim), py + 9 * Math.sin(me.aim))
        .stroke({ width: 3, color: ink });
      g.circle(px, py, 5.5).fill(0xffed63).stroke({ width: 2, color: ink });
    }
  }
}
