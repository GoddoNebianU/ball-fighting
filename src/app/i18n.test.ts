import { test, expect } from "bun:test";
import { preferredLanguage } from "./i18n";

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
