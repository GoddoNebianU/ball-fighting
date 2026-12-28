import { createFocusTrap, type FocusTrap } from "focus-trap";

import { t, type TranslationKey } from "../i18n";

export interface PromptTextOptions {
  title: string;
  label?: string;
  defaultValue?: string;
  password?: boolean;
  maxLength?: number;
  confirmText?: string;
}

interface DialogApi {
  close(): void;
  setError(message: string | null): void;
}

interface DialogBuild<T> {
  initialFocus: HTMLElement | null;
  submit: () => T | null;
}

const activeClosers = new Set<() => void>();

/** Close every currently open dialog, resolving each promise with null. */
export function closeAllModals(): void {
  for (const close of [...activeClosers].reverse()) {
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

export function openDialog<T>(
  title: string,
  build: (card: HTMLFormElement, api: DialogApi) => DialogBuild<T>,
): Promise<T | null> {
  if (typeof document === "undefined") {
    return Promise.resolve(null);
  }

  return new Promise<T | null>((resolve) => {
    let trap: FocusTrap | undefined;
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
      trap?.deactivate();
      overlay.remove();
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

    card.addEventListener("submit", (event) => {
      event.preventDefault();
      runSubmit();
    });
    card.addEventListener("keydown", onCardKeyDown);
    card.addEventListener("compositionstart", () => {
      composing = true;
    });
    card.addEventListener("compositionend", () => {
      composing = false;
    });

    const built = build(card, api);
    submitHandler = built.submit;
    if (settled) return;

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    activeClosers.add(cancel);

    card.tabIndex = -1;
    trap = createFocusTrap(card, {
      initialFocus: built.initialFocus ?? undefined,
      fallbackFocus: card,
      delayInitialFocus: false,
      delayReturnFocus: false,
      preventScroll: true,
      escapeDeactivates: (event) =>
        !composing && !event.isComposing && event.keyCode !== 229,
      onDeactivate: cancel,
    });
    trap.activate();
    if (built.initialFocus instanceof HTMLInputElement) {
      built.initialFocus.select();
    }
  });
}

export function buildFieldLabel(
  text: string,
  htmlFor: string,
): HTMLLabelElement {
  const label = document.createElement("label");
  label.className = "bf-modal-label";
  label.htmlFor = htmlFor;
  label.textContent = text;
  return label;
}

export function buildHint(text: string): HTMLParagraphElement {
  const hint = document.createElement("p");
  hint.className = "bf-modal-hint";
  hint.textContent = text;
  return hint;
}

export function buildSingleAction(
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

export function buildActions(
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
