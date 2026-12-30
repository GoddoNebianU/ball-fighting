import "./touch.css";
import { element } from "../../../ui/dom";
/**
 * 移动端触屏操作层。
 *
 * - 左摇杆：移动（模拟量）
 * - 右摇杆：瞄准，按武器自动开火或松手开火
 * - 右侧按钮：格挡、换弹及按需打开的武器选择器
 *
 * DOM 覆盖层放在 canvas 之上，避免与鼠标 pointer 事件互相干扰。
 */

import { VEHICLE_WEAPON_INDEX } from "@shared/sim/vehicles";
import {
  weaponOwner,
  releaseWeapon,
  loadout,
  getWeapon,
} from "@shared/sim/weapons";

import { i18n, t, weaponShortName } from "../../../i18n";

export interface TouchControlHandlers {
  onMove(x: number, y: number): void;
  onAim(angle: number): void;
  onThrow(range: number, release: boolean): void;
  onAttack(active: boolean): void;
  onBlock(active: boolean): void;
  onReload(active: boolean): void;
  onWeaponSelect(index: number): void;
}

interface StickCallbacks {
  onEnd?(released: boolean): void;
  onDrag?(event: PointerEvent, dx: number, dy: number, travel: number): boolean;
  /** nx/ny 为单位方向，strength 为 0-1 的偏移比例。 */
  onChange(nx: number, ny: number, strength: number): void;
}

interface StickHandle {
  readonly active: boolean;
  reset(): void;
  setLabel(text: string): void;
}

const MOVE_DEADZONE = 0.18;
const AIM_DEADZONE = 0.12;
const FIRE_THRESHOLD = 0.35;

function suppress(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

function createStick(
  parent: HTMLElement,
  variant: "move" | "aim",
  callbacks: StickCallbacks,
): StickHandle {
  const base = element("div", `bf-touch-stick bf-touch-stick--${variant}`);
  base.setAttribute("role", "group");
  const knob = element("div", "bf-touch-stick-knob");
  const label = element(
    "span",
    "bf-touch-stick-label",
    variant === "move" ? t("touch.move") : t("touch.aim"),
  );
  base.append(knob, label);
  parent.appendChild(base);

  let pointerId: number | null = null;
  let centerX = 0;
  let centerY = 0;
  let travel = 48;

  const reset = (): void => {
    pointerId = null;
    knob.style.transform = "translate(0px, 0px)";
    base.classList.remove("is-active");
    callbacks.onEnd?.(false);
    callbacks.onChange(0, 0, 0);
  };

  const update = (event: PointerEvent): void => {
    const dx = event.clientX - centerX;
    const dy = event.clientY - centerY;
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(1, distance / travel);
    const nx = distance > 0 ? dx / distance : 0;
    const ny = distance > 0 ? dy / distance : 0;
    const offset = Math.min(distance, travel);

    knob.style.transform = `translate(${nx * offset}px, ${ny * offset}px)`;
    if (!callbacks.onDrag?.(event, dx, dy, travel))
      callbacks.onChange(nx, ny, strength);
  };

  base.addEventListener("pointerdown", (event) => {
    if (pointerId !== null) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    suppress(event);
    const rect = base.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerId = event.pointerId;
    centerX = rect.left + rect.width / 2;
    centerY = rect.top + rect.height / 2;
    travel = rect.width * 0.34;
    base.classList.add("is-active");
    try {
      base.setPointerCapture(event.pointerId);
    } catch {
      // 某些旧浏览器不支持捕获，pointerup 依然会送达。
    }
    update(event);
  });

  base.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointerId) return;
    suppress(event);
    update(event);
  });

  const finish = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return;
    suppress(event);
    try {
      base.releasePointerCapture(event.pointerId);
    } catch {
      // 已释放时忽略。
    }
    if (event.type === "pointerup" && callbacks.onDrag) {
      const dx = event.clientX - centerX,
        dy = event.clientY - centerY;
      if (callbacks.onDrag(event, dx, dy, travel)) callbacks.onEnd?.(true);
    }
    reset();
  };

  base.addEventListener("lostpointercapture", finish);
  base.addEventListener("pointerup", finish);
  base.addEventListener("pointercancel", finish);

  return {
    get active() {
      return pointerId !== null;
    },
    reset,
    setLabel: (text: string) => {
      label.textContent = text;
      base.setAttribute("aria-label", text);
    },
  };
}

interface HoldHandle {
  release(): void;
  cleanup(): void;
  setLabel(text: string): void;
}

