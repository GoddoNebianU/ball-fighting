/**
 * Promise-based DOM modal helpers for the multiplayer lobby.
 *
 * The lobby is rendered with PixiJS, but text entry works far better with
 * native DOM inputs (IME, clipboard, mobile keyboards). Every modal is
 * self-contained: it owns a full-screen backdrop, removes itself on close,
 * restores the previously focused element and never leaves listeners behind.
 */

import type {
  AiDifficulty,
  RoomListEntry,
  RoomSettingsPayload,
} from "@shared/net/protocol";
import type { NetworkClient } from "../multiplayer/NetworkClient";
import "./roomSettings.css";
import { gameAudio } from "../audio/gameAudio";
import {
  aiDifficultyLabel,
  localizedPlayerName,
  i18n,
  t,
  type TranslationKey,
} from "../i18n";
import {
  isSeparateFire,
  setSeparateFire,
  userSettings,
} from "../utils/userSettings";

export interface PromptTextOptions {
  title: string;
  label?: string;
  defaultValue?: string;
  password?: boolean;
  maxLength?: number;
  confirmText?: string;
}

export interface CreateRoomDialogResult {
  mode: RoomListEntry["mode"];
  mapId: RoomListEntry["mapId"];
  roomName: string;
  maxPlayers: number;
  aiDifficulty: AiDifficulty;
  allowAiTakeover: boolean;
  password?: string;
}

interface DialogApi {
  close(): void;
  setError(message: string | null): void;
}

interface DialogBuild<T> {
  initialFocus: HTMLElement | null;
  submit: () => T | null;
}

const FOCUSABLE_SELECTOR =
  "input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex='-1'])";

const activeClosers = new Set<() => void>();

/** Close every currently open dialog, resolving each promise with null. */
export function closeAllModals(): void {
  for (const close of [...activeClosers]) {
    close();
  }
}

/** Promise-based single-line text prompt. Resolves to null on cancel. */
export function promptText(options: PromptTextOptions): Promise<string | null> {
  const maxLength = options.maxLength ?? 24;
  const confirmText = options.confirmText ?? t("common.confirm");

  return openDialog<string>(options.title, (card, api) => {
    if (options.label) {
      card.appendChild(buildFieldLabel(options.label, "bf-prompt-input"));
    }

    const input = document.createElement("input");
    input.id = "bf-prompt-input";
    input.className = "bf-modal-input";
    input.type = options.password ? "password" : "text";
    input.value = options.defaultValue ?? "";
    input.maxLength = maxLength;
    input.autocomplete = options.password ? "new-password" : "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", options.label ?? options.title);
    card.appendChild(input);

    card.appendChild(buildActions(confirmText, t("common.cancel"), api));

    return {
      initialFocus: input,
      submit: () => {
        const raw = input.value;
        if (options.password) {
          if (raw.length === 0) {
            api.setError(t("dialogs.errorPassword"));
            input.focus();
            return null;
          }
          return raw;
        }

        const value = raw.trim();
        if (value.length === 0) {
          api.setError(t("dialogs.errorRequired"));
          input.focus();
          return null;
        }
        return value;
      },
    };
  });
}

