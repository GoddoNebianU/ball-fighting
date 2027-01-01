import { expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { WEAPONS } from "@shared/sim/weapons";
import { cueFor, SAMPLE_NAMES, TRACK_LUFS } from "./audioCatalog";

test("the playlist and effects reference exactly the bundled files", () => {
  const files = new Glob("**/*.{mp3,wav}").scanSync(
    resolve(import.meta.dir, "../../../public/audio"),
  );
  const expected = [
    ...Object.keys(TRACK_LUFS).map((track) => track + ".mp3"),
    ...Array.from(SAMPLE_NAMES, (name) => "sfx/" + name + ".wav"),
  ];
  expect([...files].sort()).toEqual(expected.sort());
});

test("weapon cues only override attack sounds", () => {
  const attacks = WEAPONS.map(({ kind, index }) =>
    cueFor(kind === "melee" ? "melee" : "shot", index),
  );
  expect(new Set(attacks.slice(1, 8).map(([sample]) => sample)).size).toBe(7);
  expect(cueFor("crash", 7)).toEqual(cueFor("crash"));
  expect(cueFor("shot", -1)).toEqual(cueFor("shot"));
});
