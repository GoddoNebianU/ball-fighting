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
  HouseDef,
  VehicleSnapshot,
} from "@shared/sim/types";
import {
  cutaway,
  screenPoint,
  groundPoint,
  arcHeight,
  landingHeight,
} from "./aim3d";
import { RemoteInterpolator, type RemotePose } from "./RemoteInterpolator";
import { Container, Text, Graphics } from "pixi.js";
import { localizedPlayerName } from "../../../i18n";
import {
  FIRE_MAGE,
  NINJA,
  RANGER,
  BERSERKER,
  WARDEN,
  DRUID,
  TEMPEST,
  LONG_BOW,
  VAULT_BOW,
  HURL_AXE,
  WINGMEN,
  RECALL,
  HEW,
  BLOOD_RITE,
  BREACH,
  EXECUTE,
  MAUL,
  PIN,
  AEGIS,
  VINE,
  THORN,
  SPARK,
  SHURIKEN,
  SHADOW_THRUST,
  WHIRLWIND,
  FIREBALL,
  MAGIC_MISSILE,
  getWeapon,
} from "@shared/sim/weapons";

const steel = 0x495259,
  rubber = 0x363b40,
  olive = 0x899579,
  brass = 0xffb932;
type Shape =
  | "glass"
  | "box"
  | "round"
  | "ball"
  | "rock"
  | "cone"
  | "crater"
  | "ring"
  | "jelly"
  | "asphalt"
  | "water"
  | "panel"
  | "tire"
  | "dust";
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
  private collapses = new Map<string, number>();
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
  private yaw = 0;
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
    this.collapses.clear();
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
    this.yaw = yaw;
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
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw);
    // Compose YXZ rotation and scale directly, avoiding Object3D quaternion updates.
    const u = turn ? Math.cos(this.yaw + turn) : c,
      v = turn ? Math.sin(this.yaw + turn) : s,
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
      this.yaw = segment.yaw;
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
  public collapse(id: string, section: number) {
    this.collapses.set(id + "/" + section, this.clock.value);
  }
  // Fracture one bay into slabs and small fragments. Each storey loses support
  // after the one beneath it. The final rubble is seeded by the bay, including on reconnect.
  private rubble(h: HouseDef, i: number, x: number, y: number) {
    const b = this.part.bind(this),
      key = h.id + "/" + i;
    const t = this.clock.value - (this.collapses.get(key) ?? -10);
    const hash = (k: number) => {
      const value = Math.sin(k * 92.7 + h.x + h.y + i * 17) * 27314;
      return value - Math.floor(value);
    };
    for (let level = 1; level <= Math.ceil(h.roofHeight / 60); level++) {
      const age = Math.max(0, t - 0.085 * level);
      const height = Math.min(h.roofHeight, 60 * level);
      for (let j = 0; j < 5; j++) {
        const seed = j + level * 7;
        const roll = hash(seed) - 0.5;
        const floor = 4 + hash(seed + 53) * 7;
        const impact = Math.sqrt((2 * (height - floor)) / 770);
        const fall = Math.min(age, impact);
        const z = Math.max(floor, height - 385 * fall * fall);
        const dx = ((j % 3) - 1) * 41 + roll * 45 * fall,
          dy = ((j % 2) - 0.5) * 46 + (hash(seed + 11) - 0.5) * 65 * fall;
        b(
          j === 2 ? 0x575755 : 0x90877a,
          x + dx,
          y + dy,
          z,
          43,
          42,
          7,
          "box",
          roll * fall * 2.2,
          roll * fall * 0.9,
        );
      }
    }
    for (let j = 0; j < 32; j++) {
      const r = hash(j + 7),
        a = hash(j + 12) * 6.283,
        age = Math.max(0, t - r * 0.24);
      const launch = 90 * r,
        initial = 12 + hash(j + 25) * h.roofHeight * 0.62;
      const dur = (launch + Math.sqrt(launch * launch + 1540 * initial)) / 770;
      const flight = Math.min(age, dur),
        range = ((28 + hash(j) * 60) * flight) / dur;
      const z = initial + launch * flight - 385 * flight * flight;
      b(
        j % 4 === 1 ? 0x794f3a : 0x675f58,
        x + Math.cos(a) * range,
        y + Math.sin(a) * range * 0.72,
        5 + z,
        12 + 15 * r,
        10 + r * 8,
        10 + r * 8,
        "rock",
        a + flight * 8,
        flight * 5,
      );
    }
    if (t < 2.7)
      for (let j = 0; j < 18; j++) {
        const age = t - hash(j) * 0.8;
        if (age <= 0 || age >= 1.9) continue;
        const size = (40 + hash(j + 6) * 88) * Math.sin((age * Math.PI) / 1.9);
        b(
          0xb3a18b,
          x + Math.cos(j * 2) * age * 59,
          y + Math.sin(j * 2) * age * 46,
          14 + age * (30 + hash(j + 2) * 65),
          size,
          size,
          size * 0.82,
          "dust",
        );
      }
    else this.collapses.delete(key);
  }
  private building(h: HouseDef, p: Vec2, z: number, looted: boolean) {
    this.at(h.x, h.y);
    const b = this.part.bind(this),
      top = h.roofHeight,
      inside = cutaway(h, p, z, this.angle);
    const id = Number(h.id.split("-")[1]),
      kind = h.style;
    const accent = [0x669f99, 0xd58e7e, 0x819bc0, 0xd6a46a][id % 4];
    b(0x9e998c, 0, 0, 0.5, 313, 229, 2);
    b(0x706557, 0, 0, 2, 254, 176, 2);
    if (inside && !looted && h.integrity.some(Boolean)) {
      b(0x99602f, 0, 0, 18, 50, 37, 30, "panel");
      for (const x of [-16, 16]) b(brass, x, 0, 19, 6, 39, 32);
    }
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1,
        sy = i < 2 ? -1 : 1,
        x = 70 * sx,
        y = 50 * sy,
        hp = h.integrity[i];
      if (!hp) {
        this.rubble(h, i, x, y);
        continue;
      }
      if (inside) continue;
      const wall =
        hp < 40
          ? 0x675e55
          : kind === "clinic"
            ? 0xe9eae0
            : kind === "warehouse"
              ? 0xaacaca
              : [0xe4d6ba, 0xe3c4b4, 0xbdd4e0, 0xe4ca9d][id % 4];
      b(wall, x, y, (top + 54) / 2, 140, 100, top - 54);
      b(0x625f59, x, sy * 102, 55, 142, 6, 6);
      // Broken partitions expose floor slabs, doorways and bent reinforcement.
      for (const across of [true, false]) {
        if (h.integrity[i ^ (across ? 1 : 2)]) continue;
        const face = (
          color: number,
          u: number,
          v: number,
          z: number,
          w: number,
          d: number,
          height: number,
          tilt = 0,
        ) =>
          b(
            color,
            across ? -sx * v : x + u,
            across ? y + u : -sy * v,
            z,
            w,
            d,
            height,
            "box",
            across ? Math.PI / 2 : 0,
            tilt,
          );
        for (let level = 54; level < top; level += 60) {
          face(0x57504a, 0, 1, level + 26, across ? 99 : 139, 3, 51);
          face(0x252421, 16, 4, level + 19, 28, 4, 38);
          face(0x998e7a, -24, 4, level + 23, 13, 6, 46);
          face(0x81796a, 0, 4, level, across ? 99 : 139, 13, 8);
          for (let k = -2; k <= 2; k++) {
            face(0x4c4239, k * 18, 14, level, 2, 14 + k * 3, 2);
            face(
              0x797367,
              k * 18,
              9,
              level + 4,
              14,
              11,
              8,
              Math.sin(level + k),
            );
          }
        }
      }
      // Recessed windows, mullions and projecting sills on all four faces.
      for (let floor = 1; floor < top / 60; floor++) {
        const base = floor * 60,
          glazing = kind === "warehouse" ? 17 : 31;
        if (kind === "cottage") break;
        b(0xfff2d5, x, y, base + 56, 143, 104, 5);
        for (let k = 0; k < 2; k++) {
          const paneX = x + (k ? 31 : -31);
          const broken = hp < 80 && (i + floor + k) % 2 === 0;
          const glass = broken
            ? 0x131817
            : (id + k + i * 3 + floor) % 7 === 2
              ? 0xe6cb8d
              : 0x7797a4;
          b(0x536569, paneX, sy * 101, base + 27, 42, 5, glazing + 4);
          b(
            glass,
            paneX,
            sy * 104,
            base + 27,
            36,
            2,
            glazing,
            broken ? "box" : "glass",
          );
          b(0xd6d3c4, paneX, sy * 105, base + 25 - glazing / 2, 46, 9, 3);
          if (!broken) b(0x566569, paneX, sy * 106, base + 27, 2, 2, glazing);
          if (broken)
            b(0x61594f, paneX, sy * 108, base + 25, 32, 2, 4, "box", 0, 0.55);
        }
        b(0x536569, sx * 141, y, base + 27, 5, 39, 34);
        b(0x7797a4, sx * 144, y, base + 28, 2, 33, 28, "glass");
        b(0xd6d3c4, sx * 145, y, base + 12, 9, 43, 3);
        b(0x566569, sx * 146, y, base + 28, 2, 2, 28);
      }
      b(hp < 50 ? 0x494846 : 0xbcbcb4, x, y, top, 140, 100, 4);
      b(accent, x, sy * 98, top + 6, 141, 6, 11);
      b(accent, sx * 138, y, top + 6, 6, 99, 11);
      if (kind !== "cottage" && kind !== "garage" && kind !== "warehouse") {
        for (const offset of [-34, 34])
          b(0x99998e, x + offset, y, top + 2.2, 1.4, 94, 0.4);
        if (i === 0 && kind !== "clinic") {
          b(0x717978, x, y, top + 4, 66, 36, 4);
          b(0xd4d3c8, x, y, top + 12, 60, 30, 14);
          for (const dx of [-15, 15]) {
            b(0x515c5d, x + dx, y, top + 20, 24, 24, 2, "round");
            for (let j = -2; j <= 2; j++)
              b(
                0xa9b1ac,
                x + dx + j * 4,
                y,
                top + 21,
                1.5,
                21 - Math.abs(j) * 3,
                1,
              );
          }
          b(0x878a80, x - 45, y, top + 5, 32, 5, 5);
        }
      }
      if (hp < 100) {
        for (let k = 0; k < Math.ceil((100 - hp) / 12); k++) {
          const dx = x - 26 + k * 7,
            dy = y + Math.sin(k * 4) * 7;
          b(
            0x292722,
            dx,
            dy,
            top + 2.7,
            17,
            2.6,
            1,
            "box",
            k % 2 ? 0.86 : -0.86,
          );
          b(
            0x302621,
            dx,
            sy * 105,
            top - 13 - k * 7,
            18,
            3,
            3,
            "box",
            0,
            k % 2 ? 0.75 : -0.75,
          );
        }
        if (hp < 60) {
          b(0x3c3632, x + 12, y - 13, top + 3, 42, 36, 2, "rock");
          for (let r = 0; r < 7; r++)
            b(
              0x5c544a,
              x + 12 + Math.cos(r) * 21,
              y - 13 + Math.sin(r) * 17,
              top + 6,
              10,
              9,
              7,
              "rock",
              r,
            );
        }
      }
      // Different rooflines and functional details identify districts at play scale.
      if (kind === "cottage") {
        for (let j = 0; j < 8; j++)
          b(
            j % 2 ? 0xb3745f : 0xc78b72,
            x + 8.6 * (j - 3.5) * 2,
            y,
            top + 12,
            103,
            17.3,
            6,
            "box",
            Math.PI / 2,
            -sy * 0.16,
          );
        if (i === 0) {
          b(0x764734, x, y, top + 25, 22, 19, 41);
          b(steel, x, y, top + 46, 25, 22, 4);
        }
      } else if (kind === "warehouse" || kind === "garage") {
        for (let j = 0; j < 11; j++)
          b(0xa3b1b3, x - 62 + j * 12.4, y, top + 4, 10, 99, 4);
        if (i < 2) {
          b(0x324647, x, y, top + 9, 92, 40, 8);
          for (let j = -3; j <= 3; j++)
            b(0x9fa49c, x + j * 14, y, top + 14, 3, 42, 3);
        }
        if (kind === "garage" && i === 1) {
          b(brass, x, y, top + 18, 56, 9, 5, "box", -0.64);
          for (const side of [-1, 1])
            b(
              brass,
              x + side * 23,
              y - side * 17,
              top + 18,
              19,
              19,
              4,
              "round",
            );
        }
      } else if (kind === "clinic") {
        b(0xd3d4c6, x, y, top + 3, 136, 96, 3);
        for (const turn of [0, Math.PI / 2])
          b(0x117a63, x, y, top + 6, 58, 16, 3, "box", turn);
      }
      if (kind === "market" || kind === "garage" || kind === "clinic") {
        for (let j = 0; j < (i === 3 ? 3 : 7); j++)
          b(
            j % 2 ? 0xdacea6 : accent,
            x - 60 + j * 20,
            sy * 116,
            58,
            20,
            34,
            6,
            "box",
            Math.PI / 2,
            sy * 0.2,
          );
        b(accent, x, sy * 108, 100, 111, 5, 11);
      }
      if (i === 3) {
        for (const sign of [-1, 1])
          b(brass, 85 + sign * 19, 111, top / 2, 5, 5, top + 36, "round");
        for (let r = 12; r <= top + 10; r += 17)
          b(0xfac055, 85, 111, r, 36, 5, 4);
        b(brass, 85, 85, top + 17, 43, 6, 3);
      }
    }
  }
  // Keep fixed scenery at the start of each instance buffer. The padded
  // culling bounds cover camera movement until the next rebuild.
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
  private rig(v: VehicleSnapshot, aim: number, now: number) {
    const e = v.equipment!;
    const b = this.part.bind(this);
    const active = e.active > now;
    const gold = 0xe09926,
      fire = 0xd54326,
      blue = 0x328ca6,
      ice = 0x99efff,
      white = 0xf6f1df;
    const paint =
      e.id === "rigMedic" || e.id === "rigRescue"
        ? white
        : ["rigFlame", "rigWater", "rigJet", "rigDrifter"].includes(e.id)
          ? fire
          : [
                "rigHive",
                "rigArc",
                "rigRail",
                "rigShield",
                "rigRadar",
                "rigHover",
              ].includes(e.id)
            ? blue
            : gold;
    const tracks = [
      "rigHammer",
      "rigPlow",
      "rigRescue",
      "rigShield",
      "rigMortar",
    ].includes(e.id);
    const spin = now * 0.012;
    const turret = aim - this.yaw;
    b(rubber, 0, 0, 18, 91, 55, 19, "panel");
    b(paint, 0, 0, 32, 94, 57, 19, "panel");
    b(0x243742, 2, 0, 44, 31, 47, 17, "glass");
    for (const s of [-1, 1]) {
      if (tracks || e.id === "rigHover")
        b(rubber, 0, s * 30, 15, 102, 18, 28, "panel");
      if (e.id !== "rigHover")
        for (const j of tracks ? [-2, -1, 0, 1, 2] : [-1, 1]) {
          const x = j * (tracks ? 17 : 29);
          b(
            rubber,
            x,
            s * 31,
            14,
            tracks ? 19 : 28,
            14,
            tracks ? 19 : 28,
            "tire",
          );
          b(steel, x, s * 39, 14, 12, 2, 12, "tire");
        }
      b(white, 46, s * 19, 32, 6, 12, 7);
      b(active ? ice : paint, 0, s * 26, 48, 38, 4, 8, "panel");
    }
    const gun = (y: number, len: number, width: number, color = steel) => {
      b(
        color,
        Math.cos(turret) * len * 0.62 - Math.sin(turret) * y,
        Math.sin(turret) * len * 0.62 + Math.cos(turret) * y,
        52,
        len,
        width,
        width,
        "panel",
        turret,
      );
    };
    const cross = (x: number, z: number) => {
      b(fire, x, 0, z, 9, 29, 4);
      b(fire, x, 0, z, 24, 9, 4);
    };
    switch (e.id) {
      case "rigPlow":
        for (const s of [-1, 1])
          b(gold, 58, s * 24, active ? 17 : 30, 10, 55, 35, "panel", s * 0.45);
        break;
      case "rigRoller":
        b(steel, 55, 0, 21, 45, 95, 45, "tire");
        for (const s of [-1, 1]) b(gold, 55, 47 * s, 21, 24, 5, 24, "tire");
        break;
      case "rigFork":
        for (const s of [-1, 1]) {
          b(steel, 42, s * 18, 38, 7, 7, 70);
          b(rubber, 68, s * 18, e.cargo ? 42 : 10, 60, 6, 5);
        }
        break;
      case "rigTow":
        b(gold, -41, 0, 62, 60, 12, 13, "panel", 0, -0.8);
        b(rubber, -62, 0, 70, 4, 4, 35);
        b(steel, -62, 0, 54, 15, 15, 10, "ring");
        break;
      case "rigBrush":
        for (const s of [-1, 1]) {
          b(steel, 25, s * 44, 15, 43, 43, 19, "round");
          b(gold, 25, s * 44, 27, 37, 6, 5, "box", spin * s);
        }
        break;
      case "rigHammer":
        b(steel, 35, 0, 65, 16, 17, 100);
        b(
          gold,
          35,
          0,
          active ? 48 + Math.min(60, (e.active - now) * 0.08) : 65,
          38,
          43,
          27,
          "panel",
        );
        break;
      case "rigHopper":
        for (const s of [-1, 1])
          for (let i = 0; i < 5; i++)
            b(gold, -4, s * 37, 18 + i * 6, 21, 21, 4, "ring");
        break;
      case "rigDrifter":
        b(rubber, -45, 0, 55, 18, 95, 7, "panel");
        b(fire, -43, 0, 45, 5, 12, 19);
        break;
      case "rigJet":
        for (const s of [-1, 1])
          b(steel, -29, s * 19, 51, 28, 28, 47, "cone", 0, Math.PI / 2);
        break;
      case "rigRescue":
        b(white, -33, 0, 47, 35, 60, 22, "panel");
        cross(-33, 60);
        b(steel, -57, 0, 31, 27, 50, 5, "box", 0, 0.48);
        break;
      case "rigCable":
        for (const s of [-1, 1]) b(steel, 0, 29 * s, 61, 7, 7, 70);
        b(gold, 0, 0, 97, 30, 74, 7);
        b(rubber, 0, 0, 106, 22, 13, 22, "tire");
        break;
      case "rigHover":
        b(steel, -36, 0, 53, 59, 59, 12, "ring");
        b(white, -36, 0, 60, 49, 6, 5, "box", spin);
        break;
      case "rigMortar":
        b(rubber, -27, 0, 61, 26, 26, 63, "round", turret, 0.44);
        b(olive, -25, 0, 45, 37, 37, 18, "round");
        break;
      case "rigBroadside":
        for (const s of [-1, 1])
          for (const j of [-1, 0, 1])
            b(steel, 32 * j, s * 39, 45, 12, 48, 12, "panel");
        break;
      case "rigRail":
        gun(-9, 92, 9);
        gun(9, 92, 9);
        gun(0, 85, 4, ice);
        break;
      case "rigFlame":
      case "rigWater":
        b(e.id === "rigWater" ? blue : fire, -31, 0, 52, 32, 58, 32, "tire");
        gun(0, 57, 13);
        break;
      case "rigArc":
        for (const s of [-1, 1]) {
          b(steel, -31, 23 * s, 62, 6, 6, 49);
          b(ice, -31, 23 * s, 89, 17, 17, 17, "ball");
        }
        break;
      case "rigSaw":
        b(steel, 41, 0, 44, 48, 48, 7, "round");
        for (let i = 0; i < 4; i++)
          b(white, 41, 0, 44, 54, 6, 6, "box", spin + i * 0.785);
        break;
      case "rigShield":
        b(blue, 51, 0, 36, 9, 88, 63, "panel");
        b(ice, 57, 0, 50, 3, 68, 7);
        break;
      case "rigNet":
        b(olive, -35, 0, 49, 28, 77, 28, "tire");
        for (let i = -3; i <= 3; i++)
          b(white, -35, i * 10, 49, 30, 2, 30, "tire");
        break;
      case "rigMagnet":
        for (const s of [-1, 1]) {
          b(fire, 48, s * 18, 49, 47, 14, 14, "panel");
          b(white, 70, s * 18, 49, 12, 14, 14);
        }
        break;
      case "rigBarrier":
        for (let j = 0; j < 3; j++)
          b(j === 1 ? white : gold, -26 - j * 9, 0, 53, 7, 77, 34, "panel");
        break;
      case "rigHive":
        for (let j = 0; j < 3; j++) {
          const a = spin * 0.2 + j * 2.094;
          const r = active && j < e.cargo ? 83 : 19;
          b(
            ice,
            Math.cos(a) * r - 15,
            Math.sin(a) * r,
            r + 43,
            23,
            23,
            9,
            "round",
          );
        }
        break;
      case "rigMedic":
        b(white, -31, 0, 48, 36, 61, 38, "panel");
        cross(-31, 69);
        for (const s of [-1, 1])
          b(s > 0 ? blue : fire, 17, s * 19, 59, 11, 15, 9);
        break;
      case "rigWeld":
        gun(0, 63, 7, gold);
        b(blue, -32, 0, 56, 25, 25, 40, "round");
        break;
      case "rigSupply":
        for (const s of [-1, 1]) {
          b(olive, -30, s * 16, 51, 30, 29, 24, "panel");
          b(white, -30, s * 16, 65, 15, 6, 3);
          b(white, -30, s * 16, 65, 6, 17, 3);
        }
        break;
      case "rigLure":
        b(steel, -29, 0, 60, 7, 7, 54);
        b(fire, -29, 0, 87, 42, 42, 32, "cone", turret, 1.57);
        break;
      case "rigRadar":
        b(steel, -31, 0, 65, 6, 6, 48);
        b(white, -31, 0, 90, 15, 62, 30, "panel", spin * 0.18, 0.3);
        break;
      case "rigSalvage":
        b(gold, -40, 0, 47, 50, 66, 21, "panel", 0, 0.24);
        b(rubber, -40, 0, 59, 42, 52, 5);
        if (e.cargo) b(0xffca32, -40, 0, 66, 32, 37, 18, "ball");
        break;
    }
    if (!active && !(e.id === "rigCable" && e.cargo === 2)) return;
    const fixed = [
      "rigArc",
      "rigRail",
      "rigCable",
      "rigNet",
      "rigHammer",
    ].includes(e.id);
    const from = fixed ? e.origin : v;
    const dx = e.target.x - from.x,
      dy = e.target.y - from.y;
    const ox =
      (from.x - v.x) * Math.cos(this.yaw) + (from.y - v.y) * Math.sin(this.yaw);
    const oy =
      (from.y - v.y) * Math.cos(this.yaw) - (from.x - v.x) * Math.sin(this.yaw);
    const direction = e.direction - this.yaw;
    const x = dx * Math.cos(this.yaw) + dy * Math.sin(this.yaw),
      y = dy * Math.cos(this.yaw) - dx * Math.sin(this.yaw);
    const a = Math.atan2(y, x),
      length = Math.hypot(x, y);
    switch (e.id) {
      case "rigShield":
        b(
          ice,
          56 * Math.cos(direction),
          56 * Math.sin(direction),
          34,
          6,
          154,
          54,
          "panel",
          direction,
        );
        break;
      case "rigBarrier":
        b(ice, x, y, 34, 6, 154, 54, "panel", direction);
        break;
      case "rigSaw":
        b(white, x, y, 28, 52, 52, 12, "round");
        b(fire, x, y, 37, 47, 6, 4, "box", spin);
        break;
      case "rigLure":
        b(fire, x, y, 24, 35, 35, 45, "cone");
        b(white, x, y, 4, 90, 90, 4, "ring");
        break;
      case "rigHammer":
      case "rigRadar":
      case "rigMedic":
        b(e.id === "rigHammer" ? fire : ice, ox, oy, 4, 245, 245, 5, "ring");
        break;
      case "rigNet":
        for (let i = -3; i <= 3; i++)
          b(
            white,
            ox + x / 2 + i * 11 * Math.cos(a),
            oy + y / 2 + i * 11 * Math.sin(a),
            6,
            3,
            80,
            4,
            "box",
            a,
          );
        break;
      case "rigFlame":
      case "rigWater":
        if (e.id === "rigFlame" && e.active - now <= 2000) {
          for (let i = 0; i < 7; i++)
            b(
              i % 2 ? fire : gold,
              x + Math.cos(i) * 34,
              y + Math.sin(i) * 34,
              15,
              29,
              28,
              41 + 12 * Math.sin(spin + i),
              "cone",
            );
          break;
        }
        for (let j = 1; j <= 6; j++)
          b(
            e.id === "rigFlame" ? 0xff8120 : ice,
            (x * j) / 6,
            (y * j) / 6,
            38 + 6 * Math.sin(spin + j),
            40,
            10 + j * 7,
            22,
            "ball",
            a,
          );
        break;
      case "rigWeld":
      case "rigRail":
      case "rigArc":
      case "rigBroadside":
      case "rigTow":
      case "rigCable":
        b(
          e.id === "rigTow" ? steel : ice,
          ox + x / 2,
          oy + y / 2,
          36,
          length,
          5,
          5,
          "box",
          a,
        );
        break;
    }
  }
  private vehicle(v: VehicleSnapshot, aim: number, time: number) {
    const b = this.part.bind(this);
    if (v.kind === "horse") {
      b(0x6e422a, 0, 0, 40, 72, 28, 34, "ball");
      b(0x32241e, 0, 0, 54, 32, 35, 12, "panel");
      for (const side of [-1, 1]) {
        b(0x452e20, 34, side * 7, 88, 8, 7, 14, "cone");
        b(rubber, 43, side * 8, 81, 4, 4, 4, "ball");
        b(0x251d17, 1, side * 15, 39, 4, 4, 28);
      }
      b(0x573325, 29, 0, 59, 21, 22, 46, "ball", 0, 0.35);
      b(0x855135, 40, 0, 77, 34, 17, 22, "ball");
      b(0x302720, -35, 0, 37, 10, 12, 42, "ball", 0, -0.4);
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          b(
            0x4e3121,
            i * 20,
            j * 9,
            18,
            9,
            9,
            38,
            "round",
            0,
            Math.sin(time * 0.016) *
              i *
              j *
              Math.min(0.55, Math.abs(v.speed) / 550),
          );
    } else if (v.kind === "heli") {
      b(olive, 0, 0, 36, 103, 56, 52, "ball");
      b(steel, 0, 0, 76, 9, 9, 35, "round");
      for (const side of [-1, 1]) {
        b(0x52666b, 12, side * 21, 47, 25, 7, 20, "panel");
        b(0x485444, -19, side * 19, 56, 36, 14, 11, "panel");
        b(0x1c2423, -36, side * 19, 56, 8, 12, 9, "panel");
        for (const x of [-18, 17]) b(steel, x, side * 22, 17, 4, 5, 18);
        b(side > 0 ? 0xdd4a2b : 0x36e98e, -38, side * 22, 42, 5, 5, 5, "ball");
      }
      b(0x324950, 26, 0, 42, 60, 52, 37, "ball");
      b(olive, -74, 0, 39, 86, 13, 14);
      b(olive, -110, 0, 57, 17, 9, 43);
      for (const i of [-1, 1]) b(steel, 0, 25 * i, 9, 80, 5, 5);
      for (const i of [0, 1])
        b(
          rubber,
          0,
          0,
          93,
          190,
          7,
          3,
          "box",
          (i * Math.PI) / 2 + (v.driverId ? time * 0.025 : 0),
        );
    } else if (v.kind === "tank") {
      for (const i of [-1, 1]) {
        b(rubber, 0, i * 33, 15, 104, 19, 29, "panel");
        for (let j = -2; j <= 2; j++) {
          b(0x484c39, j * 19, i * 42, 15, 17, 5, 17, "tire");
          b(0x8c8867, j * 19, i * 45, 15, 8, 2, 8, "tire");
        }
        b(0x828265, -32, i * 18, 47, 25, 12, 9, "panel");
        for (let j = -3; j <= 3; j++)
          b(steel, -32 + j * 3, i * 18, 52, 1, 10, 1);
        for (let j = -4; j <= 4; j++) b(steel, j * 11, i * 33, 30, 8, 19, 3);
      }
      b(olive, 0, 0, 29, 103, 56, 34, "panel");
      for (const side of [-1, 1])
        b(0xffdcc0, 48, side * 19, 45, 9, 9, 5, "panel");
      b(steel, -29, -19, 71, 2, 2, 46, "round");
      b(0x51583e, -6, 0, 51, 54, 47, 25, "round");
      this.yaw = aim;
      // Sloped cheek armor, commander hatch, periscope and smoke launchers.
      b(0x39412f, -7, 0, 63, 47, 41, 5, "round");
      b(0x777e51, -8, 0, 66, 43, 38, 5, "round");
      b(0x272f2d, -12, -5, 69, 23, 23, 5, "round");
      b(0x92936c, -12, -5, 72, 19, 19, 4, "round");
      b(steel, -12, -5, 75, 11, 3, 3);
      b(0x35443a, 4, 9, 70, 13, 9, 8, "panel");
      b(0x93d7e0, 10, 9, 71, 2, 7, 4);
      for (const side of [-1, 1]) {
        b(0x666f4a, 9, side * 18, 55, 31, 11, 20, "panel", -side * 0.33, -0.08);
        for (let j = 0; j < 3; j++)
          b(0x313a30, -16 + 7 * j, side * 23, 61, 6, 6, 10, "round", 0, 0.42);
        b(0xafaa77, 1, side * 19, 64, 12, 2, 3);
      }
      b(steel, 51, 0, 55, 86, 8, 9, "panel");
      b(olive, 31, 0, 55, 24, 17, 14, "panel");
      for (let i = 0; i < 4; i++)
        b(0x595d4d, 46 + i * 6, 0, 55, 3, 10, 11, "panel");
      b(rubber, 90, 0, 55, 14, 11, 12);
      b(0x141915, 97, 0, 55, 2, 8, 8);
      for (const x of [86, 91]) b(steel, x, 0, 62, 2, 9, 1);
    } else {
      b(0x8b7c57, 0, 0, 23, 91, 49, 27, "panel");
      b(0x293e42, -4, 0, 42, 52, 44, 24, "panel");
      b(steel, -44, 0, 37, 26, 26, 12, "round");
      b(olive, -44, 0, 44, 13, 13, 3, "round");
      b(olive, 30, 0, 36, 21, 40, 6, "panel");
      for (let i = -3; i <= 3; i++) b(rubber, 46, i * 3, 23, 3, 2, 13);
      for (const side of [-1, 1]) {
        b(0x982d20, -45, side * 18, 25, 4, 9, 6);
        b(olive, 15, side * 26, 46, 8, 6, 5, "panel");
        b(olive, -4, side * 22, 44, 4, 3, 20);
        b(steel, 0, side * 22, 35, 77, 4, 3);
      }

      b(olive, -6, 0, 56, 42, 47, 5);
      for (const i of [-1, 1]) {
        b(0xffeabd, 46, i * 16, 27, 4, 11, 8);
        for (const j of [-1, 1]) {
          b(rubber, j * 28, i * 28, 15, 30, 15, 30, "tire");
          b(0x706e62, j * 28, i * 36, 15, 19, 3, 19, "tire");
          b(steel, j * 28, i * 38, 15, 9, 2, 9, "tire");
        }
      }
    }
  }
  // Face the camera, then move the pupils independently toward the weapon.
  // Keep the volume approximately constant as the body lands and compresses.
  private slime(p: PlayerSnapshot, local: boolean, time: number) {
    const aim = this.yaw,
      dir = aim - this.angle;
    const phase = time * 0.015 + (p.color % 29);
    const walking = p.state === "walk";
    const pulse = walking
      ? Math.sin(phase) * 0.105
      : Math.sin(phase * 0.22) * 0.024;
    const squash =
      p.state === "hit" ? 0.78 : p.state === "block" ? 0.84 : 1 + pulse;
    const radius = p.vehicleKind && p.vehicleKind !== "horse" ? 16 : 27;
    const width = radius / Math.sqrt(squash),
      height = radius * squash;
    const lift = walking ? Math.max(0, Math.sin(phase)) * 6 : 0;
    const mid = height * 0.86 + lift + 4;
    const color = p.state === "hit" ? 0xff8268 : p.color;
    const b = (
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
    ) =>
      this.part(
        color,
        x * 0.8,
        y * 0.8,
        z * 0.8,
        w * 0.8,
        d * 0.8,
        h * 0.8,
        shape,
        turn,
        tilt,
      );
    this.yaw = this.angle;
    b(color, 0, 0, mid, width * 2, width * 2, height * 2, "jelly");
    // Position features on the hemisphere facing the camera.
    const face = (
      tint: number,
      u: number,
      v: number,
      r: number,
      w: number,
      d: number,
      h: number,
      shape: Shape = "ball",
    ) =>
      b(
        tint,
        u * width,
        (0.6 * r - 0.8 * v) * width,
        mid + (0.8 * r + 0.6 * v) * height,
        w * radius,
        d * radius,
        h * radius,
        shape,
      );
    for (const side of [-1, 1]) {
      const blink = (time + p.color) % 3850 < 105;
      const u = side * 0.324 + Math.cos(dir) * 0.085,
        v = 0.025 - Math.sin(dir) * 0.06;
      if (blink) {
        face(0x16212a, u, v, 0.971, 0.33, 0.08, 0.09);
        continue;
      }
      // A single rounded eye and catchlight keep the silhouette clean at phone scale.
      face(0x223041, u, v, 0.96, 0.33, 0.37, 0.45);
      face(0xfffdf6, u - 0.045, v + 0.065, 1.14, 0.1, 0.1, 0.1);
      if (p.skin !== NINJA)
        face(0xe99299, side * 0.55, -0.29, 0.84, 0.31, 0.14, 0.16);
    }
    if (p.skin === NINJA) {
      face(0x212445, 0, -0.41, 0.82, 1.78, 0.89, 0.78);
      face(0xf14356, 0, 0.4, 0.83, 1.96, 0.33, 0.56);
      face(0xffdf88, 0, 0.4, 1.1, 0.28, 0.28, 0.16);
      face(0xf14356, -1, 0.56, 0.14, 0.95, 0.24, 0.24);
      face(0xc82a4b, -1, 0.28, 0.14, 0.73, 0.23, 0.24);
    } else
      for (let i = -2; i <= 2; i++)
        face(
          0x542a2b,
          0.082 * i,
          -0.435 + 0.021 * i * i,
          0.918,
          0.115,
          0.1,
          0.098,
        );
    face(0xfffbee, -0.22, 0.64, 0.746, 0.23, 0.12, 0.14);
    face(0xfffbee, -0.42, 0.52, 0.741, 0.085, 0.085, 0.09);
    if (p.buff && p.buff !== "none" && p.buffUntil > time) {
      const tint = { haste: 0x45efe9, bless: 0xffd451, stoneskin: 0xa3b6d9 }[
        p.buff
      ];
      b(tint, 0, 0, 5, 80, 80, 28, "ring");
      for (let i = 0; i < 3; i++) {
        const a = time * 0.003 + (i * 2 * Math.PI) / 3;
        b(tint, Math.cos(a) * 38, Math.sin(a) * 38, 11, 8, 8, 12, "rock", a);
      }
    }
    if (local || p.shield > 0 || p.protectedUntil > time)
      b(local ? 0xffdf77 : 0x77ccff, 0, 0, 6, 65, 65, 45, "ring");
    if (p.skin === FIRE_MAGE) {
      const brim = mid + height * 0.89;
      b(
        0x39315c,
        0,
        -width * 0.58,
        brim,
        width * 2.62,
        width * 2.05,
        height * 0.16,
        "round",
      );
      b(
        0x665095,
        0,
        -width * 0.58,
        brim + height * 0.1,
        width * 2.46,
        width * 1.98,
        height * 0.12,
        "round",
      );
      b(
        0x54408b,
        -width * 0.14,
        -width * 0.58,
        brim + height * 0.79,
        width * 1.7,
        width * 1.58,
        height * 1.62,
        "cone",
        0,
        0.2,
      );
      b(
        0xffa32b,
        0,
        -width * 0.58,
        brim + height * 0.24,
        width * 1.53,
        width * 1.41,
        height * 0.19,
        "round",
      );
      b(0xffdb66, 0, width * 0.24, brim + height * 0.28, 10, 7, 10, "rock");
      b(
        0x6756aa,
        -width * 0.18,
        -width * 0.58,
        brim + height * 1.63,
        width * 0.55,
        width * 0.42,
        height * 0.58,
        "cone",
        0,
        -1.15,
      );
    }
    // Readable silhouettes even when the weapon is hidden by a turret.
    if (p.skin === RANGER) {
      face(0x225843, 0, 0.65, 0.47, 2.14, 0.88, 1.33);
      face(0xffd166, -0.69, 1.06, 0.45, 0.43, 0.48, 0.96, "cone");
    } else if (p.skin === BERSERKER) {
      for (const side of [-1, 1])
        face(0xffdda3, side * 0.84, 0.72, 0.3, 0.64, 0.85, 1.21, "cone");
      face(0x833636, 0, 0.91, 0.25, 0.58, 1.1, 1.14, "cone");
    } else if (p.skin === WARDEN) {
      b(
        0x334970,
        0,
        -7,
        mid + height * 0.74,
        width * 2.14,
        width * 1.9,
        14,
        "round",
      );
      b(brass, 0, -4, mid + height * 0.96, 9, width * 1.94, 16, "panel");
    } else if (p.skin === DRUID) {
      for (const side of [-1, 1]) {
        b(
          0x775034,
          side * width * 0.64,
          -10,
          mid + height * 0.96,
          6,
          7,
          31,
          "panel",
          0,
          -side * 0.34,
        );
        face(0x357643, side * 0.45, 0.68, 0.6, 0.99, 0.69, 0.43);
      }
      face(0xffdf77, 0, 0.7, 0.87, 0.56, 0.51, 0.51);
    } else if (p.skin === TEMPEST) {
      for (const side of [-1, 0, 1])
        face(
          side ? 0x4b378b : 0x99ffff,
          side * 0.63,
          0.84,
          0.41,
          0.69,
          0.76,
          side ? 1.1 : 1.52,
          "cone",
        );
    }
    this.yaw = aim;
    if (p.vehicleKind === "tank") return;
    if (p.weaponIndex === WINGMEN) {
      const b = this.part.bind(this);
      for (const side of [-1, 1]) {
        const theta = time * 0.0024;
        const x = side * 62 * Math.cos(theta - aim),
          y = side * 62 * Math.sin(theta - aim);
        b(steel, x, y, 50, 29, 20, 14, "rock");
        b(0xd8dfe5, x - 3, y, 56, 17, 11, 6, "panel");
        b(0x1c3846, x + 9, y, 48, 14, 10, 10, "round");
        b(0xf49a41, x - 13, y, 51, 5, 10, 6);
        for (const side of [-1, 1]) {
          b(0x303e44, x, y + side * 11, 51, 5, 12, 4);
          b(steel, x, y + side * 14, 55, 27, 27, 4, "ring");
        }
        b(0x52efff, x + 10, y, 50, 11, 10, 9, "ball");
        for (const rotor of [-1, 1]) {
          b(rubber, x, y + rotor * 14, 53, 10, 10, 6, "round");
          b(
            0xa7ecff,
            x,
            y + rotor * 14,
            58,
            28,
            4,
            2,
            "panel",
            time * 0.03 * rotor,
          );
        }
      }
      b(steel, 29, 0, mid, 22, 16, 10);
      return;
    }
    if (p.swing) {
      const b = this.part.bind(this);
      const { weapon, angle, reach, back, width: r } = p.swing;
      const axe = [HEW, BLOOD_RITE, BREACH, EXECUTE].includes(weapon);
      const hammer = weapon === MAUL || weapon === PIN;
      const draw = (a: number, len: number) => {
        if (len <= 22) return;
        this.yaw = a;
        const z = 30,
          l = len - 22,
          center = 22 + l / 2;
        b(0xffdbad, 22, 0, z, 14, 14, 15, "ball");
        if (weapon === VINE) {
          b(0x458639, center, 0, z, l, r * 2, 7, "panel");
          for (let j = 30; j < len; j += 18)
            b(0xbdea63, j, 0, z + 4, 10, 6, 5, "rock", j);
          b(0x94d746, len, 0, z, 2 * r, 2 * r, 10, "ball");
        } else if (axe || hammer || weapon === AEGIS) {
          b(0x683d24, center, 0, z, l, 8, 9, "panel");
          for (let k = 34; k < Math.min(64, len); k += 6)
            b(0xaa7846, k, 0, z, 3, 9, 10, "panel", 0.2);
          b(0x423838, len - 12, 0, z, 12, 11, 11, "panel");
          b(brass, 30, 0, z, 7, 11, 11, "round");
          if (axe) {
            for (const side of [-1, 1]) {
              b(
                0x5d4245,
                len - 4,
                side * r * 0.52,
                z,
                2 * r,
                1.12 * r,
                12,
                "rock",
                side * 0.29,
              );
              b(
                weapon === BLOOD_RITE ? 0xff6840 : 0xfff2df,
                len - 2,
                side * r,
                z + 1,
                2 * r,
                5,
                9,
                "panel",
                side * 0.23,
              );
            }
          } else if (hammer) {
            b(0x455975, len, 0, z, 2 * r, 2 * r, 22, "panel");
            for (const side of [-1, 1])
              b(0xbecfe2, len, side * (r - 2), z, 2 * r, 5, 24, "panel");
            b(brass, len, 0, z + 12, 2 * r, 6, 3);
            b(brass, len, 0, z + 12, 6, 2 * r, 3);
          } else {
            b(0x42659f, len, 0, z, 2 * r, 2 * r, 34, "round");
            b(brass, len, 0, z + 18, 2 * r, 6, 4);
            b(brass, len, 0, z + 18, 6, 2 * r, 4);
          }
        } else {
          b(0x312347, 28, 0, z, 15, 9, 9, "panel");
          b(brass, 34, 0, z, 5, 23, 9, "panel");
          if (len > 34) {
            b(0x92c9e3, (len + 34) / 2, 0, z, len - 34, 2 * r, 6, "panel");
            b(0xffffff, (len + 34) / 2, -r + 1, z + 3, len - 34, 3, 2, "panel");
            b(0xf8ffff, len, 0, z, 2 * r, 2 * r, 6, "rock");
          }
        }
      };
      draw(angle, reach);
      draw(angle + Math.PI, back);
      return;
    }
    if (p.skin >= RANGER && p.skin <= TEMPEST) {
      const active = p.state === "attack",
        reach = active ? 49 : 35;
      const tint = getWeapon(p.weaponIndex).projectileColor;
      if (p.skin === RANGER) {
        for (const side of [-1, 1]) {
          b(
            0x774b2a,
            reach - 6,
            side * 15,
            mid,
            6,
            34,
            6,
            "panel",
            side * 0.42,
          );
          b(
            0xffe5af,
            reach - 16,
            side * 15,
            mid,
            2,
            31,
            2,
            "panel",
            -side * 0.16,
          );
        }
        b(tint, reach, 0, mid + 2, 46, 3, 3, "panel");
        b(0xfff7c2, reach + 21, 0, mid + 2, 10, 9, 5, "rock");
      } else if (p.skin === BERSERKER) {
        b(0x743420, reach - 7, 9, mid, 54, 6, 7, "panel");
        for (const s of [-1, 1])
          b(
            p.health < p.maxHealth / 2 ? 0xff4433 : 0xd6c2af,
            reach + 12,
            9 + s * 10,
            mid,
            23,
            17,
            10,
            "rock",
            s * 0.3,
          );
      } else if (p.skin === WARDEN) {
        b(0x89562d, reach - 8, 15, mid, 43, 6, 6, "panel");
        b(steel, reach + 9, 15, mid, 17, 29, 19, "panel");
        b(brass, reach + 9, 15, mid + 9, 10, 24, 4);
        b(
          p.shield ? 0x76ceff : 0x364868,
          27,
          -17,
          mid,
          9,
          29,
          37,
          "panel",
          -0.38,
        );
        b(brass, 32, -18, mid, 6, 13, 13, "rock");
      } else {
        b(
          p.skin === DRUID ? 0x754127 : 0x373052,
          reach - 10,
          9,
          mid,
          45,
          6,
          7,
          "panel",
          0,
          0.38,
        );
        for (const side of [-1, 1])
          b(
            p.skin === DRUID ? 0x39974f : 0x6647ad,
            reach + 9,
            9 + side * 9,
            mid + 9,
            25,
            8,
            8,
            "panel",
            side * 0.5,
          );
        b(
          tint,
          reach + 14,
          9,
          mid + 13,
          16,
          16,
          active ? 25 : 18,
          p.skin === DRUID ? "ball" : "rock",
          time * 0.005,
        );
      }
      return;
    }
    if (p.skin === FIRE_MAGE) {
      const glow = getWeapon(p.weaponIndex).projectileColor;
      const reach = p.state === "attack" ? 47 : 42;
      b(0x804729, reach - 17, 10, mid + 1, 42, 6, 6, "panel", 0, 0.3);
      b(0xf5bb43, reach, 10, mid + 7, 9, 13, 13, "panel");
      b(glow, reach + 8, 10, mid + 10, 18, 16, 21, "rock");
      b(0xfff6ad, reach + 10, 10, mid + 16, 8, 8, 10, "ball");
      return;
    }
    if (p.skin === NINJA) {
      if (p.state === "block" && !p.vehicleKind && p.weaponIndex !== SHURIKEN) {
        for (const side of [-1, 1]) {
          b(0xe5fdff, 29, side * 9, mid + 2, 6, 54, 6, "panel", side * 0.58);
          b(0xf3b43a, 19, side * 29, mid, 10, 12, 9, "panel");
        }
        for (let i = -4; i <= 4; i++) {
          const a = (i * Math.PI) / 12;
          b(
            0x72edff,
            44 * Math.cos(a),
            44 * Math.sin(a),
            mid,
            3,
            11,
            4,
            "panel",
            a,
          );
        }
        return;
      }
      const attacking = p.state === "attack";
      const tint = getWeapon(p.weaponIndex).projectileColor;
      if (p.weaponIndex === SHURIKEN) {
        this.yaw += attacking ? time * 0.024 : 0;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          b(
            tint,
            32 + 7 * Math.cos(a),
            12 + 7 * Math.sin(a),
            mid,
            17,
            6,
            4,
            "panel",
            a + 0.42,
          );
        }
        b(0x212445, 32, 12, mid + 2, 9, 9, 5, "round");
      } else if (p.weaponIndex === SHADOW_THRUST) {
        const x = attacking ? 49 : 27;
        b(0x372747, x, 10, mid, 25, 7, 7, "panel");
        b(brass, x + 10, 10, mid, 5, 17, 8);
        b(tint, x + 31, 10, mid, 40, 9, 5, "panel");
        b(0xfffaff, x + 36, 8, mid + 3, 33, 3, 2, "panel");
      } else if (p.weaponIndex === WHIRLWIND) {
        for (const side of [-1, 1]) {
          b(0x302843, 0, side * 31, mid, 27, 7, 6, "panel");
          b(tint, side * 17, side * 37, mid, 28, 8, 5, "panel", 0.52);
          b(0xf4fffa, side * 27, side * 38, mid + 2, 17, 4, 4, "panel", -0.45);
        }
      }
      return;
    }
    const w = p.weaponIndex,
      l = [0, 42, 22, 45, 61, 51, 32][w];
    const z = mid + 3,
      y = 9,
      x = radius * 0.78 - (p.state === "attack" ? 3 : 0);
    b(0x272c29, x + l / 2, y, z, l, 7, 8, "panel");
    b(0x474944, x + 7, y, z + 3, 18, 10, 7, "panel");
    b(0x171e1d, x + l - 1, y, z, 7, 9, 10, "panel");
    if (w !== 5) {
      b(0x2a322e, x + 7, y, z - 6, 8, 8, 17, "panel", 0, -0.22);
      if (w !== 2)
        b(w === 1 ? 0x8e5630 : steel, x - 6, y, z, 22, 11, 13, "panel");
      if (w === 3 || w === 4) {
        for (let j = 0; j < 5; j++)
          b(0x75817c, x + 14 + j * 4, y, z + 5, 2, 9, 2);
      }
      b(0x111517, x + l + 3, y, z, 2, 6, 6, "panel");
    }
    if (w === 4) {
      b(0x171b1b, x + 16, y, z + 9, 23, 8, 8, "panel");
      b(0x608697, x + 28, y, z + 9, 3, 6, 6);
    }
    if (w === 1) {
      b(0x784527, x + 17, y, z, 19, 12, 9, "panel");
      b(steel, x + 32, y + 5, z, 19, 5, 6);
    }
    if (w === 3) b(rubber, x + 16, y, z - 4, 11, 14, 17, "panel");
    if (w === 6) b(olive, x + 19, y, z, 23, 16, 17, "panel");
    if (w === 5) {
      b(brass, x + 7, y, z, 4, 17, 14);
      b(0xe0e3e5, x + 30, y, z + 1, 43, 7, 8);
    }
    if (p.state === "attack" && w !== 5)
      b(0xffb338, x + 6 + l, y, z, 18, 11, 12, "rock", time);
    if (p.state === "block") b(0x687f85, 32, 0, 30, 7, 53, 50, "panel");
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
        this.building(h, pos, me?.z ?? 0, s.searchedHouses.includes(h.id));
    const b = this.part.bind(this);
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
      if (v.equipment) this.rig(v, gunAim, s.serverTime);
      else this.vehicle(v, gunAim, time);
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
      this.slime(p, local, time);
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
      this.at(point.x, point.y, Math.atan2(v.vy, v.vx), point.z + 32, 0);
      const weapon = getWeapon(v.weaponIndex);
      if (v.weaponIndex >= LONG_BOW && v.weaponIndex <= VAULT_BOW) {
        b(0xffde98, 0, 0, 0, 42, 3, 3, "panel");
        b(weapon.projectileColor, 20, 0, 0, 13, 9, 7, "rock");
        for (const s of [-1, 1])
          b(0x54bf71, -17, s * 3, 0, 12, 4, 3, "panel", s * 0.4);
      } else if (v.weaponIndex === HURL_AXE) {
        this.yaw += time * 0.026;
        b(0x794931, 0, 0, 0, 35, 6, 7, "panel");
        b(0xffaf85, 14, 0, 0, 14, 26, 9, "rock");
      } else if (v.weaponIndex === THORN || v.weaponIndex === SPARK) {
        b(weapon.projectileColor, 0, 0, 0, 26, 14, 13, "rock", time * 0.012);
        b(0xfff9de, 0, 0, 5, 12, 8, 6, "ball");
      } else if (v.weaponIndex === SHURIKEN || v.weaponIndex === RECALL) {
        this.yaw += time * 0.028;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          b(
            weapon.projectileColor,
            7 * Math.cos(a),
            7 * Math.sin(a),
            0,
            16,
            6,
            4,
            "panel",
            a + 0.45,
          );
        }
        b(0x302843, 0, 0, 2, 8, 8, 4, "round");
      } else if (weapon.manaCost) {
        const size = v.weaponIndex === FIREBALL ? 28 : 14;
        b(
          weapon.projectileColor,
          -size * 0.72,
          0,
          0,
          size * 2,
          size * 0.62,
          size * 0.62,
          "ball",
        );
        b(weapon.projectileColor, 0, 0, 0, size, size, size, "ball");
        b(
          v.weaponIndex === MAGIC_MISSILE ? 0xc9faff : 0xffe980,
          size * 0.18,
          0,
          size * 0.26,
          size * 0.8,
          size * 0.8,
          size * 0.8,
          "ball",
        );
      } else b(weapon.projectileColor, 0, 0, 0, 26, 6, 6, "ball");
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
          this.yaw = v.aim + i * 0.785;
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
          this.yaw = i * 1.05;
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
    for (const v of s.strikes) {
      const t = Math.min(1, Math.max(0, (time - v.start) / (v.due - v.start)));
      const end = landingHeight(map, v.target);
      this.at(v.target.x, v.target.y, 0, end, 0);
      if (v.kind === 8) {
        const drop = 620 * (1 - t * t);
        b(0xff5a16, 0, 0, drop + 48, 94, 94, 94, "ball");
        b(0xffda66, 0, 0, drop + 83, 75, 75, 92, "ball");
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + time * 0.004;
          b(
            0xff973c,
            37 * Math.cos(a),
            37 * Math.sin(a),
            drop + 90 + i * 6,
            19,
            19,
            120,
            "cone",
          );
        }
        b(0xff4731, 0, 0, 4, 310, 310, 12, "ring");
        b(0xffd340, 0, 0, 6, 310 * (1 - t), 310 * (1 - t), 12, "ring");
        continue;
      }
      if (v.kind === 7) {
        b(0x454445, 0, 0, 6, 31, 31, 11, "round");
        b(t < 0.05 ? brass : 0xf3493b, 0, 0, 14, 12, 12, 7, "ball");
        b(0xeaa354, 0, 0, 3, 170, 170, 7, "ring");
        continue;
      }
      b(0xff5437, 0, 0, 8, 310, 310, 95, "ring");
      if (v.kind === 2 || v.kind === 3 || v.kind === 5 || v.kind === 6)
        continue;
      const start = landingHeight(map, v.origin) + 32;
      const x = (v.origin.x - v.target.x) * (1 - t),
        y = (v.origin.y - v.target.y) * (1 - t);
      const z =
        (start - end) * (1 - t) +
        4 * arcHeight(map, v.origin, v.target) * t * (1 - t);
      if (v.kind === 4) {
        b(0xf79751, x, y, z, 32, 32, 32, "ball");
        b(0xffe5a8, x, y, z + 7, 23, 23, 23, "ball");
      } else b(steel, x, y, z, 18, 18, 18, "ball");
    }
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