/** 按住生效的按钮。 */
function createHoldButton(
  parent: HTMLElement,
  className: string,
  label: string,
  onHold: (active: boolean) => void,
): HoldHandle {
  const button = element("button", `bf-touch-button ${className}`, label);
  button.type = "button";
  parent.appendChild(button);

  let pointerId: number | null = null;
  const abort = new AbortController();

  const release = (): void => {
    if (pointerId === null) return;
    const id = pointerId;
    pointerId = null;
    button.classList.remove("is-held");
    try {
      button.releasePointerCapture(id);
    } catch {
      // 已释放时忽略。
    }
    onHold(false);
  };

  button.addEventListener("pointerdown", (event) => {
    if (pointerId !== null) return;
    suppress(event);
    pointerId = event.pointerId;
    button.classList.add("is-held");
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      // 忽略不支持捕获的浏览器。
    }
    onHold(true);
  });

  button.addEventListener("pointerup", (event) => {
    if (event.pointerId !== pointerId) return;
    suppress(event);
    release();
  });
  button.addEventListener("pointercancel", release);
  window.addEventListener("blur", release, { signal: abort.signal });

  return {
    release,
    setLabel: (text: string) => {
      button.textContent = text;
    },
    cleanup: () => {
      release();
      abort.abort();
    },
  };
}

