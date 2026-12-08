/**
 * Promise-based DOM modal helpers for the multiplayer lobby.
 *
 * The lobby is rendered with PixiJS, but text entry works far better with
 * native DOM inputs (IME, clipboard, mobile keyboards). Every modal is
 * self-contained: it owns a full-screen backdrop, removes itself on close,
 * restores the previously focused element and never leaves listeners behind.
 */

import type { AiDifficulty } from "@shared/net/protocol";
import { gameAudio } from "../audio/gameAudio";
import { userSettings } from "../utils/userSettings";

export interface PromptTextOptions {
  title: string;
  label?: string;
  defaultValue?: string;
  password?: boolean;
  maxLength?: number;
  confirmText?: string;
}

export interface CreateRoomDialogResult {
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
  const confirmText = options.confirmText ?? "确定";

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

    card.appendChild(buildHint("Enter 确认 · Esc 取消"));
    card.appendChild(buildActions(confirmText, "取消", api));

    return {
      initialFocus: input,
      submit: () => {
        const raw = input.value;
        if (options.password) {
          if (raw.length === 0) {
            api.setError("请输入密码");
            input.focus();
            return null;
          }
          return raw;
        }

        const value = raw.trim();
        if (value.length === 0) {
          api.setError("内容不能为空");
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
  return openDialog<CreateRoomDialogResult>("创建房间", (card, api) => {
    card.appendChild(buildFieldLabel("房间名称", "bf-room-name"));
    const nameInput = document.createElement("input");
    nameInput.id = "bf-room-name";
    nameInput.className = "bf-modal-input";
    nameInput.type = "text";
    nameInput.value = defaultName;
    nameInput.maxLength = 24;
    nameInput.autocomplete = "off";
    nameInput.spellcheck = false;
    card.appendChild(nameInput);

    card.appendChild(buildFieldLabel("最大玩家数", "bf-room-max"));
    const maxSelect = document.createElement("select");
    maxSelect.id = "bf-room-max";
    maxSelect.className = "bf-modal-select";
    for (let count = 2; count <= 10; count += 1) {
      const option = document.createElement("option");
      option.value = String(count);
      option.textContent = `${count} 人`;
      maxSelect.appendChild(option);
    }
    const safeDefault = Math.min(10, Math.max(2, Math.round(defaultPlayers)));
    maxSelect.value = String(safeDefault);
    card.appendChild(maxSelect);

    card.appendChild(buildFieldLabel("AI 难度", "bf-room-ai"));
    const aiSelect = document.createElement("select");
    aiSelect.id = "bf-room-ai";
    aiSelect.className = "bf-modal-select";
    for (const [value, label] of [
      ["easy", "简单"],
      ["normal", "普通"],
      ["hard", "困难"],
    ] as const) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      aiSelect.appendChild(option);
    }
    aiSelect.value = "normal";
    card.appendChild(aiSelect);

    const takeoverRow = document.createElement("label");
    takeoverRow.className = "bf-modal-check";
    const takeoverInput = document.createElement("input");
    takeoverInput.type = "checkbox";
    takeoverInput.id = "bf-room-takeover";
    takeoverInput.checked = true;
    const takeoverText = document.createElement("span");
    takeoverText.textContent = "允许玩家中途加入，顶替一名 AI";
    takeoverRow.append(takeoverInput, takeoverText);
    card.appendChild(takeoverRow);

    card.appendChild(buildFieldLabel("房间密码（可选）", "bf-room-password"));
    const passwordInput = document.createElement("input");
    passwordInput.id = "bf-room-password";
    passwordInput.className = "bf-modal-input";
    passwordInput.type = "password";
    passwordInput.placeholder = "留空表示无密码";
    passwordInput.maxLength = 32;
    passwordInput.autocomplete = "new-password";
    card.appendChild(passwordInput);

    card.appendChild(
      buildHint(
        "空位在开局时由 AI 自动补足 · 开启顶替后，对局中也能加入 · Esc 取消",
      ),
    );
    card.appendChild(buildActions("创建房间", "取消", api));

    return {
      initialFocus: nameInput,
      submit: () => {
        const rawName = nameInput.value.trim();
        const fallback = defaultName.trim();
        if (rawName.length === 0 && fallback.length === 0) {
          api.setError("请输入房间名称");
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
  });
}

/** Room settings for the host. Resolves to null on cancel. */
export function roomSettingsDialog(
  allowAiTakeover: boolean,
): Promise<boolean | null> {
  return openDialog<boolean>("房间设置", (card, api) => {
    const row = document.createElement("label");
    row.className = "bf-modal-check";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = "bf-room-setting-takeover";
    checkbox.checked = allowAiTakeover;
    const text = document.createElement("span");
    text.textContent = "允许玩家中途加入，顶替一名 AI";
    row.append(checkbox, text);
    card.appendChild(row);

    card.appendChild(
      buildHint(
        "开启后，对局进行中其他玩家可以加入并顶替一名 AI，战绩与位置会被继承。",
      ),
    );
    card.appendChild(buildActions("保存", "取消", api));

    return {
      initialFocus: checkbox,
      submit: () => checkbox.checked,
    };
  });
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
  return openDialog<void>("邀请好友", (card, api) => {
    const input = document.createElement("input");
    input.className = "bf-modal-input";
    input.type = "text";
    input.readOnly = true;
    input.value = url;
    input.setAttribute("aria-label", "邀请链接");
    card.appendChild(input);

    const actions = document.createElement("div");
    actions.className = "bf-modal-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "bf-modal-btn bf-modal-btn--primary";
    copy.textContent = "复制链接";
    copy.addEventListener("click", () => {
      void copyText(url).then((copied) => {
        copy.textContent = copied ? "已复制" : "请手动复制";
      });
    });
    actions.appendChild(copy);
    card.appendChild(actions);

    card.appendChild(
      buildHint("把链接发给朋友，对方打开后会自动加入这个房间。"),
    );
    card.appendChild(buildSingleAction("完成", api));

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
  confirmText = "确定",
  cancelText = "取消",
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
  return openDialog<void>("设置", (card, api) => {
    const row = document.createElement("label");
    row.className = "bf-settings-row";

    const name = document.createElement("span");
    name.textContent = "音效音量";

    const output = document.createElement("output");
    const initial = Math.round(userSettings.getSfxVolume() * 100);
    output.textContent = `${initial}%`;

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "1";
    slider.value = String(initial);
    slider.setAttribute("aria-label", "音效音量");

    slider.addEventListener("input", () => {
      const value = Number(slider.value) / 100;
      userSettings.setSfxVolume(value);
      output.textContent = `${slider.value}%`;
    });
    slider.addEventListener("change", () => gameAudio.play("click"));

    row.append(name, output, slider);
    card.appendChild(row);
    card.appendChild(buildHint("设置会保存在本机浏览器中。"));
    card.appendChild(buildSingleAction("完成", api));

    return {
      initialFocus: slider,
      submit: () => undefined,
    };
  }).then(() => undefined);
}

/** Keyboard and touch reference. */
export function openHelpDialog(): Promise<void> {
  return openDialog<void>("操作说明", (card, api) => {
    const list = document.createElement("dl");
    list.className = "bf-help-list";
    const rows: Array<[string, string]> = [
      ["WASD", "移动"],
      ["鼠标 / 右摇杆", "瞄准"],
      ["左键 / J", "攻击"],
      ["Space / 格挡键", "格挡（减伤 50%）"],
      ["1–5", "切换武器"],
      ["R", "换弹"],
      ["Enter / T", "对局内聊天"],
      ["Esc", "对局菜单"],
    ];
    for (const [key, value] of rows) {
      const term = document.createElement("dt");
      term.textContent = key;
      const description = document.createElement("dd");
      description.textContent = value;
      list.append(term, description);
    }
    card.appendChild(list);
    card.appendChild(
      buildHint("手机与平板使用双摇杆：左移动，右瞄准并自动开火。"),
    );
    card.appendChild(buildSingleAction("知道了", api));

    return {
      initialFocus: card.querySelector<HTMLElement>(".bf-modal-btn--primary"),
      submit: () => undefined,
    };
  }).then(() => undefined);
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
      if (event.key !== "Enter") return;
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

function buildSingleAction(text: string, api: DialogApi): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "bf-modal-actions";

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "bf-modal-btn bf-modal-btn--primary";
  confirm.textContent = text;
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
