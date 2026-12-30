import { truncateText } from "./ui/text";
import { lobby } from "./messages/lobby";
import { combat } from "./messages/combat";
import { characters } from "./messages/characters";
import { shop } from "./messages/shop";
import { common } from "./messages/common";
/**
 * Tiny two-language dictionary for every user-facing string.
 *
 * An explicit choice overrides the preferred browser language and is
 * mirrored onto `document.documentElement.lang`, so both the UI and assistive
 * technology agree on the current language.
 */

const LANGUAGES = ["en", "zh"] as const;
export type Language = (typeof LANGUAGES)[number];

const STORAGE_KEY = "bf_language";

const messages = { ...lobby, ...combat, ...characters, ...shop, ...common };
export type TranslationKey = keyof typeof messages;

export type TranslateParams = Record<string, string | number>;

export function preferredLanguage(locale?: string): Language {
  return /^zh(?:-|_|$)/i.test(locale ?? "") ? "zh" : "en";
}

function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "zh") return stored;
  } catch {
    // Private browsing may block storage. Browser preferences still apply.
  }
  return preferredLanguage(
    globalThis.navigator?.languages?.[0] || globalThis.navigator?.language,
  );
}

class I18n {
  private current: Language = readStoredLanguage();
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.applyDocumentLanguage();
  }

  public get language(): Language {
    return this.current;
  }

  public t(key: TranslationKey, params?: TranslateParams): string {
    let text: string = messages[key]?.[this.current === "zh" ? 1 : 0] ?? key;
    if (params) {
      for (const [name, value] of Object.entries(params)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  }

  public setLanguage(language: Language): void {
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Persistence is best-effort; the live switch still applies.
    }
    if (language === this.current) return;
    this.current = language;
    this.applyDocumentLanguage();
    for (const listener of this.listeners) listener();
  }

  public onLanguageChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private applyDocumentLanguage(): void {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.lang = this.current === "zh" ? "zh-CN" : "en";
    document.title = this.t("meta.title");
    const manifest = document.querySelector<HTMLLinkElement>(
      'link[rel="manifest"]',
    );
    if (manifest) {
      const file =
        this.current === "zh" ? "game-zh.webmanifest" : "game.webmanifest";
      manifest.href = new URL(file, manifest.href).href;
    }
    const description = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    );
    if (description) description.content = this.t("meta.description");
    for (const tag of document.querySelectorAll<HTMLMetaElement>(
      'meta[property="og:title"], meta[property="og:image:alt"], meta[name="apple-mobile-web-app-title"]',
    ))
      tag.content = document.title;
    const preview = document.querySelector<HTMLMetaElement>(
      'meta[property="og:description"]',
    );
    if (preview) preview.content = this.t("meta.description");
    const app = document.getElementById("app");
    if (app) app.setAttribute("aria-label", this.t("meta.appLabel"));
    const summary = document.getElementById("bf-sr-summary");
    if (summary) summary.textContent = this.t("meta.srSummary");
  }
}

export const i18n = new I18n();

export function t(key: TranslationKey, params?: TranslateParams): string {
  return i18n.t(key, params);
}

export function weaponName(index: number): string {
  return t(`weapon.${clampWeaponIndex(index)}.name` as TranslationKey);
}

export function weaponShortName(index: number): string {
  return t(`weapon.${clampWeaponIndex(index)}.short` as TranslationKey);
}

export function aiDifficultyLabel(value: "easy" | "normal" | "hard"): string {
  return t(`ai.${value}` as TranslationKey);
}

const AI_NAME_PATTERN = /^AI (\d+)·(简单|普通|困难|Easy|Normal|Hard)$/;
const MONSTER_NAME_KEYS: Record<string, TranslationKey> = {
  丧尸: "monster.zombie",
  丧眼蛾: "monster.pallmoth",
  裂颚兽: "monster.splitjaw",
  丧钟: "monster.knell",
  缝尸蛛: "monster.widow",
  捞尸棺: "monster.dredger",
  骨盾蟹: "monster.bonecrab",
  窥灯鬼: "monster.lantern",
  吸髓鳗: "monster.lamprey",
  肺孢菌: "monster.puffcap",
  三首溺龙: "monster.hydra",
};

/** Server-generated AI names carry the difficulty tier; rebuild them locally. */
export function localizedPlayerName(name: string): string {
  const monsterKey = MONSTER_NAME_KEYS[name];
  if (monsterKey) return t(monsterKey);
  const match = AI_NAME_PATTERN.exec(name);
  if (!match) return name;
  const tier = match[2];
  const difficulty =
    tier === "简单" || tier === "Easy"
      ? "easy"
      : tier === "困难" || tier === "Hard"
        ? "hard"
        : "normal";
  return t("badge.ai", {
    number: match[1],
    difficulty: aiDifficultyLabel(difficulty),
  });
}

/** Keep AI difficulty in rosters and standings, away from the battlefield. */
export function combatName(name: string): string {
  const bot = AI_NAME_PATTERN.exec(name);
  return bot ? "AI " + bot[1] : truncateText(localizedPlayerName(name), 12);
}

export function closedReasonLabel(reason: string): string {
  const key =
    reason === "server_shutdown" || reason === "empty"
      ? (`closeReason.${reason}` as TranslationKey)
      : "closeReason.default";
  return t(key);
}

function clampWeaponIndex(index: number): number {
  const rounded = Number.isFinite(index) ? Math.round(index) : 0;
  return Math.min(45, Math.max(0, rounded));
}

/** Update static DOM labels that opted into the dictionary. */
export function applyDomTranslations(root: ParentNode = document): void {
  if (typeof document === "undefined") return;

  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    const key = element.dataset.i18n;
    if (key) element.textContent = t(key as TranslationKey);
  });

  root
    .querySelectorAll<HTMLElement>("[data-i18n-placeholder]")
    .forEach((element) => {
      const key = element.dataset.i18nPlaceholder;
      if (key && element instanceof HTMLInputElement) {
        element.placeholder = t(key as TranslationKey);
      }
    });

  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((element) => {
    const key = element.dataset.i18nAria;
    if (key) element.setAttribute("aria-label", t(key as TranslationKey));
  });

  root.querySelectorAll<HTMLElement>("[data-lang]").forEach((element) => {
    element.setAttribute(
      "aria-pressed",
      String(element.dataset.lang === i18n.language),
    );
  });
}

export function techniqueTip(index: number) {
  return t(`weapon.${index}.tip` as TranslationKey);
}