/** Room creation dialog: name, max players (2-10) and an optional password. */
export function createRoomDialog(
  defaultName: string,
  defaultPlayers: number,
): Promise<CreateRoomDialogResult | null> {
  return openDialog<CreateRoomDialogResult>(
    t("createRoom.title"),
    (card, api) => {
      card.appendChild(buildFieldLabel(t("createRoom.name"), "bf-room-name"));
      const nameInput = document.createElement("input");
      nameInput.id = "bf-room-name";
      nameInput.className = "bf-modal-input";
      nameInput.type = "text";
      nameInput.value = defaultName;
      nameInput.maxLength = 24;
      nameInput.autocomplete = "off";
      nameInput.spellcheck = false;
      card.appendChild(nameInput);
      const grid = document.createElement("div");
      grid.className = "bf-room-grid";
      card.appendChild(grid);
      function choice(
        title: TranslationKey,
        id: string,
        options: [string, TranslationKey][],
      ) {
        const field = buildFieldLabel(t(title), id);
        const select = document.createElement("select");
        select.id = id;
        select.className = "bf-modal-select";
        for (const [value, label] of options)
          select.add(new Option(t(label), value));
        field.append(select);
        grid.append(field);
        return select;
      }
      const mode = choice("createRoom.mode", "bf-room-mode", [
        ["ffa", "mode.ffa"],
        ["team", "mode.team"],
        ["bomb", "mode.bomb"],
      ]);
      const map = choice("createRoom.map", "bf-room-map", [
        ["summer", "map.summer"],
        ["winter", "map.winter"],
      ]);

      const maxSelect = choice("createRoom.maxPlayers", "bf-room-max", []);
      for (let count = 2; count <= 10; count++)
        maxSelect.add(
          new Option(t("createRoom.playersOption", { count }), String(count)),
        );
      const safeDefault = Math.min(10, Math.max(2, Math.round(defaultPlayers)));
      maxSelect.value = String(safeDefault);
      const aiSelect = choice("createRoom.aiDifficulty", "bf-room-ai", [
        ["easy", "ai.easy"],
        ["normal", "ai.normal"],
        ["hard", "ai.hard"],
      ]);
      aiSelect.value = "normal";
      const takeoverRow = document.createElement("label");
      takeoverRow.className = "bf-modal-check";
      const takeoverInput = document.createElement("input");
      takeoverInput.type = "checkbox";
      takeoverInput.id = "bf-room-takeover";
      takeoverInput.checked = true;
      const takeoverText = document.createElement("span");
      takeoverText.textContent = t("createRoom.takeover");
      takeoverRow.append(takeoverInput, takeoverText);
      card.appendChild(takeoverRow);

      card.appendChild(
        buildFieldLabel(t("createRoom.password"), "bf-room-password"),
      );
      const passwordInput = document.createElement("input");
      passwordInput.id = "bf-room-password";
      passwordInput.className = "bf-modal-input";
      passwordInput.type = "password";

      passwordInput.maxLength = 32;
      passwordInput.autocomplete = "new-password";
      card.appendChild(passwordInput);

      card.appendChild(buildHint(t("createRoom.hint")));
      card.appendChild(
        buildActions(t("createRoom.create"), t("common.cancel"), api),
      );

      return {
        initialFocus: nameInput,
        submit: () => {
          const rawName = nameInput.value.trim();
          const fallback = defaultName.trim();
          if (rawName.length === 0 && fallback.length === 0) {
            api.setError(t("dialogs.errorRequired"));
            nameInput.focus();
            return null;
          }

          const parsedPlayers = Number.parseInt(maxSelect.value, 10);
          const maxPlayers = Number.isFinite(parsedPlayers)
            ? Math.min(10, Math.max(2, parsedPlayers))
            : safeDefault;

          const aiDifficulty =
            aiSelect.value === "easy" || aiSelect.value === "hard"
              ? aiSelect.value
              : "normal";
          const result: CreateRoomDialogResult = {
            mode:
              mode.value === "bomb" || mode.value === "team"
                ? mode.value
                : "ffa",
            mapId: map.value === "winter" ? "winter" : "summer",
            roomName: rawName.length > 0 ? rawName : fallback,
            maxPlayers,
            aiDifficulty,
            allowAiTakeover: takeoverInput.checked,
          };
          if (passwordInput.value.length > 0) {
            result.password = passwordInput.value;
          }
          return result;
        },
      };
    },
  );
}

