import type { GameMap, Vec2 } from "@shared/sim/types";
import { elevation, roofCable } from "@shared/sim/terrain";
import { steel, type DrawPart, type SetOrigin } from "./BattleParts";
export class DistrictModels {
  constructor(
    private readonly at: SetOrigin,
    private readonly part: DrawPart,
    private readonly visible: (p: Vec2, r?: number, height?: number) => boolean,
  ) {}
  private roadSource?: GameMap["roads"];
  private readonly segments: (Vec2 & {
    height: number;
    yaw: number;
    tilt: number;
    span: number;
    dashed: boolean;
  })[] = [];
  private cacheRoad(x: number, y: number, length: number, vertical = false) {
    const step = 30,
      count = Math.ceil(length / step);
    for (let i = 0; i < count; i++) {
      const u = -length / 2 + i * step,
        len = Math.min(step, length / 2 - u),
        d = u + len / 2;
      const cx = x + (vertical ? 0 : d),
        cy = y + (vertical ? d : 0);
      const slope =
        (elevation(
          cx + (vertical ? 0 : len / 2),
          cy + (vertical ? len / 2 : 0),
        ) -
          elevation(
            cx - (vertical ? 0 : len / 2),
            cy - (vertical ? len / 2 : 0),
          )) /
        len;
      const tilt = Math.atan(slope),
        span = len / Math.cos(tilt) + 0.4;
      this.segments.push({
        x: cx,
        y: cy,
        height: elevation(cx, cy),
        yaw: vertical ? Math.PI / 2 : 0,
        tilt,
        span,
        dashed: i % 2 === 0,
      });
    }
  }
  draw(map: GameMap) {
    if (this.roadSource !== map.roads) {
      this.roadSource = map.roads;
      this.segments.length = 0;
      for (const [x, y, width, depth] of map.roads)
        this.cacheRoad(x, y, Math.max(width, depth), depth > width);
    }
    for (const segment of this.segments) {
      if (!this.visible(segment, 190, segment.height)) continue;
      const { span, tilt, dashed } = segment;
      this.at(segment.x, segment.y, segment.yaw, 0, segment.height);
      this.part(0x858a8c, 0, 0, 1, span, 178, 5, "asphalt", 0, tilt);
      for (const side of [-1, 1]) {
        this.part(
          0xd6d8dc,
          0,
          side * 101,
          1,
          span - 0.55,
          24,
          6,
          "box",
          0,
          tilt,
        );
        this.part(0xe8e5d8, 0, side * 90, 2, span - 1, 4, 6, "box", 0, tilt);
        this.part(0xe8e5d8, 0, side * 79, 3.8, span, 2, 0.35, "box", 0, tilt);
      }
      if (dashed)
        this.part(0xe1ce97, 0, 0, 3.8, span * 0.83, 2.5, 0.5, "box", 0, tilt);
    }
    this.at(0, 0);
    // High roof to warehouse, removable by destroying either anchor bay.
    for (const house of map.houses) {
      const line = roofCable(house, map.houses);
      if (!line) continue;
      const { start, end } = line;
      const dy = end.y - start.y,
        dz = end.z - start.z;
      this.at(start.x, (start.y + end.y) / 2, (Math.sign(dy) * Math.PI) / 2);
      this.part(
        0x323c42,
        0,
        0,
        54 + (start.z + end.z) / 2,
        Math.hypot(dy, dz),
        3,
        3,
        "box",
        0,
        Math.atan2(dz, Math.abs(dy)),
      );
      for (const point of [start, end]) {
        this.at(point.x, point.y);
        this.part(0x2b5154, 0, 0, point.z + 29, 8, 8, 56);
        this.part(0xffc34e, 0, 0, point.z + 55, 18, 18, 11, "round");
        this.part(0x54ffdc, 0, 0, point.z + 7, 48, 48, 3, "ring");
      }
    }
    this.at(0, 0);
    // Continue the strait around both islands outside the playable bounds.
    this.part(
      0x759fa9,
      0,
      0,
      -39,
      map.width + 6000,
      map.height + 6000,
      6,
      "water",
    );
    for (const side of [-1, 1]) {
      const bankWidth = map.width / 2 - 280;
      for (const end of [-1, 1]) {
        this.part(
          0xb4a48a,
          side * (280 + bankWidth / 2),
          end * (map.height / 2 - 3),
          -19,
          bankWidth,
          6,
          38,
        );
      }
      for (
        let i = -Math.floor(map.height / 156);
        i <= Math.floor(map.height / 156);
        i++
      ) {
        const y = i * 78;
        const x = side * (map.width / 2 - 3);
        const h = elevation(x, y);
        this.part(0xb4a48a, x, y, (h - 40) / 2, 6, 78, h + 40);
      }
      for (const dy of [-61, 0, 61]) {
        this.part(0xaca99b, side * (map.width / 2 - 7), dy, 11, 12, 57, 20);
        for (const stripe of [-17, 0, 17])
          this.part(
            0xe6d4a6,
            side * (map.width / 2 - 7),
            dy + stripe,
            22,
            12,
            8,
            2,
          );
      }
    }
    for (const side of [-1, 1]) {
      this.part(0x70695a, side * 281, 0, -20, 6, map.height, 40);
      for (
        let i = -Math.floor(map.height / 160);
        i <= Math.floor(map.height / 160);
        i++
      ) {
        const y = i * 80;
        if (!this.visible({ x: side * 280, y })) continue;
        this.part(0x837c6a, side * 280, y, -9, 19, 77, 22);
        this.part(0x5d6059, side * 268, y + 6, -21, 21, 42, 28, "rock", i);
      }
    }
    for (const [x, y, w, h] of map.decks) {
      if (!this.visible({ x, y }, Math.max(w, h) / 2 + 100)) continue;
      const spine = w < 560;
      const timber = spine || h < 200;
      const accent =
        map.season === "bastion" ? 0xf5d144 : y < 0 ? 0x60d5bb : 0xff9a48;
      this.at(x, y);
      this.part(timber ? 0x584434 : 0x696b69, 0, 0, -10, w, h, 20);
      if (timber) {
        const n = Math.ceil((spine ? h : w) / 26);
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n - 0.5;
          this.part(
            [0xac8057, 0xb78f63, 0xc79b68][i % 3],
            spine ? 0 : w * t,
            spine ? h * t : 0,
            1,
            spine ? w : w / n - 1.6,
            spine ? h / n - 1.6 : h,
            4,
          );
        }
      }
      for (const side of [-1, 1]) {
        if (spine) {
          this.part(0x614935, side * (w / 2 - 6), 0, 4, 9, h, 7);
          continue;
        }
        const end = side * (h / 2 - 7);
        // Keep the junction with longitudinal footpaths clear.
        for (const dir of [-1, 1]) {
          const c = dir * 186;
          this.part(steel, c, end, 5, 186, 9, 8);
          for (const offset of [-80, 0, 80]) {
            this.part(0x4b5456, c + offset, end, 6, 15, 16, 32);
            this.part(accent, c + offset, end, 23, 16, 17, 4);
          }
          if (y === 0) {
            this.part(0x984d35, c, end, 36, 182, 9, 8);
            for (let j = -2; j <= 2; j++)
              this.part(
                0xab5638,
                c + j * 34,
                end,
                21,
                45,
                5,
                6,
                "box",
                0,
                j % 2 ? 0.78 : -0.78,
              );
          }
        }
      }
    }
  }

  cover(
    kind: "pier" | "cargo" | "lift",
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const b = this.part;
    this.at(x, y, w < h ? Math.PI / 2 : 0);
    const length = Math.max(w, h),
      depth = Math.min(w, h);
    if (kind === "pier") {
      b(0x6f7777, 0, 0, 12, length, depth, 24);
      b(0xb8b6a9, 0, 0, 48, length - 5, depth - 6, 55);
      for (const side of [-1, 1]) {
        b(0x6f7777, side * (length * 0.5 - 15), 0, 48, 7, depth - 3, 59);
        b(0xffd363, side * (length * 0.5 - 15), 0, 78, 8, depth - 3, 3);
      }
      return;
    }
    const lift = kind === "lift";
    const paint = lift ? 0x434f5c : y < 0 ? 0x368790 : 0xc15e37;
    b(paint, 0, 0, 38, length, depth, 76);
    for (let i = -length / 2 + 10; i < length / 2 - 4; i += 13) {
      b(
        lift ? 0xffc43a : paint,
        i,
        0,
        76,
        5,
        depth - 5,
        5,
        "box",
        lift ? 0.26 : 0,
      );
      if (!lift)
        for (const k of [-1, 1]) b(paint, i, (k * depth) / 2, 38, 5, 4, 65);
    }
    for (const k of [-1, 1]) {
      b(steel, k * (length / 2 - 4), 0, 39, 8, depth + 1, 78);
      if (lift) b(0xff643c, k * (length / 2 - 5), 0, 82, 12, 18, 8);
    }
  }

  signals(map: GameMap, now: number) {
    const b = this.part;
    for (const gate of map.state.gates) {
      const y = gate.barrier.y;
      if (!this.visible({ x: 0, y }, 290)) continue;
      for (const dir of [-1, 1]) {
        this.at(146 * dir, y);
        const color = !gate.openUntil
          ? 0xffc84d
          : gate.openUntil - now < 3000
            ? 0xff6c47
            : 0x6fffd6;
        b(0x36484e, 0, 0, 5, 54, 54, 6);
        b(color, 0, 0, 9, 44, 44, 4);
        for (const k of [-1, 1])
          b(0x293538, 0, k * 6, 12, 8, 20, 3, "box", dir * k * 0.78);
        b(color, 0, 0, 5, 118, 118, 3, "ring");
      }
    }
    for (const c of map.state.coils) {
      if (!this.visible(c, 190)) continue;
      this.at(c.x, c.y);
      const light = c.ready ? 0x6af9ff : 0xf27b49;
      b(light, 0, 0, 6, 164, 164, 4, "ring");
      for (const k of [-1, 1]) {
        b(steel, 0, k * 83, 12, 25, 25, 24, "round");
        for (const z of [22, 30, 38])
          b(light, 0, k * 83, z, 27, 27, 4, "round");
      }
      if (c.ready)
        for (let j = -3; j <= 3; j++)
          b(
            light,
            Math.sin(now * 0.01 + j) * 5,
            j * 24,
            15,
            3,
            28,
            3,
            "box",
            0.28 * Math.cos(now * 0.01 + j),
          );
    }
    const site = map.state.drop;
    if (!site || !this.visible(site, 160, 220)) return;
    this.at(site.x, site.y);
    const dt = Math.max(0, site.landsAt - now);
    const z = 6 + Math.min(1, dt / 1600) * 160;
    b(0x54ffb2, 0, 0, 6, 98, 98, 4, "ring");
    b(
      dt ? 0xffcc54 : 0x75ffd9,
      0,
      0,
      7,
      110 + dt * 0.02,
      110 + dt * 0.02,
      4,
      "ring",
    );
    b(
      site.kind === "arsenal"
        ? 0xb64f22
        : site.kind === "guarded"
          ? 0x79438f
          : 0x225650,
      0,
      0,
      z + 19,
      54,
      44,
      38,
    );
    for (const k of [-1, 1]) b(0xfdd485, 18 * k, 0, z + 20, 6, 46, 42);
    b(0x90ffcb, 0, 0, z + 40, 22, 7, 3);
    b(0x90ffcb, 0, 0, z + 40, 7, 22, 3);
    if (dt) {
      b(0xf9bd47, 0, 0, z + 93, 111, 92, 43, "ball");
      for (const k of [-1, 1])
        b(0xfcf1cf, 32 * k, 0, z + 62, 3, 3, 60, "box", 0, k * -0.36);
    }
  }
}
