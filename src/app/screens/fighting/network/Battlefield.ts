import { drawProjectile, projectileYaw } from "./ProjectileModels";
import { drawStrikes } from "./StrikeModels";
import type { Shape } from "./BattleParts";
import { zombieRole } from "@shared/sim/zombies";
import { BattleModels } from "./BattleModels";
import { MatchTiming, BulletPlayback } from "./MatchTiming";
import { BattleResolution, overlayResolution } from "./BattleResolution";
import { engine } from "../../../getEngine";
import { isTouchDevice } from "../../../utils/device";
import { refreshTarget } from "../../../../engine/utils/refreshRate";
import { getResolution } from "../../../../engine/utils/getResolution";
import { elevation, sectionAt } from "@shared/sim/terrain";
import {
  finish,
  boulderGeometry,
  noiseAtlas,
  slimeGeometry,
  makeLand,
} from "./Surfaces";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import * as T from "three";
import type {
  GameMap,
  GameSnapshot,
  PlayerSnapshot,
  Vec2,
} from "@shared/sim/types";
import { cutaway, screenPoint, groundPoint } from "./aim3d";
import { RemoteInterpolator, type RemotePose } from "./RemoteInterpolator";
import { Container, Text, Graphics } from "pixi.js";
import { localizedPlayerName } from "../../../i18n";
import { FIRE_MAGE } from "@shared/sim/weapons";

import { steel, brass, type ModelBrush } from "./BattleParts";
import { drawVehicle, drawRig } from "./VehicleModels";
import { drawPlayer } from "./PlayerModels";
import { BuildingModels } from "./BuildingModels";
const TERRAIN_MARGIN = 64;