/** The waiting room and the in-game menu share one host editor. */
export async function roomSettingsDialog(net: NetworkClient): Promise<void> {
  const roomId = net.roomId;
  if (!net.isHost || !roomId) return;

  const cleanup: Array<() => void> = [];
  try {
    const patch = await openDialog<RoomSettingsPayload>(
      t("roomSettings.title"),
      (card, api) => {
        card.classList.add("bf-room-settings");
        const difficulty = document.createElement("select");
        difficulty.className = "bf-modal-select";
        difficulty.id = "bf-room-setting-difficulty";
        for (const tier of ["easy", "normal", "hard"] as const)
          difficulty.add(new Option(aiDifficultyLabel(tier), tier));
        difficulty.value = net.aiDifficulty;
        card.append(
          buildFieldLabel(t("createRoom.aiDifficulty"), difficulty.id),
          difficulty,
        );

        const row = document.createElement("label");
        row.className = "bf-modal-check";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = "bf-room-setting-takeover";
        checkbox.checked = net.allowAiTakeover;
        row.append(checkbox, t("roomSettings.takeover"));
        card.append(row);

        const roster = document.createElement("div");
        const selections = new Map<string, HTMLSelectElement>();
        if (net.mode !== "ffa") {
          const heading = document.createElement("strong");
          heading.textContent = t("roomSettings.teams");
          roster.className = "bf-team-list";
          card.append(heading, roster);
        }

        // A player may replace a bot while this dialog is open. Never transfer an
        // unsaved assignment to a different identity.
        function refreshRoster() {
          if (!net.isHost || net.roomId !== roomId) return api.close();
          if (net.mode === "ffa") return;
          const previous = new Map(selections);
          selections.clear();
          roster.replaceChildren();
          for (const player of net.players) {
            const label = document.createElement("label");
            const name = document.createElement("span");
            name.textContent =
              localizedPlayerName(player.name) +
              (player.id === net.playerId ? " · " + t("badge.you") : "");
            const team = document.createElement("select");
            team.className = "bf-modal-select";
            team.add(new Option(t("roomSettings.red"), "1"));
            team.add(new Option(t("roomSettings.blue"), "2"));
            team.value = previous.get(player.id)?.value ?? String(player.team);
            selections.set(player.id, team);
            label.append(name, team);
            roster.append(label);
          }
        }
        refreshRoster();
        cleanup.push(
          net.on("room:state", refreshRoster),
          net.on("room:closed", api.close),
          net.on("disconnected", api.close),
          net.on("game:over", api.close),
        );
        card.append(buildActions(t("common.save"), t("common.cancel"), api));

        return {
          initialFocus: difficulty,
          submit: () => {
            const changes: RoomSettingsPayload = {};
            if (checkbox.checked !== net.allowAiTakeover)
              changes.allowAiTakeover = checkbox.checked;
            if (difficulty.value !== net.aiDifficulty)
              changes.aiDifficulty = difficulty.value as AiDifficulty;
            const teams: Record<string, 1 | 2> = {};
            const sides = new Set<number>();
            for (const player of net.players) {
              const team = selections.get(player.id);
              if (!team) continue;
              const side = team.value === "1" ? 1 : 2;
              sides.add(side);
              if (side !== player.team) teams[player.id] = side;
            }
            if (Object.keys(teams).length) {
              const needsBoth =
                net.players.length >= net.maxPlayers ||
                net.status === "playing" ||
                net.status === "countdown";
              if (needsBoth && sides.size < 2) {
                api.setError(t("roomSettings.bothTeams"));
                card.scrollTop = 0;
                return null;
              }
              changes.teams = teams;
            }
            return changes;
          },
        };
      },
    );
    if (
      patch &&
      Object.keys(patch).length &&
      net.connected &&
      net.isHost &&
      net.roomId === roomId
    )
      net.updateRoomSettings(patch);
  } finally {
    for (const off of cleanup) off();
  }
}

/** Copy text to the clipboard, falling back to a hidden textarea. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    console.warn("[DomModal] 剪贴板 API 不可用", error);
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch (error) {
    console.warn("[DomModal] 复制失败", error);
    return false;
  }
}

/** Invite link dialog with a copy action. */
export function inviteDialog(url: string): Promise<void> {
  return openDialog<void>(t("invite.title"), (card, api) => {
    const input = document.createElement("input");
    input.className = "bf-modal-input";
    input.type = "text";
    input.readOnly = true;
    input.value = url;
    input.setAttribute("aria-label", t("invite.linkAria"));
    card.appendChild(input);

    const actions = document.createElement("div");
    actions.className = "bf-modal-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "bf-modal-btn bf-modal-btn--primary";
    copy.textContent = t("invite.copy");
    copy.addEventListener("click", () => {
      void copyText(url).then((copied) => {
        copy.textContent = copied
          ? t("invite.copied")
          : t("invite.copyManually");
      });
    });
    actions.appendChild(copy);
    card.appendChild(actions);

    card.appendChild(buildSingleAction(t("common.done"), api));

    return {
      initialFocus: input,
      submit: () => undefined,
    };
  }).then(() => undefined);
}

/** Simple confirmation dialog. */
export function confirmDialog(
  title: string,
  message: string,
  confirmText = t("common.confirm"),
  cancelText = t("common.cancel"),
): Promise<boolean> {
  return openDialog<boolean>(title, (card, api) => {
    const body = document.createElement("p");
    body.className = "bf-modal-message";
    body.textContent = message;
    card.appendChild(body);

    card.appendChild(buildActions(confirmText, cancelText, api));

    return {
      initialFocus: card.querySelector<HTMLElement>(".bf-modal-btn--primary"),
      submit: () => true,
    };
  }).then((value) => value === true);
}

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
    credit.textContent = "Exhilarate · Kevin MacLeod · CC BY 4.0";
    card.append(credit);
    card.appendChild(buildLanguageControl());

    const fire = document.createElement("div");
    fire.className = "bf-modal-lang";
    const label = document.createElement("span");
    label.dataset.i18n = "settings.fire";
    label.textContent = t("settings.fire");
    const options = document.createElement("div");
    options.className = "bf-lang-options";
    for (const key of ["settings.stick", "settings.button"] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "bf-lang-option";
      button.dataset.i18n = key;
      button.textContent = t(key);
      const separate = key === "settings.button";
      button.setAttribute(
        "aria-pressed",
        String(isSeparateFire() === separate),
      );
      button.onclick = () => {
        setSeparateFire(separate);
        for (const option of options.children)
          option.setAttribute("aria-pressed", String(option === button));
      };
      options.append(button);
    }
    fire.append(label, options);
    card.append(fire);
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
      ["help.keyReload", "help.reload"],
      ["help.keyUse", "help.use"],
      ["help.keyDrive", "help.drive"],
      ["help.keyUpgrade", "help.upgrade"],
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

