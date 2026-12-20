import { i18n, t } from "../i18n";

/**
 * Mobile fullscreen toggle.
 * 覆盖在 canvas 之上，固定在右上角；不支持 Fullscreen API 的浏览器会自动隐藏。
 */

type FullscreenDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function getFullscreenElement(): Element | null {
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

export function supportsFullscreen(): boolean {
  const doc = document as FullscreenDocument;
  const element = document.documentElement as FullscreenElement;
  return Boolean(
    doc.fullscreenEnabled ||
    doc.webkitFullscreenEnabled ||
    element.requestFullscreen ||
    element.webkitRequestFullscreen,
  );
}

async function enterFullscreen(): Promise<void> {
  const element = document.documentElement as FullscreenElement;
  try {
    if (element.requestFullscreen) {
      await element.requestFullscreen();
    } else {
      await element.webkitRequestFullscreen?.();
    }
  } catch (error) {
    console.warn("[Fullscreen] 无法进入全屏", error);
  }
}

async function exitFullscreen(): Promise<void> {
  const doc = document as FullscreenDocument;
  try {
    if (doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else {
      await doc.webkitExitFullscreen?.();
    }
  } catch (error) {
    console.warn("[Fullscreen] 无法退出全屏", error);
  }
}

/** 在触摸设备上挂载右上角全屏按钮；重复调用无副作用。 */
export function mountFullscreenButton(): void {
  if (!supportsFullscreen()) return;
  if (document.querySelector(".bf-fullscreen")) return;

  document.documentElement.classList.add("bf-has-fullscreen");

  const button = document.createElement("button");
  button.type = "button";
  button.className = "bf-fullscreen";
  button.textContent = t("fullscreen.enter");
  button.setAttribute("aria-label", t("fullscreen.aria"));
  button.setAttribute("aria-pressed", "false");

  const sync = (): void => {
    const active = getFullscreenElement() !== null;
    button.textContent = active ? t("fullscreen.exit") : t("fullscreen.enter");
    button.setAttribute("aria-label", t("fullscreen.aria"));
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  };

  i18n.onLanguageChange(sync);

  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    toggleFullscreen();
  });

  document.addEventListener("fullscreenchange", sync);
  document.addEventListener("webkitfullscreenchange", sync);
  sync();
  document.body.appendChild(button);
}

export function toggleFullscreen(): void {
  if (getFullscreenElement()) void exitFullscreen();
  else void enterFullscreen();
}
