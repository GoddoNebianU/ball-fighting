import type { GameMap, Vec2 } from "@shared/sim/types";
import { elevation } from "@shared/sim/terrain";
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
    for (const [x, y, width] of map.roads) {
      if (x !== 0 || y === 0 || width < 560 || !this.visible({ x, y }, 380))
        continue;
      this.at(x, y);
      this.part(0x878781, 0, 0, -8, 568, 224, 18);
      for (const side of [-1, 1]) {
        this.part(steel, 0, side * 109, 14, 560, 6, 8);
        for (let i = -3; i <= 3; i++) {
          this.part(0x535e66, i * 88, side * 109, 5, 12, 12, 32);
          this.part(
            y < 0 ? 0x65e4ba : 0xffb450,
            i * 88,
            side * 109,
            23,
            13,
            13,
            5,
          );
        }
      }
    }
    if (this.visible({ x: 0, y: 0 }, 480)) {
      this.at(0, 0);
      this.part(0x878781, 0, 0, -8, 568, 360, 18);
      for (const side of [-1, 1]) {
        for (const x of [-272, 272, -96, 96]) {
          this.part(0x686b64, x, side * 164, -15, 37, 52, 44, "round");
          this.part(0xbcb7a9, x, side * 167, 12, 21, 20, 28);
        }
        this.part(steel, 0, side * 170, 24, 560, 6, 6);
        this.part(0x7c4833, 0, side * 172, 58, 560, 9, 8);
        for (let j = -6; j <= 6; j++) {
          const x = j * 43;
          this.part(0x924c34, x, side * 172, 29, 6, 7, 62);
          this.part(
            0x874734,
            x,
            side * 172,
            31,
            68,
            6,
            6,
            "box",
            0,
            j % 2 ? 0.84 : -0.84,
          );
          this.part(0xffc759, x, side * 172, 64, 7, 7, 5);
        }
      }
    }
  }
}
