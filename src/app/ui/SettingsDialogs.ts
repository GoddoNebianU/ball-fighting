import { gameAudio } from "../audio/gameAudio";
import { i18n, t, type TranslationKey } from "../i18n";
import { userSettings } from "../utils/userSettings";

import { openDialog, buildHint, buildSingleAction } from "./DomModal";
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
    credit.href = "/audio/CREDITS.txt";
    credit.target = "_blank";
    credit.rel = "noopener";
    credit.textContent = "♫ Kevin MacLeod · CC BY 4.0";
    card.append(credit);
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
    card.append(minimap);
    card.append(buildHint(t("help.touchHint")));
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

    const list = document.createElement("dl");
    list.className = "bf-help-list";
    const rows: Array<[TranslationKey, TranslationKey]> = [
      ["help.keyMove", "help.move"],
      ["help.keyAim", "help.aim"],
      ["help.keyAttack", "help.attack"],
      ["help.keyBlock", "help.block"],
      ["help.keyWeapons", "help.weapons"],
      ["skin.mage", "mage.help"],
      ["skin.ninja", "ninja.help"],
      ["skin.ranger", "ranger.help"],
      ["skin.berserker", "berserker.help"],
      ["skin.warden", "warden.help"],
      ["skin.druid", "druid.help"],
      ["skin.tempest", "tempest.help"],

      ["buff.focus", "buff.help"],
      ["help.keyReload", "help.reload"],
      ["help.keyUse", "help.use"],
      ["help.keyDrive", "help.drive"],
      ["help.keyUpgrade", "help.upgrade"],
      ["shop.income", "shop.incomeHelp"],
      ["help.keyScores", "help.scores"],
      ["help.keyChat", "help.chat"],
      ["help.keyMenu", "help.menu"],
    ];
    for (const [key, labelKey] of rows) {
      const term = document.createElement("dt");
      term.dataset.i18n = key;
      term.textContent = t(key);
      const description = document.createElement("dd");
      description.dataset.i18n = labelKey;
      description.textContent = t(labelKey);
      list.append(term, description);
    }
    card.appendChild(list);

    const hint = buildHint(t("help.touchHint"));
    hint.dataset.i18n = "help.touchHint";
    card.appendChild(hint);
    card.appendChild(buildSingleAction(t("help.done"), api, "help.done"));

    return {
      initialFocus: card.querySelector<HTMLElement>(".bf-modal-btn--primary"),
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
