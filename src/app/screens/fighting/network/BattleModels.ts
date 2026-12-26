import * as T from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

type Model = "pine" | "rock" | "outpost" | "runner" | "cop";
type Actor = {
  object: T.Object3D;
  mixer?: T.AnimationMixer;
  action?: T.AnimationAction;
};
type Pool = { asset: GLTF; actors: Actor[]; used: number; scale: number };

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
    this.loader.load(
      import.meta.env.BASE_URL + "models/" + name + ".glb",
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
              : (name === "pine" ? 165 : 82) / size.y;
        this.pools.set(name, { asset, scale, actors: [], used: 0 });
        this.invalidate();
      },
      undefined,
      () => console.warn("Using fallback model", name),
    );
  }
  begin(dynamic: boolean) {
    if (dynamic) {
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
  ) {
    const pool = this.pools.get(name);
    if (!pool) return false;
    const { actors, asset, scale } = pool;
    const index = pool.used++;
    let actor = actors[index];
    if (!actor) {
      const object = asset.animations.length
        ? clone(asset.scene)
        : asset.scene.clone();
      this.scene.add(object);
      actor = {
        object,
        mixer: asset.animations.length
          ? new T.AnimationMixer(object)
          : undefined,
      };
      actors.push(actor);
    }
    const { object, mixer } = actor;
    object.visible = true;
    object.position.set(x, z, y);
    object.rotation.y = Math.PI / 2 - yaw;
    object.scale.setScalar(scale);
    if (mixer) {
      const clip = asset.animations.find(
        (a) => a.name === (attack ? "Zombie Attack" : "Zombie Shamble"),
      )!;
      const action = mixer.clipAction(clip);
      if (action !== actor.action) {
        actor.action?.fadeOut(0.14);
        action.reset().fadeIn(0.14).play();
        action.time = (index * 0.37) % clip.duration;
        actor.action = action;
      }
      mixer.update(dt * 1.35);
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