function openDialog<T>(
  title: string,
  build: (card: HTMLFormElement, api: DialogApi) => DialogBuild<T>,
): Promise<T | null> {
  if (typeof document === "undefined") {
    return Promise.resolve(null);
  }

  return new Promise<T | null>((resolve) => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    let settled = false;
    let composing = false;
    let submitHandler: (() => T | null) | null = null;

    const overlay = document.createElement("div");
    overlay.className = "bf-modal-backdrop";

    const card = document.createElement("form");
    card.className = "bf-modal-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", title);
    card.noValidate = true;

    const heading = document.createElement("h2");
    heading.className = "bf-modal-title";
    heading.textContent = title;
    card.appendChild(heading);

    const error = document.createElement("p");
    error.className = "bf-modal-error";
    error.setAttribute("role", "alert");
    error.setAttribute("aria-live", "polite");
    error.hidden = true;
    card.appendChild(error);

    function finish(value: T | null): void {
      if (settled) return;
      settled = true;

      activeClosers.delete(cancel);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      card.removeEventListener("keydown", onCardKeyDown);
      card.removeEventListener("compositionstart", onCompositionStart);
      card.removeEventListener("compositionend", onCompositionEnd);
      overlay.remove();

      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      resolve(value);
    }

    function cancel(): void {
      finish(null);
    }

    const api: DialogApi = {
      close: cancel,
      setError: (message) => {
        error.textContent = message ?? "";
        error.hidden = message === null;
      },
    };

    function runSubmit(): void {
      if (composing || !submitHandler) return;
      api.setError(null);
      const value = submitHandler();
      if (value === null) return;
      finish(value);
    }

    function onDocumentKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        if (event.isComposing || composing || event.keyCode === 229) return;
        event.preventDefault();
        finish(null);
        return;
      }

      if (event.key === "Tab") {
        trapFocus(event, card);
      }
    }

    function onCardKeyDown(event: KeyboardEvent): void {
      if (
        event.key !== "Enter" ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLButtonElement
      )
        return;
      if (event.isComposing || composing || event.keyCode === 229) return;
      event.preventDefault();
      runSubmit();
    }

    function onCompositionStart(): void {
      composing = true;
    }

    function onCompositionEnd(): void {
      composing = false;
    }

    card.addEventListener("submit", (event) => {
      event.preventDefault();
      runSubmit();
    });
    card.addEventListener("keydown", onCardKeyDown);
    card.addEventListener("compositionstart", onCompositionStart);
    card.addEventListener("compositionend", onCompositionEnd);
    document.addEventListener("keydown", onDocumentKeyDown, true);

    const built = build(card, api);
    submitHandler = built.submit;
    if (settled) return;

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    activeClosers.add(cancel);

    built.initialFocus?.focus({ preventScroll: true });
    if (built.initialFocus instanceof HTMLInputElement) {
      built.initialFocus.select();
    }
  });
}

function buildFieldLabel(text: string, htmlFor: string): HTMLLabelElement {
  const label = document.createElement("label");
  label.className = "bf-modal-label";
  label.htmlFor = htmlFor;
  label.textContent = text;
  return label;
}

function buildHint(text: string): HTMLParagraphElement {
  const hint = document.createElement("p");
  hint.className = "bf-modal-hint";
  hint.textContent = text;
  return hint;
}

function buildSingleAction(
  text: string,
  api: DialogApi,
  labelKey?: TranslationKey,
): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "bf-modal-actions";

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "bf-modal-btn bf-modal-btn--primary";
  confirm.textContent = text;
  if (labelKey) confirm.dataset.i18n = labelKey;
  confirm.addEventListener("click", () => api.close());

  actions.appendChild(confirm);
  return actions;
}

function buildActions(
  confirmText: string,
  cancelText: string,
  api: DialogApi,
): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "bf-modal-actions";

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "bf-modal-btn bf-modal-btn--ghost";
  cancel.textContent = cancelText;
  cancel.addEventListener("click", () => api.close());

  const confirm = document.createElement("button");
  confirm.type = "submit";
  confirm.className = "bf-modal-btn bf-modal-btn--primary";
  confirm.textContent = confirmText;

  actions.append(cancel, confirm);
  return actions;
}

function trapFocus(event: KeyboardEvent, card: HTMLFormElement): void {
  const focusable = Array.from(
    card.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((element) => !element.hidden);
  if (focusable.length === 0) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;

  if (!card.contains(active)) {
    event.preventDefault();
    first.focus();
    return;
  }

  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