export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly moveStick: StickHandle;
  private readonly aimStick: StickHandle;
  private driving = false;
  private readonly blockButton: HoldHandle;
  private readonly reloadButton: HoldHandle;
  private readonly weaponToggle = element(
    "button",
    "bf-touch-button bf-touch-button--switch",
  );
  private readonly weapons = element("div", "bf-touch-weapons");
  private readonly cancelPicker = element("button", "bf-picker-cancel");
  private readonly weaponButtons: HTMLButtonElement[] = [];
  private readonly cleanups: Array<() => void> = [];
  private readonly holdHandles: HoldHandle[] = [];
  private readonly windowAbort = new AbortController();
  private readonly unsubscribeLanguage: () => void;

  private mounted = false;
  private activeWeapon = -1;
  private skin = 0;
  private mana = 100;
  private overlaySuspended = false;
  private playable = true;

  constructor(private readonly handlers: TouchControlHandlers) {
    const root = element("div", "bf-touch-controls");
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", t("touch.aria"));
    this.root = root;

    this.moveStick = createStick(root, "move", {
      onChange: (nx, ny, strength) => {
        if (strength <= MOVE_DEADZONE) {
          this.handlers.onMove(0, 0);
          return;
        }
        const scale = Math.min(
          1,
          (strength - MOVE_DEADZONE) / (1 - MOVE_DEADZONE),
        );
        this.handlers.onMove(nx * scale, ny * scale);
      },
    });

    const cancel = element("div", "bf-throw-cancel");
    root.append(cancel);
    let throwing = false,
      range = 0;
    this.aimStick = createStick(root, "aim", {
      onDrag: (event, dx, dy, travel) => {
        if (!releaseWeapon(this.activeWeapon)) return false;
        throwing = true;
        root.classList.add("throwing");
        const rect = cancel.getBoundingClientRect();
        const cancelled =
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom;
        cancel.classList.toggle("armed", cancelled);
        cancel.textContent = "× " + t("touch.cancel");
        const strength = Math.min(1, Math.hypot(dx, dy) / (travel * 1.55));
        range = cancelled || strength < AIM_DEADZONE ? 0 : strength;
        if (range > 0) this.handlers.onAim(Math.atan2(dy, dx));
        this.handlers.onThrow(range, false);
        return true;
      },
      onEnd: (released) => {
        if (!throwing) return;
        throwing = false;
        root.classList.remove("throwing");
        this.handlers.onThrow(released ? range : 0, released && range > 0);
      },
      onChange: (nx, ny, strength) => {
        if (releaseWeapon(this.activeWeapon)) return;
        if (strength <= AIM_DEADZONE) {
          this.handlers.onAttack(false);
          return;
        }
        this.handlers.onAim(Math.atan2(ny, nx));

        this.handlers.onAttack(strength >= FIRE_THRESHOLD);
      },
    });

    const block = createHoldButton(
      root,
      "bf-touch-button--block",
      t("touch.block"),
      (active) => {
        this.handlers.onBlock(active);
      },
    );
    const reload = createHoldButton(
      root,
      "bf-touch-button--reload",
      t("touch.reload"),
      (active) => {
        this.handlers.onReload(active);
      },
    );
    this.blockButton = block;
    this.reloadButton = reload;
    this.holdHandles.push(block, reload);
    this.cleanups.push(block.cleanup, reload.cleanup);

    const { weapons, weaponToggle } = this;
    weaponToggle.type = "button";
    weaponToggle.setAttribute("aria-controls", "bf-weapon-list");
    weaponToggle.addEventListener("click", () =>
      this.setPickerOpen(!!weapons.hidden),
    );
    weapons.id = "bf-weapon-list";
    weapons.setAttribute("role", "group");
    this.cancelPicker.type = "button";
    this.cancelPicker.onclick = () => this.setPickerOpen(false);
    this.setPickerOpen(false);
    root.append(weaponToggle, weapons);
    const signal = this.windowAbort.signal;
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (weapons.hidden || !(event.target instanceof Node)) return;
        if (
          !weapons.contains(event.target) &&
          !root
            .querySelector(".bf-touch-stick--move")
            ?.contains(event.target) &&
          !weaponToggle.contains(event.target)
        )
          this.setPickerOpen(false);
      },
      { signal, capture: true },
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.code !== "Escape" || weapons.hidden) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        this.setPickerOpen(false);
        weaponToggle.focus({ preventScroll: true });
      },
      { signal, capture: true },
    );
    this.refreshLanguage();
    window.addEventListener("blur", () => this.reset(), {
      signal: this.windowAbort.signal,
    });
    this.unsubscribeLanguage = i18n.onLanguageChange(() =>
      this.refreshLanguage(),
    );
  }

  public mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    document.body.appendChild(this.root);
    this.setSuspended(false);
  }

  public destroy(): void {
    this.unsubscribeLanguage();
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.windowAbort.abort();
    this.root.remove();
    this.mounted = false;
  }

  private refreshLanguage(): void {
    this.root.setAttribute("aria-label", t("touch.aria"));
    this.moveStick.setLabel(t("touch.move"));
    this.aimStick.setLabel(
      t(releaseWeapon(this.activeWeapon) ? "touch.release" : "touch.aim"),
    );
    this.blockButton.setLabel(t(this.driving ? "touch.brake" : "touch.block"));
    this.reloadButton.setLabel(t("touch.reload"));
    this.weaponToggle.textContent = t("help.weapons");
    this.weaponToggle.setAttribute("aria-label", t("help.weapons"));
    this.weapons.setAttribute("aria-label", t("help.weapons"));
    this.buildPicker();
  }

  private buildPicker(): void {
    this.weapons.replaceChildren();
    this.weaponButtons.length = 0;
    loadout(this.skin).forEach((id, i) => {
      const button = element("button", "bf-touch-weapon", weaponShortName(id));
      button.type = "button";
      button.dataset.weapon = String(id);
      const cost = getWeapon(id).manaCost;
      if (cost)
        button.append(
          element("span", "bf-touch-cost", t("mage.mana", { n: cost })),
        );
      button.addEventListener("click", () => {
        this.handlers.onWeaponSelect(i + 1);
        this.setPickerOpen(false);
      });
      this.weapons.appendChild(button);
      this.weaponButtons.push(button);
    });
    this.cancelPicker.textContent = t("common.cancel");
    this.weapons.append(this.cancelPicker);
    this.updatePicker();
  }

  private updatePicker() {
    const ids = loadout(this.skin);
    this.weaponButtons.forEach((button, i) => {
      const id = ids[i];
      button.setAttribute("aria-pressed", String(this.activeWeapon === id));
      button.classList.toggle(
        "low-mana",
        this.mana < (getWeapon(id).manaCost ?? 0),
      );
    });
  }

  /** 菜单/结算界面打开时停用并隐藏，关闭后恢复。 */
  public setSuspended(suspended: boolean): void {
    if (this.overlaySuspended === suspended) return;
    this.overlaySuspended = suspended;
    this.syncVisibility();
  }

  /** 等待、倒计时、阵亡时让出屏幕；复活/开局后恢复。 */
  public setPlayable(playable: boolean): void {
    if (this.playable === playable) return;
    this.playable = playable;
    this.syncVisibility();
  }

  private syncVisibility(): void {
    const hidden = this.overlaySuspended || !this.playable;
    this.root.classList.toggle("is-hidden", hidden);
    if (hidden) this.reset();
  }

  private setPickerOpen(open: boolean): void {
    if (open) {
      if (this.aimStick.active) this.aimStick.reset();
      for (const hold of this.holdHandles) hold.release();
    }
    this.root.classList.toggle("picking", open);
    this.weapons.hidden = !open;
    this.weaponToggle.setAttribute("aria-expanded", String(open));
  }

  public reset(): void {
    this.setPickerOpen(false);
    this.moveStick.reset();
    this.aimStick.reset();
    for (const handle of this.holdHandles) handle.release();
  }

  public setDriving(driving: boolean) {
    if (this.driving === driving) return;
    this.driving = driving;
    this.blockButton.release();
    this.blockButton.setLabel(t(driving ? "touch.brake" : "touch.block"));
  }

  public setWeaponIndex(
    index: number,
    skin = weaponOwner(index),
    mana = 100,
  ): void {
    const changed = this.skin !== skin;
    if (!changed && index === this.activeWeapon) {
      if (mana !== this.mana) {
        this.mana = mana;
        this.updatePicker();
      }
      return;
    }
    const mounted = index === VEHICLE_WEAPON_INDEX;
    this.root.classList.toggle("mounted-weapon", mounted);
    if (mounted) {
      this.reloadButton.release();
      this.setPickerOpen(false);
    }
    if (releaseWeapon(index) || releaseWeapon(this.activeWeapon)) {
      this.aimStick.reset();
      this.root.classList.toggle("grenade", releaseWeapon(index));
      this.aimStick.setLabel(
        t(releaseWeapon(index) ? "touch.release" : "touch.aim"),
      );
    }
    this.activeWeapon = index;
    this.mana = mana;
    if (changed) {
      this.skin = skin;
      this.reloadButton.release();
      this.root.classList.toggle("no-reload", skin !== 0);
      this.setPickerOpen(false);
      this.buildPicker();
    } else this.updatePicker();
  }
}
