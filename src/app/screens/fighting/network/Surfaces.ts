import * as T from "three";
import { elevation } from "@shared/sim/terrain";
import type { GameMap } from "@shared/sim/types";

// A wrapping noise atlas. Each channel represents a different scale of wear.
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

type Finish = "ground" | "road" | "water" | "stone" | "jelly";
export function finish(
  kind: Finish,
  atlas: T.Texture,
  clock: { value: number },
) {
  const m = new T.MeshStandardMaterial({
    roughness: kind === "jelly" ? 0.19 : kind === "water" ? 0.29 : 0.84,
  });
  m.customProgramCacheKey = () => kind;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: atlas };
    shader.uniforms.surfaceTime = clock;
    shader.vertexShader =
      "varying vec3 worldPos;varying vec3 objectPos;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `
 #ifdef USE_INSTANCING
 worldPos=(instanceMatrix*vec4(transformed,1.)).xyz;
 #else
 worldPos=transformed;
 #endif
 objectPos=position;
 #include <project_vertex>`,
      );
    const code: Record<Finish, string> = {
      ground: `
 float incline=1.-abs(normalize(cross(dFdx(worldPos),dFdy(worldPos))).y);
 float exposed=smoothstep(.04,.24,incline+grain.g*.09);
 float ridge=smoothstep(45.,290.,worldPos.y);
 vec3 meadow=mix(vec3(.075,.098,.044),vec3(.295,.271,.134),smoothstep(.23,.8,grain.b*.56+largeNoise*.44));
 vec3 rock=mix(vec3(.067,.059,.048),vec3(.33,.30,.25),grain.g);
 diffuseColor.rgb=mix(meadow,rock,max(exposed,ridge*.76))*(.46+.54*grain.r+.50*grain.g);
 float shore=1.-smoothstep(280.,307.+grain.g*53.,abs(worldPos.x));
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.39,.32,.205)*(.65+grain.r*.6),shore);
 `,
      road: `
 float lane=abs(objectPos.z)*178.;
 float tire=1.-smoothstep(3.,11.,abs(abs(lane-41.)-14.));
 float edge=smoothstep(68.,89.,lane);
 float wear=grain.r*.47+grain.g*.48+largeNoise*.34+.33;
 diffuseColor.rgb*=wear*(1.-tire*.19);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.146,.106),edge*grain.b*.8);
 `,
      stone: `
 float weather=.58+.36*grain.r+.43*grain.g+.12*largeNoise;
 diffuseColor.rgb*=weather;
 `,
      water: `
 vec2 drift=vec2(surfaceTime*.027,surfaceTime*.011);
 float wave=texture2D(grainMap,worldPos.xz/vec2(435.,119.)+drift).g;
 float glint=texture2D(grainMap,worldPos.xz/vec2(257.,177.)-drift).g;
 diffuseColor.rgb*=.43+wave*glint*2.1+grain.b*.39;
 diffuseColor.rgb+=vec3(.52,.68,.73)*smoothstep(.72,.89,wave*.6+glint*.4);
 float shore=1.-smoothstep(268.,280.,abs(worldPos.x));
 if(abs(worldPos.x)<281.)diffuseColor.rgb+=vec3(.22,.29,.27)*smoothstep(.42,.83,wave)*(1.-shore);
 `,
      jelly: "",
    };
    shader.fragmentShader =
      "uniform sampler2D grainMap;uniform float surfaceTime;varying vec3 worldPos;varying vec3 objectPos;\n" +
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
 outgoingLight+=diffuseColor.rgb*(.16+rim*.87)+vec3(.39,.54,.62)*rim+vec3(.95,.98,1.)*reflection*.84;
 #include <opaque_fragment>`,
      );
  };
  return m;
}

// Tile the two banks separately. Water extends continuously below the three spans.
export function makeLand(map: GameMap, material: T.Material) {
  const land = new T.Group();
  const holes = map.obstacles.filter(
    (o) => o.kind === "lake" || o.kind === "sea",
  );
  for (const x of [-525, 525])
    for (const y of [-1180, 1180])
      holes.push({ x, y, width: 130, height: 420 });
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
  for (let left = -6000; left < 6000; left += 1200)
    for (let top = -3840; top < 3840; top += 960) {
      const xs = cuts(left, left + 1200, "x"),
        ys = cuts(top, top + 960, "y"),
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
