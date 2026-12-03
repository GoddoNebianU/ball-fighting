/**
 * Promise-based DOM modal helpers for the multiplayer lobby.
 *
 * The lobby is rendered with PixiJS, but text entry works far better with
 * native DOM inputs (IME, clipboard, mobile keyboards). Every modal is
 * self-contained: it owns a full-screen backdrop, removes itself on close,
 * restores the previously focused element and never leaves listeners behind.
 */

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

    card.appendChild(buildFieldLabel("房间密码（可选）", "bf-room-password"));
    const passwordInput = document.createElement("input");
    passwordInput.id = "bf-room-password";
    passwordInput.className = "bf-modal-input";
    passwordInput.type = "password";
    passwordInput.placeholder = "留空表示无密码";
    passwordInput.maxLength = 32;
    passwordInput.autocomplete = "new-password";
    card.appendChild(passwordInput);

    card.appendChild(buildHint("满员或开局后空位将由 AI 自动补足 · Esc 取消"));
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

        const result: CreateRoomDialogResult = {
          roomName: rawName.length > 0 ? rawName : fallback,
          maxPlayers,
        };
        if (passwordInput.value.length > 0) {
          result.password = passwordInput.value;
        }
        return result;
      },
    };
  });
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
