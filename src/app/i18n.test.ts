import { test, expect } from "bun:test";
import { combatName, localizedPlayerName, preferredLanguage } from "./i18n";
import { lobby } from "./messages/lobby";
import { combat } from "./messages/combat";
import { characters } from "./messages/characters";
import { shop } from "./messages/shop";
import { common } from "./messages/common";

test("Chinese language tags default to Chinese", () => {
  for (const tag of ["zh", "zh-CN", "zh-Hant-TW", "ZH-hk", "zh_SG"]) {
    expect(preferredLanguage(tag)).toBe("zh");
  }
});

test("other languages and missing preferences default to English", () => {
  for (const tag of ["en", "fr-CA", "ja-JP", "en-ZH", "zho", "", undefined]) {
    expect(preferredLanguage(tag)).toBe("en");
  }
});

test("catalogs have unique keys and matching interpolation parameters", () => {
  const seen = new Set<string>();
  const params = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? [];
  for (const catalog of [common, lobby, combat, characters, shop]) {
    for (const [key, [en, zh]] of Object.entries(catalog)) {
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(params(en), key).toEqual(params(zh));
    }
  }
});

test("lobby, page and installed game use the same title", async () => {
  for (const [i, file] of [
    "game.webmanifest",
    "game-zh.webmanifest",
  ].entries()) {
    const name = common["meta.title"][i];
    expect(lobby["lobby.titleTop"][i] + lobby["lobby.titleBottom"][i]).toBe(
      name,
    );
    const manifest = await Bun.file(
      new URL("../../public/" + file, import.meta.url),
    ).json();
    expect(manifest.name).toBe(name);
    expect(manifest.short_name).toBe(name);
    expect(manifest.start_url).toBe("./");
  }
});

test("combat names leave difficulty in the full roster", () => {
  for (const name of ["AI 2·困难", "AI 2·Hard"]) {
    expect(combatName(name)).toBe("AI 2");
    expect(localizedPlayerName(name)).toContain(" · ");
  }
  expect(combatName("Alan")).toBe("Alan");
});
