import { test, expect } from "bun:test";
import { preferredLanguage } from "./i18n";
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