export class Battlefield {
  private staticView?: {
    map: GameMap;
    x: number;
    y: number;
    yaw: number;
    rx: number;
    ry: number;
  };
  private readonly staticCounts = new Map<T.InstancedMesh, number>();
  private shadowElapsed = 0;
  private readonly hudResolution = engine().renderer.resolution;
  private readonly touch = isTouchDevice();
  private resolution = new BattleResolution(1);
  private roadSource?: GameMap["roads"];
  private readonly segments: (Vec2 & {
    height: number;
    yaw: number;
    tilt: number;
    span: number;
    dashed: boolean;
  })[] = [];
  private readonly renderer = new T.WebGLRenderer({
    antialias: !this.touch && refreshTarget === 60,
    powerPreference: "high-performance",
    alpha: false,
  });
  private readonly scene = new T.Scene();
  private readonly models = new BattleModels(this.scene, () => {
    this.staticView = undefined;
  });
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 10000);
  private readonly sun = new T.DirectionalLight(0xffedcd, 2.15);
  private readonly atlas = noiseAtlas();
  private readonly clock = { value: 0 };
  private readonly material = finish("stone", this.atlas, this.clock);
  private readonly landMaterial = finish("ground", this.atlas, this.clock);
  private ground?: T.Group;
  private readonly finishes = {
    glass: finish("glass", this.atlas, this.clock),
    jelly: finish("jelly", this.atlas, this.clock),
    asphalt: finish("road", this.atlas, this.clock),
    water: finish("water", this.atlas, this.clock),
    dust: new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    }),
  };
  private angle = 0;
  private impacts = new Map<string, Vec2 & { until: number }>();

  private readonly shapes = {
    glass: new T.BoxGeometry(),
    box: new T.BoxGeometry(),
    jelly: slimeGeometry(),
    asphalt: new T.BoxGeometry(),
    water: new T.BoxGeometry(),
    panel: new RoundedBoxGeometry(1, 1, 1, 1, 0.12),
    tire: new T.CylinderGeometry(0.5, 0.5, 1, 16).rotateX(Math.PI / 2),
    dust: new T.IcosahedronGeometry(0.5, 1),
    round: new T.CylinderGeometry(0.5, 0.5, 1, 16),
    ball: new T.SphereGeometry(0.5, 12, 8),
    rock: boulderGeometry(),
    cone: new T.ConeGeometry(0.5, 1, 9),
    crater: new T.CylinderGeometry(0.15, 0.5, 1, 18),
    ring: new T.TorusGeometry(0.49, 0.012, 5, 42).rotateX(Math.PI / 2),
  };
  private readonly batches = new Map<Shape, T.InstancedMesh>();
  private readonly pose = new T.Matrix4();
  private readonly heights = new WeakMap<Vec2, number>();
  private viewCos = 1;
  private viewSin = 0;
  private readonly tint = new T.Color();
  private timing = new MatchTiming();
  private bullets = new BulletPlayback();
  private readonly poses = new Map<string, RemotePose>();
  private readonly remotes = new Map<string, RemoteInterpolator>();
  public readonly overlay = new Container();
  private readonly bars = new Graphics();
  private readonly labels = new Map<string, Text>();
  private cx = 0;
  private cy = 0;
  private rx = 0;
  private ry = 0;
  private ox = 0;
  private oy = 0;
  private readonly brush: ModelBrush = { yaw: 0, part: this.part.bind(this) };
  private readonly setOrigin = this.at.bind(this);
  private readonly buildings = new BuildingModels(
    this.setOrigin,
    this.brush.part,
    this.clock,
  );
  public collapse(id: string, section: number) {
    this.buildings.collapse(id, section);
  }
  private oz = 0;
  constructor() {
    const canvas = this.renderer.domElement;
    const container = document.getElementById("pixi-container")!;
    container.style.position = "relative";
    Object.assign(canvas.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
    });
    container.prepend(canvas);
    const hud = container.querySelector(
      "canvas:last-child",
    ) as HTMLCanvasElement;
    hud.style.position = "relative";
    this.scene.background = new T.Color(0xa1c9d5);
    this.scene.add(
      new T.HemisphereLight(0xdbeeff, 0xffe4cc, 1.72),
      this.sun,
      this.sun.target,
    );
    this.sun.castShadow = true;
    const shadowSize = this.touch ? 768 : 1024;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(this.sun.shadow.camera, {
      near: 10,
      far: 5400,
      left: -1250,
      right: 1250,
      top: 1250,
      bottom: -1250,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = 1.6;
    this.sun.shadow.bias = -0.00025;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = this.touch
      ? T.BasicShadowMap
      : T.PCFShadowMap;
    this.overlay.addChild(this.bars);
    for (const shape of Object.keys(this.shapes) as Shape[]) {
      const mesh = new T.InstancedMesh(
        this.shapes[shape],
        this.finishes[shape as keyof typeof this.finishes] ?? this.material,
        shape === "box" ? 12288 : shape === "jelly" ? 96 : 1024,
      );
      mesh.frustumCulled = false;
      mesh.castShadow =
        shape !== "ring" && shape !== "water" && shape !== "dust";
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.batches.set(shape, mesh);
      this.scene.add(mesh);
    }
  }
  resize(w: number, h: number) {
    const budget = this.touch ? 900_000 : 2_100_000;
    const ratio = Math.min(
      getResolution(this.touch ? 1.25 : 2),
      Math.max(0.7, Math.sqrt(budget / (w * h))),
    );
    // Allow an extra step on large high-refresh displays, keeping at least
    // 720p worth of pixels before going below the usual 70% floor.
    const floor =
      refreshTarget === 120
        ? Math.min(0.7, Math.max(0.6, Math.sqrt((1280 * 720) / (w * h))))
        : 0.7;
    this.resolution = new BattleResolution(ratio, refreshTarget, floor);
    this.setResolution(w, h, ratio);
  }
  private setResolution(w: number, h: number, ratio: number) {
    this.renderer.setDrawingBufferSize(w, h, ratio);
    const hud = engine().renderer;
    const next = overlayResolution(
      this.hudResolution,
      ratio,
      w * h,
      refreshTarget,
    );
    if (hud.resolution !== next) hud.resolution = next;
  }
  // Ingest every packet, including multiple snapshots between render frames.
  receive(s: GameSnapshot, now: number) {
    this.timing.receive(s.serverTime, now);
    this.bullets.push(s.serverTime, s.bullets);
    for (const p of s.players) {
      if (p.isDead) {
        this.remotes.delete(p.id);
        continue;
      }
      let remote = this.remotes.get(p.id);
      if (!remote) {
        remote = new RemoteInterpolator();
        this.remotes.set(p.id, remote);
      }
      const vehicle = p.vehicleKind
        ? s.vehicles.find((v) => v.driverId === p.id)
        : undefined;
      remote.push(s.serverTime, p.x, p.y, p.aim, vehicle?.aim);
    }
  }

  get jitterMs() {
    return this.timing.jitterMs;
  }

  clear() {
    this.timing = new MatchTiming();
    this.bullets = new BulletPlayback();
    this.poses.clear();
    this.remotes.clear();
    this.buildings.clear();
    this.impacts.clear();
    this.staticView = undefined;
    for (const label of this.labels.values()) label.destroy();
    this.labels.clear();
    this.bars.clear();
  }
  dispose() {
    this.clear();
    this.models.dispose();
    for (const b of this.batches.values()) b.dispose();
    for (const g of Object.values(this.shapes)) g.dispose();
    this.ground?.children.forEach((mesh) =>
      (mesh as T.Mesh).geometry.dispose(),
    );
    this.landMaterial.dispose();
    this.atlas.dispose();
    for (const m of Object.values(this.finishes)) m.dispose();
    this.material.dispose();
    this.sun.shadow.dispose();
    const hud = engine().renderer;
    if (hud.resolution !== this.hudResolution)
      hud.resolution = this.hudResolution;
    this.renderer.domElement.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
  private at(x: number, y: number, yaw = 0, z = 0, ground = elevation(x, y)) {
    this.ox = x;
    this.oy = y;
    this.brush.yaw = yaw;
    this.oz = z + ground;
  }
  private part(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    shape: Shape = "box",
    turn = 0,
    tilt = 0,
  ) {
    const b = this.batches.get(shape)!;
    if (b.count >= b.instanceMatrix.count) return;
    const c = Math.cos(this.brush.yaw),
      s = Math.sin(this.brush.yaw);
    // Compose YXZ rotation and scale directly, avoiding Object3D quaternion updates.
    const u = turn ? Math.cos(this.brush.yaw + turn) : c,
      v = turn ? Math.sin(this.brush.yaw + turn) : s,
      ct = Math.cos(tilt),
      st = Math.sin(tilt);
    // prettier-ignore
    this.pose.set(
      u * ct * w, -u * st * h, -v * d, this.ox + c * x - s * y,
      st * w, ct * h, 0, this.oz + z,
      v * ct * w, -v * st * h, u * d, this.oy + c * y + s * x,
      0, 0, 0, 1,
    );
    b.setMatrixAt(b.count, this.pose);
    b.setColorAt(b.count++, this.tint.setHex(color));
  }
  private visible(p: Vec2, r = 140, height?: number) {
    const dx = p.x - this.cx,
      dy = p.y - this.cy,
      c = this.viewCos,
      s = this.viewSin;
    return (
      Math.abs(dx * c + dy * s) < this.rx + r &&
      Math.abs(dy * c - dx * s - (height ?? elevation(p.x, p.y)) * 0.75) <
        this.ry + r
    );
  }
  // Map objects keep their coordinates across snapshots and building damage.
  private mapHeight(p: Vec2) {
    let height = this.heights.get(p);
    if (height === undefined) {
      height = elevation(p.x, p.y);
      this.heights.set(p, height);
    }
    return height;
  }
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
  private district(map: GameMap) {
    if (this.roadSource !== map.roads) {
      this.roadSource = map.roads;
      this.segments.length = 0;
      for (const [x, y, width, depth] of map.roads)
        this.cacheRoad(x, y, Math.max(width, depth), depth > width);
    }
    for (const segment of this.segments) {
      if (!this.visible(segment, 190, segment.height)) continue;
      const { span, tilt, dashed } = segment;
      this.ox = segment.x;
      this.oy = segment.y;
      this.oz = segment.height;
      this.brush.yaw = segment.yaw;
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
  public impact(id: string, x: number, y: number) {
    this.impacts.set(id, { x, y, until: this.clock.value + 0.29 });
  }
  // Trace actual displacement so a wall or a blocked hit cuts the streak short.
  private trail(id: string, x: number, y: number, z: number) {
    const start = this.impacts.get(id);
    if (!start) return;
    const dx = x - start.x,
      dy = y - start.y;
    const length = Math.hypot(dx, dy);
    if (length < 24 || length > 300) return;
    const fade = Math.min(1, (start.until - this.clock.value) * 7);
    this.at(x, y, Math.atan2(dy, dx), z);
    for (const side of [-1, 0, 1]) {
      const span = Math.min(length - 12, side ? 65 : 105) * fade;
      this.part(
        0xfff9dc,
        -span / 2 - 12,
        side * 13,
        side ? 17 : 28,
        span,
        5,
        5,
        "dust",
      );
    }
  }
  private terrain(map: GameMap) {
    const view = this.staticView;
    if (
      view &&
      view.map === map &&
      view.yaw === this.angle &&
      view.rx === this.rx &&
      view.ry === this.ry &&
      Math.hypot(this.cx - view.x, this.cy - view.y) < TERRAIN_MARGIN
    ) {
      for (const [mesh, count] of this.staticCounts) mesh.count = count;
      return false;
    }
    this.staticView = {
      map,
      x: this.cx,
      y: this.cy,
      yaw: this.angle,
      rx: this.rx,
      ry: this.ry,
    };
    for (const mesh of this.batches.values()) mesh.count = 0;
    this.rx += TERRAIN_MARGIN;
    this.ry += TERRAIN_MARGIN;
    this.models.resetTerrain();
    this.staticTerrain(map);
    this.rx = this.staticView.rx;
    this.ry = this.staticView.ry;
    for (const mesh of this.batches.values())
      this.staticCounts.set(mesh, mesh.count);
    return true;
  }
  private staticTerrain(map: GameMap) {
    if (!this.ground) {
      this.ground = makeLand(map, this.landMaterial);
      this.scene.add(this.ground);
    }
    this.district(map);
    for (const x of [-525, 525])
      for (const y of [-510, 510]) {
        if (!this.visible({ x, y }, 290)) continue;
        this.at(x, y);

        this.part(0x594838, 0, 0, -35, 130, 420, 6);
        for (let j = -9; j <= 9; j++)
          this.part(j % 2 ? 0x786448 : 0x716045, 0, j * 21, -32, 101, 19, 3);
        for (const sign of [-1, 1]) {
          this.part(0x624831, sign * 65, 0, -16, 8, 420, 32);
          this.part(0x695742, 0, sign * 210, -16, 130, 5, 32);
        }
      }

    for (const o of map.obstacles) {
      const height = this.mapHeight(o);
      if (!this.visible(o, Math.max(o.width, o.height) / 2 + 300, height))
        continue;
      this.at(o.x, o.y, 0, 0, height);
      switch (o.kind) {
        case "sea":
        case "lake":
          if (o.kind === "sea" && o.x === 0) break;
          this.oz = 0;
          this.part(
            o.kind === "sea" ? 0x759fa9 : 0x83aaa5,
            0,
            0,
            -6,
            o.width,
            o.height,
            8,
            "water",
          );
          break;
        case "wall":
          this.part(0x998e7d, 0, 0, 27, o.width, o.height, 54);
          this.part(0x564f46, 0, 0, 7, o.width + 2, o.height + 2, 10);
          if (o.width > 64 || o.height > 64) {
            const wide = o.width > o.height;
            for (const side of [-1, 1]) {
              this.part(
                0x293c40,
                wide ? 0 : side * 9,
                wide ? side * 9 : 0,
                32,
                wide ? 53 : 3,
                wide ? 3 : 53,
                30,
              );
              for (const k of [-1, 1])
                this.part(
                  0x618188,
                  wide ? k * 12 : side * 11,
                  wide ? side * 11 : k * 12,
                  32,
                  wide ? 21 : 2,
                  wide ? 2 : 21,
                  24,
                );
              this.part(
                0xc1b7a2,
                wide ? 0 : side * 11,
                wide ? side * 11 : 0,
                17,
                wide ? 58 : 10,
                wide ? 10 : 58,
                4,
              );
            }
          }
          break;
        case "sandbag":
          for (let i = -5; i <= 5; i++)
            for (let j = 0; j < 3; j++)
              this.part(
                j === 2 ? 0x978964 : 0x796749,
                0,
                i * 38,
                7 + j * 12,
                32,
                45,
                18,
                "ball",
              );
          break;
        case "volcano":
          this.part(0x524b45, 0, 0, 210, 880, 880, 420, "crater");
          this.part(0xd54719, 0, 0, 420, 258, 258, 6, "round");
          this.part(0xffad29, 0, 0, 424, 210, 210, 4, "round");
          for (let i = 0; i < 22; i++) {
            this.at(o.x, o.y, i * 2.4);
            this.part(0x615549, 276, 0, 162, 540, 105, 90, "rock", 0, -0.91);
            if (i % 4 === 0)
              this.part(0xdb501a, 254, 0, 242, 495, 16, 10, "box", 0, -0.93);
          }
          break;
        case "rock":
          if (this.models.place("rock", o.x, o.y, height - 6, o.x)) break;
          this.part(0x9b9a90, 0, 0, 19, o.width, o.height, 70, "rock", o.x);
          break;
        case "pine":
          if (this.models.place("pine", o.x, o.y, height, o.x)) break;
          this.part(0x79614a, 0, 0, 38, 13, 13, 76, "round");
          this.part(0x66836b, 0, 0, 92, 91, 91, 143, "cone");
      }
    }
  }
  render(
    map: GameMap,
    s: GameSnapshot,
    me: PlayerSnapshot | undefined,
    pos: Vec2,
    aim: number,
    heading: number,
    offset: Vec2,
    scale: number,
    w: number,
    h: number,
    dt: number,
    time: number,
    yaw: number,
  ) {
    const ratio = this.resolution.sample(dt);
    if (ratio !== undefined) this.setResolution(w, h, ratio);
    this.angle = yaw;
    this.viewCos = Math.cos(yaw);
    this.viewSin = Math.sin(yaw);
    this.clock.value = time * 0.001;
    for (const [id, hit] of this.impacts)
      if (hit.until <= this.clock.value) this.impacts.delete(id);
    this.rx = w / (2 * scale);
    this.ry = h / (1.6 * scale);
    const center = groundPoint(
      (w / 2 - offset.x) / scale,
      (h / 2 - offset.y) / scale,
      0,
      yaw,
    );
    this.cx = center.x;
    this.cy = center.y;
    const cam = this.camera;
    Object.assign(cam, {
      left: -this.rx,
      right: this.rx,
      top: this.ry * 0.8,
      bottom: -this.ry * 0.8,
    });
    cam.updateProjectionMatrix();
    cam.position.set(
      this.cx - 2400 * Math.sin(yaw),
      3200,
      this.cy + 2400 * Math.cos(yaw),
    );
    cam.lookAt(this.cx, 0, this.cy);
    this.sun.position.set(this.cx - 900, 1850, this.cy + 610);
    this.sun.target.position.set(this.cx, 0, this.cy);

    this.bars.clear();
    for (const label of this.labels.values()) label.visible = false;
    this.models.begin(s.mode === "zombie");
    const rebuilt = this.terrain(map);
    // Cutaways, collapse animations and loot change independently of the camera.
    for (const h of map.houses)
      if (this.visible(h, 440, this.mapHeight(h)))
        this.buildings.draw(
          this.angle,
          h,
          pos,
          me?.z ?? 0,
          s.searchedHouses.includes(h.id),
        );
    const b = this.brush.part;
    const condition = (
      v: Vec2 & { health: number; maxHealth: number },
      height: number,
    ) => {
      if (v.health >= v.maxHealth) return;
      const point = screenPoint(v.x, v.y, height + elevation(v.x, v.y), yaw),
        x = point.x * scale + offset.x - 18,
        y = point.y * scale + offset.y - 15;
      this.bars
        .rect(x - 1, y - 1, 38, 5)
        .fill(0x24231e)
        .rect(x, y, (36 * v.health) / v.maxHealth, 3)
        .fill(0xf7b44c);
    };
    this.poses.clear();
    for (const p of s.players) {
      if (p.isDead || p.id === me?.id) continue;
      const pose = this.remotes.get(p.id)?.advance(dt, this.timing.delayMs);
      if (pose) this.poses.set(p.id, pose);
    }
    for (const v of s.vehicles) {
      const driver = v.driverId ? this.poses.get(v.driverId) : undefined;
      const local = !!me && me.id === v.driverId;
      const riding = !!me && me.id === v.passengerId;
      const point = local || riding ? pos : (driver ?? v);
      if (riding && driver) {
        driver.x = pos.x;
        driver.y = pos.y;
      }
      const { x, y } = point;
      // Occupants share the chassis position even if they joined on different ticks.
      if (v.passengerId) {
        const rider = this.poses.get(v.passengerId);
        if (rider) {
          rider.x = x;
          rider.y = y;
        }
      }
      if (!this.visible(point)) continue;
      this.at(
        x,
        y,
        local ? heading : (driver?.heading ?? v.aim),
        v.kind === "heli" && v.driverId
          ? 65
          : v.equipment?.id === "rigHopper" && v.equipment.active > s.serverTime
            ? 3 +
              320 *
                ((v.equipment.active - s.serverTime) / 350) *
                (1 - (v.equipment.active - s.serverTime) / 350)
            : 3,
      );
      const gunAim = local ? aim : (driver?.aim ?? v.aim);
      if (v.equipment) drawRig(this.brush, v, gunAim, s.serverTime);
      else drawVehicle(this.brush, v, gunAim, time);
      if (v.health < v.maxHealth)
        condition(
          { x, y, health: v.health, maxHealth: v.maxHealth },
          this.oz - elevation(x, y) + 75,
        );
    }
    for (const p of s.players) {
      if (p.isDead) continue;
      const local = p.id === me?.id;
      const pose = this.poses.get(p.id) ?? p;
      const { x, y } = local ? pos : pose;
      if (!this.visible({ x, y })) continue;
      if (
        !local &&
        p.z <= 0 &&
        map.houses.some(
          (h) =>
            Math.abs(h.x - x) < 140 &&
            Math.abs(h.y - y) < 100 &&
            h.integrity[sectionAt(h, x, y)] > 0 &&
            !cutaway(h, pos, me?.z ?? 0, yaw),
        )
      )
        continue;
      const z =
        p.z +
        (p.vehicleKind === "heli"
          ? 24
          : p.vehicleKind === "horse"
            ? 53
            : p.vehicleKind === "tank"
              ? 62
              : p.vehicleKind
                ? 54
                : 0);
      if (!p.vehicleKind) this.trail(p.id, x, y, z);
      const rider =
        p.vehicleKind && p.vehicleKind !== "horse" && p.vehicleKind !== "tank"
          ? p.vehicleSeat === "passenger"
            ? 16
            : -16
          : 0;
      this.at(
        x + Math.cos(yaw) * rider,
        y + Math.sin(yaw) * rider,
        local ? aim : pose.aim,
        z,
      );
      drawPlayer(this.brush, this.angle, p, local, time);
      let label = this.labels.get(p.id);
      if (!label) {
        label = new Text({
          style: {
            fontSize: 13,
            fontWeight: "bold",
            fill: 0xffffff,
            stroke: { color: 0x182020, width: 3 },
          },
        });
        label.anchor.set(0.5, 1);
        this.overlay.addChild(label);
        this.labels.set(p.id, label);
      }
      label.visible = true;
      label.text = localizedPlayerName(p.name);
      const pt = screenPoint(
          x,
          y,
          z + (p.skin === FIRE_MAGE ? 80 : 48) + elevation(x, y),
          yaw,
        ),
        px = pt.x * scale + offset.x,
        py = pt.y * scale + offset.y - 16;
      label.position.set(px, py - 4);
      this.bars
        .rect(px - 23, py - 1, 46, 6)
        .fill(0x191e1a)
        .rect(px - 22, py, (44 * p.health) / p.maxHealth, 4)
        .fill(
          local
            ? 0xffcf52
            : me?.team && me.team === p.team
              ? 0x70d2ba
              : 0xeb6543,
        );
    }
    this.bullets.advance(dt);
    for (const v of s.bullets) {
      const point = this.bullets.pose(v);
      if (!this.visible(point, 140, point.z + 32)) continue;
      this.at(point.x, point.y, projectileYaw(v, time), point.z + 32, 0);
      drawProjectile(v, time, b);
    }
    for (const v of s.monsters)
      if (this.visible(v) && v.health > 0) {
        this.trail(v.id, v.x, v.y, 0);
        this.at(v.x, v.y, v.aim, v.z ?? 0);
        if (v.kind === "grove") {
          condition(v, 88 + (v.z ?? 0));
          const owner = s.players.find((p) => p.id === v.ownerId);
          const allied =
            owner &&
            me &&
            (me.id === owner.id || (me.team !== 0 && me.team === owner.team));
          b(allied ? 0x67ecad : 0xff7853, 0, 0, 4, 62, 62, 24, "ring");
          b(0x72472e, 0, 0, 31, 38, 36, 49, "round");
          for (const side of [-1, 1]) {
            const sway = side * Math.sin(time * 0.009) * 6;
            b(0x543720, sway, side * 10, 10, 22, 15, 19, "rock");
            b(
              0x996643,
              -sway,
              side * 23,
              33,
              13,
              14,
              39,
              "panel",
              0,
              side * 0.47,
            );
            b(0x3e995b, 0, side * 15, 56, 40, 34, 33, "ball");
            b(0xffee92, 18, side * 8, 34, 7, 7, 10, "ball");
          }
          b(0x94cb53, 0, 0, 69, 45, 42, 30, "ball");
          b(0xffd96b, 12, 2, 78, 14, 15, 12, "rock");
          continue;
        }
        if (v.kind === "zombie") {
          const variant = zombieRole(v.id);
          condition(v, (variant === "brute" ? 118 : 99) + (v.z ?? 0));
          const range = v.ranged
            ? 330
            : variant === "chef"
              ? 180
              : variant === "brute"
                ? 78
                : 62;
          const attack = s.players.some(
            (p) =>
              !p.isDead &&
              p.z <= 0 &&
              Math.hypot(p.x - v.x, p.y - v.y) <= range,
          );

          if (
            !this.models.place(
              variant,
              v.x,
              v.y,
              elevation(v.x, v.y) + (v.z ?? 0),
              v.aim,
              dt,
              attack,
              v.id,
            )
          ) {
            b(0x576667, 0, 0, 26, 32, 40, 50, "panel");
            b(0x98ab7c, 6, 0, 62, 34, 34, 34, "ball");
            for (const side of [-1, 1])
              b(0x98ab7c, 19, side * 21, 41, 41, 10, 10, "panel");
          }
          continue;
        }
        const r = v.kind === "shoggoth" ? 52 : v.kind === "deep_one" ? 24 : 32;
        condition(v, 2 * r + (v.z ?? 0));
        const color = v.ranged ? 0x633947 : 0x344e49;
        b(color, 0, 0, r, r * 2, r * 2, r * 2, "rock");
        b(0xe7ae40, r * 0.6, 0, r * 1.6, r * 0.6, r * 0.88, r * 0.6, "ball");
        for (let i = 0; i < 8; i++) {
          this.brush.yaw = v.aim + i * 0.785;
          b(
            color,
            r,
            0,
            15 + 6 * Math.sin(time * 0.006 + i),
            r * 1.7,
            13,
            16,
            "ball",
            0.4,
            -0.4,
          );
        }
      }
    for (const v of s.trees)
      if (this.visible(v) && v.health > 0) {
        condition(v, 115);
        this.at(v.x, v.y);
        b(0x533329, 0, 0, 44, 32, 32, 83, "round");
        for (let i = 0; i < 6; i++) {
          this.brush.yaw = i * 1.05;
          b(0x433333, 21, 0, 64, 22, 21, 78, "ball", 0, 0.65);
        }
        b(
          v.kind === "eye_tree" ? 0xac5642 : 0x644161,
          0,
          0,
          94,
          50,
          50,
          55,
          "ball",
        );
        b(brass, 0, 9, 118, 20, 20, 11, "ball");
      }
    for (const v of s.shops) {
      if (!this.visible(v)) continue;
      this.at(v.x, v.y);
      b(0x71482e, 0, 0, 18, 66, 43, 31);
      for (let i = -2; i <= 2; i++)
        b(i % 2 ? 0xe4d4ae : 0x9a422b, i * 16, 0, 53, 16, 53, 7);
      for (const side of [-1, 1]) {
        b(steel, side * 31, 0, 40, 4, 5, 32);
        b(0xb48453, 0, side * 22, 29, 71, 5, 6);
        for (let j = -2; j <= 2; j++)
          b(j % 2 ? 0xb0482f : 0xe2d3ad, j * 16, side * 25, 47, 16, 3, 9);
      }
      b(brass, 0, 0, 71, 26, 10, 26, "tire");
      b(0xffda78, 0, 0, 71, 20, 12, 20, "tire");
    }
    for (const v of s.coins) {
      if (!this.visible(v)) continue;
      this.at(v.x, v.y);
      b(brass, 0, 0, 17, 22, 22, 8, "round", 0, time * 0.004);
    }
    for (const v of s.packs) {
      if (!this.visible(v)) continue;
      this.at(v.x, v.y);
      b(0xe2e0cb, 0, 0, 13, 41, 32, 21);
      for (const i of [0, 1]) b(0xb63921, 0, 0, 24, 23, 7, 2, "box", i * 1.57);
    }
    if (s.mode === "zombie") {
      const { base, health } = s.defense;
      this.at(base.x, base.y);
      const color = health > 30 ? 0x47988a : 0xd46750;
      b(color, 0, 0, 8, 180, 180, 55, "ring");
      if (
        !s.players.some(
          (p) => !p.isDead && Math.hypot(p.x - base.x, p.y - base.y) < 85,
        ) &&
        !this.models.place("outpost", base.x, base.y, this.oz + 4, Math.PI / 2)
      )
        b(color, 0, 0, 26, 96, 76, 46, "panel");
      condition({ ...base, health, maxHealth: 100 }, 105);
    }
    for (const caster of s.players) {
      if (!caster.seal) continue;
      const q =
        s.players.find((q) => q.id === caster.seal && !q.isDead) ??
        s.monsters.find((q) => q.id === caster.seal && q.health > 0);
      if (!q || !this.visible(q)) continue;
      this.at(q.x, q.y, 0, (q.z ?? 0) + 85);
      b(brass, 0, 0, 0, 32, 32, 6, "ring");
      b(0xffef95, 0, 0, 0, 21, 6, 5);
      b(0xffef95, 0, 0, 0, 6, 21, 5);
    }
    drawStrikes(map, s.strikes, time, this.setOrigin, b);
    for (const mesh of this.batches.values()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      const start = rebuilt ? 0 : this.staticCounts.get(mesh)!;
      if (start === mesh.count) continue;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
        if (!attribute) continue;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(
          start * attribute.itemSize,
          (mesh.count - start) * attribute.itemSize,
        );
        attribute.needsUpdate = true;
      }
    }
    // Reuse the world-space shadow map between lighting passes at high refresh.
    this.shadowElapsed += dt;
    if (rebuilt || this.shadowElapsed >= 1 / 60 - 0.0005) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowElapsed = 0;
    }
    this.renderer.render(this.scene, cam);
  }
}
