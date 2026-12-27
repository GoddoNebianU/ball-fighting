import type { zombieRole } from "@shared/sim/zombies";
import * as T from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

type Model = "pine" | "rock" | "outpost" | ReturnType<typeof zombieRole>;
type Actor = {
  id?: string;
  remainingStride: number;
  object: T.Object3D;
  mixer?: T.AnimationMixer;
  action?: T.AnimationAction;
};
type Pool = {
  asset: GLTF;
  actors: Actor[];
  used: number;
  scale: number;
  clips: ReturnType<typeof zombieClips>;
};

export function zombieClips(animations: T.AnimationClip[]) {
  // Older cop and runner assets used Shamble for the pursuit cycle.
  const pursuit =
    animations.find((clip) => clip.name === "Zombie Pursuit") ??
    animations.find((clip) => clip.name === "Zombie Shamble");
  const attack = animations.find((clip) => clip.name === "Zombie Attack");
  return { pursuit, attack: attack ?? pursuit };
}

function release(root: T.Object3D) {
  root.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    node.geometry.dispose();
    for (const material of [node.material].flat()) {
      material.map?.dispose();
      material.dispose();
    }
  });
}

// Each scene owns its loaded meshes. Copies share geometry and textures,
// while animated characters need independent skeletons and clocks.
export class BattleModels {
  private readonly loader = new GLTFLoader();
  private readonly pools = new Map<Model, Pool>();
  private readonly requested = new Set<Model>();
  private disposed = false;
  constructor(
    private scene: T.Scene,
    private invalidate: () => void,
  ) {
    this.load("pine");
    this.load("rock");
  }
  private load(name: Model) {
    if (this.requested.has(name)) return;
    this.requested.add(name);
    const version = name === "cop" || name === "runner" ? "?v=2" : "";
    this.loader.load(
      import.meta.env.BASE_URL + "models/" + name + ".glb" + version,
      (asset) => {
        if (this.disposed) {
          release(asset.scene);
          return;
        }
        asset.scene.traverse((node) => {
          if (node instanceof T.Mesh)
            node.castShadow = node.receiveShadow = true;
        });
        const size = new T.Box3()
          .setFromObject(asset.scene)
          .getSize(new T.Vector3());
        const scale =
          name === "rock"
            ? 96 / Math.max(size.x, size.z)
            : name === "outpost"
              ? 125 / Math.max(size.x, size.z)
              : (name === "pine" ? 165 : name === "brute" ? 113 : 94) / size.y;
        this.pools.set(name, {
          asset,
          scale,
          actors: [],
          used: 0,
          clips: zombieClips(asset.animations),
        });
        this.invalidate();
      },
      undefined,
      () => console.warn("Using fallback model", name),
    );
  }
  begin(dynamic: boolean) {
    if (dynamic) {
      this.load("red_hoodie");
      this.load("cop");
      this.load("runner");
      this.load("outpost");
    }
    for (const [name, pool] of this.pools) {
      if (name === "pine" || name === "rock") continue;
      this.reset(pool);
    }
  }
  resetTerrain() {
    for (const name of ["pine", "rock"] as const) {
      const pool = this.pools.get(name);
      if (pool) this.reset(pool);
    }
  }
  private reset(pool: Pool) {
    for (let i = 0; i < pool.used; i++) pool.actors[i].object.visible = false;
    pool.used = 0;
  }
  place(
    name: Model,
    x: number,
    y: number,
    z: number,
    yaw: number,
    dt = 0,
    attack = false,
    id?: string,
  ) {
    const pool = this.pools.get(name);
    if (!pool) {
      this.load(name);
      return false;
    }
    const { actors, asset, scale } = pool;
    const index = pool.used++;
    if (id && actors[index]?.id !== id) {
      const slot = actors.findIndex((a, i) => i > index && a.id === id);
      if (slot >= 0)
        [actors[index], actors[slot]] = [actors[slot], actors[index]];
    }
    let actor = actors[index];
    if (!actor) {
      const object = asset.animations.length
        ? clone(asset.scene)
        : asset.scene.clone();
      this.scene.add(object);
      actor = {
        remainingStride: 0,
        object,
        mixer: asset.animations.length
          ? new T.AnimationMixer(object)
          : undefined,
      };
      actors.push(actor);
    }
    const { object, mixer } = actor;
    const fresh = actor.id !== id;
    const travel = fresh
      ? 0
      : Math.hypot(x - object.position.x, y - object.position.z);
    if (fresh) {
      mixer?.stopAllAction();
      actor.action = undefined;
      actor.id = id;
    }
    object.visible = true;
    object.position.set(x, z, y);
    const heading = Math.PI / 2 - yaw;
    const turn = heading - object.rotation.y;
    object.rotation.y =
      !id || fresh
        ? heading
        : object.rotation.y +
          Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-18 * dt));
    object.scale.setScalar(scale);
    if (mixer) {
      const clip = attack ? pool.clips.attack : pool.clips.pursuit;
      if (!clip) {
        actor.action?.stop();
        actor.action = undefined;
        return true;
      }
      const action = mixer.clipAction(clip);
      if (action !== actor.action) {
        actor.action?.fadeOut(0.14);
        action.reset().play();
        if (actor.action) action.fadeIn(0.14);
        action.time = attack ? 0 : (index * 0.37) % clip.duration;
        actor.action = action;
      }
      // Two planted steps per cycle. Cap knockback so it cannot spin the gait.
      const stride = name === "brute" ? 108 : 90;
      // Spread each network step across frames, even when rendering at 120 Hz.
      actor.remainingStride =
        fresh || attack
          ? 0
          : Math.min(stride / 2, actor.remainingStride + travel);
      const advance = actor.remainingStride * (1 - Math.exp(-24 * dt));
      actor.remainingStride -= advance;
      action.timeScale = attack
        ? 1.6
        : dt > 0
          ? Math.min(6, (advance * clip.duration) / (stride * dt))
          : 0;
      mixer.update(dt);
    }
    return true;
  }
  dispose() {
    this.disposed = true;
    for (const { asset, actors } of this.pools.values()) {
      for (const { object, mixer } of actors) {
        mixer?.stopAllAction();
        object.traverse((node) => {
          if (node instanceof T.SkinnedMesh) node.skeleton.dispose();
        });
        object.removeFromParent();
      }
      release(asset.scene);
    }
    this.pools.clear();
  }
}
