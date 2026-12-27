import { ARENA } from "@shared/sim/config";
import * as T from "three";
import { elevation } from "@shared/sim/terrain";
import type { GameMap } from "@shared/sim/types";

// A wrapping noise atlas. Each channel represents a different scale for landscape patches and ripples.
export function noiseAtlas() {
  const n = 512,
    data = new Uint8Array(n * n * 4);
  let seed = 218;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const field = Float32Array.from({ length: n * n }, random);
  function noise(x: number, y: number, size: number) {
    const i = Math.floor(x),
      j = Math.floor(y);
    const at = (a: number, b: number) => field[(a % size) + (b % size) * n];
    const u = x - i,
      v = y - j;
    return (
      (1 - v) * ((1 - u) * at(i, j) + u * at(i + 1, j)) +
      v * ((1 - u) * at(i, j + 1) + u * at(i + 1, j + 1))
    );
  }
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) / n,
      y = Math.floor(i / n) / n;
    data[i * 4] = field[i] * 255;
    data[i * 4 + 1] =
      255 *
      (noise(x * 12, y * 12, 12) * 0.46 +
        noise(x * 31, y * 31, 31) * 0.31 +
        noise(x * 127, y * 127, 127) * 0.23);
    data[i * 4 + 2] =
      255 *
      (noise(x * 4, y * 4, 4) * 0.54 +
        noise(x * 9, y * 9, 9) * 0.28 +
        noise(x * 40, y * 40, 40) * 0.18);
    data[i * 4 + 3] = 255;
  }
  const t = new T.DataTexture(data, n, n);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

type Finish = "glass" | "ground" | "road" | "water" | "stone" | "jelly";
export function finish(
  kind: Finish,
  atlas: T.Texture,
  clock: { value: number },
) {
  const m = new T.MeshStandardMaterial({
    roughness: kind === "jelly" ? 0.28 : kind === "glass" ? 0.34 : 0.93,
  });
  m.customProgramCacheKey = () => kind;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.halfArena = {
      value: new T.Vector2(ARENA.width / 2, ARENA.height / 2),
    };
    shader.uniforms.grainMap = { value: atlas };
    shader.uniforms.surfaceTime = clock;
    shader.vertexShader =
      "varying vec3 worldPos;varying vec3 localPos;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `
 localPos=position;
 #ifdef USE_INSTANCING
 worldPos=(instanceMatrix*vec4(transformed,1.)).xyz;
 #else
 worldPos=transformed;
 #endif

 #include <project_vertex>`,
      );
    const code: Record<Finish, string> = {
      ground: `
 float incline=1.-abs(normalize(cross(dFdx(worldPos),dFdy(worldPos))).y);
 float ridge=smoothstep(55.,260.,worldPos.y);
 float patches=smoothstep(.20,.80,largeNoise*.65+grain.g*.35);
 vec3 meadow=mix(vec3(.12,.26,.14),vec3(.42,.52,.23),patches);
 vec3 rock=mix(vec3(.38,.41,.32),vec3(.57,.55,.45),ridge);
 diffuseColor.rgb=mix(meadow,rock,max(smoothstep(.08,.19,incline),ridge*.65));
 diffuseColor.rgb*=1.+.35*(grain.g-.5)+.19*(grain.r-.5);
 vec2 margin=halfArena-abs(worldPos.xz);
 float bank=min(min(margin.x,margin.y),abs(worldPos.x)-280.);
 float shore=1.-smoothstep(12.,27.+grain.g*48.,bank);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.81,.69,.49),shore);
 `,
      glass: `
 float sky=smoothstep(-.5,.5,localPos.y);
 diffuseColor.rgb*=.58+.62*sky;
 diffuseColor.rgb+=vec3(.11,.14,.16)*smoothstep(.54,.69,grain.g+localPos.y*.24);
 `,
      road: `
 // Segment-local lateral distance keeps wear aligned on both road axes.
 float lateral=abs(localPos.z)*178.;
 float track=1.-smoothstep(2.,11.,abs(abs(lateral-42.)-15.));
 diffuseColor.rgb*=.81-.18*track+.32*(grain.g-.5)+.33*(grain.r-.5);
 diffuseColor.rgb+=vec3(.055,.048,.036)*smoothstep(71.,89.,lateral);
 `,
      stone: `
 diffuseColor.rgb*=1.+.19*(grain.r-.5)+.23*(grain.g-.5);
 `,
      water: `
 vec2 drift=vec2(surfaceTime*.027,surfaceTime*.011);
 float wave=texture2D(grainMap,worldPos.xz/vec2(435.,119.)+drift).g;
 float ripple=texture2D(grainMap,worldPos.xz/vec2(158.,49.)-drift).g;
 diffuseColor.rgb*=.76+.42*wave+.33*(largeNoise-.5);
 diffuseColor.rgb+=vec3(.25,.27,.28)*smoothstep(.56,.76,wave*.52+ripple*.48);
 diffuseColor.rgb+=vec3(.07,.09,.07)*smoothstep(180.,280.,abs(worldPos.x));
 vec2 outside=abs(worldPos.xz)-halfArena;
 float coast=max(max(outside.x,outside.y),280.-abs(worldPos.x));
 float foam=1.-smoothstep(1.,4.+wave*14.,coast);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.7,.85,.84),foam*.78);
 `,
      jelly: "",
    };
    shader.fragmentShader =
      "uniform vec2 halfArena;uniform sampler2D grainMap;uniform float surfaceTime;varying vec3 worldPos;varying vec3 localPos;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
 #include <color_fragment>
 vec2 coords=worldPos.xz+worldPos.y*vec2(.38,.91);
 vec3 grain=texture2D(grainMap,coords/490.).rgb;
 float largeNoise=texture2D(grainMap,coords/1300.).b;
 ${code[kind]}`,
      );
    if (kind === "jelly")
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
 float rim=pow(1.-max(normal.z,0.),2.1);
 float reflection=smoothstep(.958,.99,dot(normal,normalize(vec3(-.45,.6,.75))));
 outgoingLight+=diffuseColor.rgb*(.12+rim*.66)+vec3(.39,.54,.62)*rim+vec3(.95,.98,1.)*reflection*.54;
 #include <opaque_fragment>`,
      );
  };
  return m;
}

