import { expect, spyOn, test } from "bun:test";
import * as T from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { BattleModels, zombieClips } from "./BattleModels";

test("prefer pursuit but accept the cached cop and runner walk cycle", () => {
  const old = new T.AnimationClip("Zombie Shamble", 1, []);
  const current = new T.AnimationClip("Zombie Pursuit", 1, []);
  const attack = new T.AnimationClip("Zombie Attack", 1, []);
  expect(zombieClips([old, attack]).pursuit).toBe(old);
  expect(zombieClips([old, current, attack]).pursuit).toBe(current);
  expect(zombieClips([old, attack]).attack).toBe(attack);
  expect(zombieClips([current]).attack).toBe(current);
});

test("missing clips never interrupt the battlefield render loop", () => {
  const load = spyOn(GLTFLoader.prototype, "load").mockImplementation(
    (url, done) => {
      const scene = new T.Group();
      scene.add(new T.Mesh(new T.BoxGeometry()));
      const name = url.includes("cop.glb") ? "Zombie Attack" : "Unknown";
      done({ scene, animations: [new T.AnimationClip(name, 1, [])] } as GLTF);
    },
  );
  const models = new BattleModels(new T.Scene(), () => {});
  try {
    for (const attack of [false, true, false]) {
      models.begin(true);
      for (const role of ["cop", "runner"] as const) {
        expect(models.place(role, 0, 0, 0, 0, 1 / 60, attack, role)).toBe(true);
      }
    }
  } finally {
    load.mockRestore();
    models.dispose();
  }
});
