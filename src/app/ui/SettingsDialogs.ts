import { gameAudio } from "../audio/gameAudio";
import { i18n, t, type TranslationKey } from "../i18n";
import { userSettings } from "../utils/userSettings";

import { ARENA } from "@shared/sim/config";
import { isTouchDevice } from "../utils/device";
import { element } from "./dom";
import { openDialog, buildSingleAction } from "./DomModal";
/** Sound settings. Changes apply immediately and persist. */
export function openSettingsDialog(): Promise<void> {
  return openDialog<void>(t("settings.title"), (card, api) => {
    markTitle(card, "settings.title");

    for (const key of ["settings.sound", "settings.music"] as const) {
      const music = key === "settings.music";
      const row = document.createElement("label");
      row.className = "bf-settings-row";

      const name = document.createElement("span");
      name.dataset.i18n = key;
      name.textContent = t(key);

      const output = document.createElement("output");
      const initial = Math.round(
        (music ? userSettings.getMusicVolume() : userSettings.getSfxVolume()) *
          100,
      );
      output.textContent = `${initial}%`;

      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.step = "1";
      slider.value = String(initial);
      slider.setAttribute("aria-label", t(key));
      slider.dataset.i18nAria = key;

      slider.addEventListener("input", () => {
        const value = Number(slider.value) / 100;
        if (music) userSettings.setMusicVolume(value);
        else userSettings.setSfxVolume(value);
        output.textContent = `${slider.value}%`;
      });
      slider.addEventListener("change", () => gameAudio.play("click"));

      row.append(name, output, slider);
      card.appendChild(row);
    }
    const credit = document.createElement("a");
    credit.href = import.meta.env.BASE_URL + "audio/CREDITS.txt";
    credit.target = "_blank";
    credit.rel = "noopener";
    credit.textContent = "♫ Kevin MacLeod · CC BY 4.0";

    card.appendChild(buildLanguageControl());

    const minimap = document.createElement("label");
    minimap.className = "bf-modal-lang bf-minimap-setting";
    const title = document.createElement("span");
    title.dataset.i18n = "settings.minimap";
    title.textContent = t("settings.minimap");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = userSettings.showMinimap;
    toggle.addEventListener("change", () =>
      userSettings.setMinimap(toggle.checked),
    );
    minimap.append(title, toggle);
    card.append(minimap, credit);
    card.appendChild(buildSingleAction(t("common.done"), api, "common.done"));

    return {
      initialFocus: card.querySelector<HTMLInputElement>("input[type=range]"),
      submit: () => undefined,
    };
  }).then(() => undefined);
}

/** Keyboard and touch reference. */
export function openHelpDialog(): Promise<void> {
  return openDialog<void>(t("help.title"), (card, api) => {
    markTitle(card, "help.title");

    function group(title: TranslationKey, open = false) {
      const section = element("details");
      section.open = open;
      section.append(element("summary", "", t(title)));
      card.append(section);
      return section;
    }
    const touch = isTouchDevice();
    const gestures = group("help.sticks", touch);
    gestures.append(
      element("p", "", t("help.touchHint")),
      element("p", "", t("help.shopTouch")),
    );
    const keys = group("help.keys", !touch);
    const list = element("dl", "bf-help-list");
    keys.append(list);
    const rows: Array<[TranslationKey, TranslationKey]> = [
      ["help.keyMove", "help.move"],
      ["help.keyAim", "help.aim"],
      ["help.keyAttack", "help.attack"],
      ["help.keyBlock", "help.block"],
      ["help.keyWeapons", "help.weapons"],
      ["help.keyReload", "help.reload"],
      ["help.keyUse", "help.use"],
      ["help.keyUpgrade", "help.upgrade"],
      ["help.keyScores", "help.scores"],
      ["help.keyChat", "help.chat"],
      ["help.keyMenu", "help.menu"],
    ];
    for (const [key, action] of rows) {
      list.append(element("dt", "", t(key)), element("dd", "", t(action)));
    }
    list.append(
      element("dt", "", "Q / C"),
      element("dd", "", t("help.rotate")),
    );
    const modes = group("createRoom.mode");
    for (const mode of ["ffa", "team", "zombie"] as const) {
      modes.append(
        element("strong", "", t(`mode.${mode}`)),
        element("p", "", t(`rules.${mode}`, { kills: ARENA.scoreLimit })),
      );
    }
    const classes = group("help.classes");
    for (const id of [
      "classic",
      "mage",
      "ninja",
      "ranger",
      "berserker",
      "warden",
      "druid",
      "tempest",
    ] as const) {
      const item = element("details");
      item.append(
        element("summary", "", t(`skin.${id}`)),
        element("p", "", t(`${id}.help`)),
      );
      classes.append(item);
    }
    const items = group("help.tactics");
    for (const key of [
      "shop.incomeHelp",
      "shop.slot",
      "shop.supplyHint",
      "buff.help",
      "shop.ridesHint",
      "shop.serviceHint",
    ] as const)
      items.append(element("p", "", t(key)));
    card.appendChild(buildSingleAction(t("help.done"), api, "help.done"));

    return {
      initialFocus: card.querySelector<HTMLElement>("summary"),
      submit: () => undefined,
    };
  }).then(() => undefined);
}

function markTitle(card: HTMLFormElement, key: TranslationKey): void {
  const title = card.querySelector<HTMLElement>(".bf-modal-title");
  if (!title) return;
  title.dataset.i18n = key;
  title.textContent = t(key);
  card.setAttribute("data-i18n-aria", key);
}

function buildLanguageControl(): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "bf-modal-lang";

  const label = document.createElement("span");
  label.className = "bf-modal-lang-label";
  label.dataset.i18n = "settings.language";
  label.textContent = t("settings.language");

  const options = document.createElement("div");
  options.className = "bf-lang-options";

  for (const language of ["en", "zh"] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "bf-lang-option";
    button.dataset.lang = language;
    button.textContent = t(language === "en" ? "lang.en" : "lang.zh");
    button.setAttribute("aria-pressed", String(i18n.language === language));
    button.addEventListener("click", () => i18n.setLanguage(language));
    options.appendChild(button);
  }

  row.append(label, options);
  return row;
}