// Split each bank into tiles so the camera can cull the far shore.
export function makeLand(map: GameMap, material: T.Material) {
  const land = new T.Group();
  const holes = map.obstacles.filter(
    (o) => o.kind === "lake" || o.kind === "sea",
  );
  for (const x of [-525, 525])
    for (const y of [-510, 510]) holes.push({ x, y, width: 130, height: 420 });
  const cuts = (start: number, end: number, axis: "x" | "y") => {
    const set = new Set([start, end]);
    for (let i = start + 32; i < end; i += 32) set.add(i);
    for (const o of holes)
      for (const s of [-1, 1]) {
        const a = o[axis] + (s * (axis === "x" ? o.width : o.height)) / 2;
        if (a > start && a < end) set.add(a);
      }
    return [...set].sort((a, b) => a - b);
  };
  for (let left = -map.width / 2; left < map.width / 2; left += map.width / 3)
    for (
      let top = -map.height / 2;
      top < map.height / 2;
      top += map.height / 2
    ) {
      const xs = cuts(left, left + map.width / 3, "x"),
        ys = cuts(top, top + map.height / 2, "y"),
        w = xs.length;
      const vertices = [],
        indices = [];
      for (const y of ys)
        for (const x of xs) vertices.push(x, elevation(x, y), y);
      for (let j = 0; j < ys.length - 1; j++)
        for (let i = 0; i < w - 1; i++) {
          const x = (xs[i] + xs[i + 1]) / 2,
            y = (ys[j] + ys[j + 1]) / 2;
          if (
            Math.abs(x) < 280 ||
            holes.some(
              (o) =>
                Math.abs(x - o.x) < o.width / 2 &&
                Math.abs(y - o.y) < o.height / 2,
            )
          )
            continue;
          const a = j * w + i;
          indices.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        }
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new T.Mesh(geo, material);
      mesh.receiveShadow = true;
      land.add(mesh);
    }
  return land;
}

export function slimeGeometry() {
  const g = new T.SphereGeometry(0.5, 36, 24);
  const a = g.getAttribute("position");
  for (let i = 0; i < a.count; i++) {
    const y = a.getY(i),
      wide = 1 - 0.22 * y;
    a.setXYZ(i, a.getX(i) * wide, Math.max(-0.42, y), a.getZ(i) * wide);
  }
  g.computeVertexNormals();
  return g;
}

export function boulderGeometry() {
  const g = new T.IcosahedronGeometry(0.52, 1);
  const points = g.getAttribute("position");
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i),
      y = points.getY(i),
      z = points.getZ(i);
    const scale = 1 + 0.14 * Math.sin(14 * x + 9 * z + 5 * y);
    points.setXYZ(
      i,
      x * scale,
      Math.min(0.38, y * scale) + 0.14 * x,
      z * scale,
    );
  }
  g.computeVertexNormals();
  return g;
}
