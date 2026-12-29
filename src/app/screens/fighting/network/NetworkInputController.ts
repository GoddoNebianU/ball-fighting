/**
 * 网络对战输入控制器。
 * - WASD / Space / J / 鼠标左键 / 1-6 与 U K L I / R
 * - 鼠标屏幕坐标 -> 世界坐标，瞄准从本地预测位置指向指针
 * - 60Hz 心跳 + 输入变化立即发送，seq 从 1 单调递增
 */

import {
  createEmptyInput,
  type GameStatus,
  type MoveInput,
} from "@shared/sim/types";
import {
  DRAW,
  HEW,
  AEGIS,
  COMMAND,
  FIRE_WALL,
  releaseWeapon,
  placesField,
  getWeapon,
  DEFAULT_WEAPON_INDEX,
  loadout,
  isLob,
} from "@shared/sim/weapons";

const SEND_INTERVAL_SECONDS = 1 / 60;

const WEAPON_KEYS: Readonly<Record<string, number>> = {
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
  Digit4: 4,
  Digit5: 5,
  Digit6: 6,
  Digit7: 7,
  KeyU: 1,
  KeyK: 2,
  KeyL: 3,
  KeyI: 4,
};

const PREVENT_DEFAULT_CODES = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

function isTypingTarget(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return false;
}

export class NetworkInputController {
  private readonly keysDown = new Set<string>();

  private attackKey = false;
  private attackMouse = false;
  private attackLatchUntil = 0;
  private pendingAttack = false;
  private blockKey = false;
  private reloadKey = false;
  // Preserve short taps even if both pointer events arrive between frames.
  private interactUntil = 0;
  private skin = 0;
  private weaponIndex = DEFAULT_WEAPON_INDEX;

  public yaw = 0;
  private orbit?: { id: number; x: number };
  private preventMenu = (e: Event) => e.preventDefault();
  public turn(dt: number) {
    if (this.suspended) return;
    this.yaw +=
      (Number(this.keysDown.has("KeyC")) - Number(this.keysDown.has("KeyQ"))) *
      dt *
      2.25;
  }
  private pointerX = 0;
  private pointerY = 0;
  private hasPointer = false;

  private touchMoveX = 0;
  private touchMoveY = 0;
  private tankDriver = false;
  private get charging(): boolean {
    return this.activeWeapon === HEW || this.activeWeapon === AEGIS;
  }
  private get aimedBlast(): boolean {
    return (
      !this.tankDriver &&
      (isLob(this.weaponIndex) ||
        this.weaponIndex === FIRE_WALL ||
        this.weaponIndex === COMMAND)
    );
  }
  public get activeWeapon() {
    return this.tankDriver ? 7 : this.weaponIndex;
  }
  private get throwLimit() {
    return this.activeWeapon === COMMAND
      ? 460
      : getWeapon(this.activeWeapon).range;
  }
  public throwPreview = 0;
  private stickRange = 0;
  private releaseUntil = 0;
  private releaseRange = 0;
  private releaseAngle: number | null = null;
  public setTankDriver(active: boolean): void {
    if (active !== this.tankDriver) {
      this.cancelThrow();
      this.tankDriver = active;
    }
  }
  private latchAttack() {
    this.pendingAttack = true;
    this.attackLatchUntil = performance.now() + 120;
  }

  private cancelThrow(): void {
    this.stickRange = 0;
    this.throwPreview = 0;
    this.releasedShot = undefined;
    this.releaseUntil = 0;
    this.pendingAttack = false;
    this.attackLatchUntil = 0;
    this.attackKey = false;
    this.attackMouse = false;
    this.touchAttack = false;
  }
  public setThrow(strength: number, release: boolean): void {
    if (this.suspended || !releaseWeapon(this.activeWeapon)) return;
    this.throwPreview =
      strength > 0 ? Math.max(50, strength * this.throwLimit) : 0;
    this.stickRange = this.throwPreview;
    this.markChanged();
    if (release && this.throwPreview) this.releaseThrow(this.touchAim);
  }
  private releaseThrow(angle: number | null): void {
    this.releasedShot = undefined;
    this.releaseRange = this.throwPreview;
    this.releaseAngle = angle;
    this.releaseUntil = performance.now() + 120;
    this.throwPreview = 0;
    this.markChanged();
  }
  public resolveAim?: (
    angle: number,
    touch: boolean,
    x: number,
    y: number,
    weapon: number,
    stickRange: number,
  ) => { aim: number; slope: number; distance: number; locked: boolean };
  public slope = 0;
  public lockDistance = 0;
  private releasedShot?: { aim: number; slope: number; range: number };
  private touchAim: number | null = null;
  private touchAttack = false;
  private touchBlock = false;
  private touchReload = false;

  private viewportW = 1;
  private viewportH = 1;

  private seq = 1;
  private lastSentSeq = 0;
  private accumulator = 0;
  private lastSentInput: MoveInput | null = null;
  private pendingImmediate = true;

  private attached = false;
  private suspended = false;
  private destroyed = false;
  private canvas: HTMLCanvasElement | null = null;

  constructor(
    private readonly sendInput: (seq: number, input: MoveInput) => void,
  ) {}

  public attach(): void {
    if (this.attached || this.destroyed) return;
    this.attached = true;
    this.canvas = document.querySelector("#pixi-container canvas:last-child");

    this.canvas?.addEventListener("contextmenu", this.preventMenu);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handleBlur);
    window.addEventListener("blur", this.handleBlur);
    document.addEventListener("visibilitychange", this.handleVisibility);
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.detach();
  }

  public detach(): void {
    if (!this.attached) return;
    this.attached = false;

    this.canvas?.removeEventListener("contextmenu", this.preventMenu);
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handleBlur);
    window.removeEventListener("blur", this.handleBlur);
    document.removeEventListener("visibilitychange", this.handleVisibility);
    this.clearKeys();
  }

  /** 聊天/弹窗打开时暂停输入。 */
  public setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.clearKeys();
    this.pendingImmediate = true;
  }

  public setViewport(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
  }

  public setDefaultPointer(x: number, y: number): void {
    if (this.hasPointer) return;
    this.pointerX = x;
    this.pointerY = y;
    this.hasPointer = true;
  }

  /** 最近一次已发送的输入序号；用于本地预测回放。 */
  public getLastSentSeq(): number {
    return this.lastSentSeq;
  }

  /** Seed the outgoing sequence after a page reload / session resume. */
  public syncSeq(serverSeq: number): void {
    if (!Number.isFinite(serverSeq)) return;
    if (serverSeq >= this.seq) {
      this.seq = Math.floor(serverSeq) + 1;
      this.lastSentSeq = Math.max(this.lastSentSeq, Math.floor(serverSeq));
      this.lastSentInput = null;
      this.pendingImmediate = true;
    }
  }

  public getPointer(): { x: number; y: number } {
    return { x: this.pointerX, y: this.pointerY };
  }

  /** 触屏右摇杆是否正在给出瞄准方向。 */
  public hasTouchAim(): boolean {
    return this.touchAim !== null;
  }

  public setTouchMove(x: number, y: number): void {
    const nextX = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
    const nextY = Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0;
    if (nextX === this.touchMoveX && nextY === this.touchMoveY) return;
    this.touchMoveX = nextX;
    this.touchMoveY = nextY;
    this.markChanged();
  }

  public setTouchAim(angle: number | null): void {
    this.touchAim = angle === null || !Number.isFinite(angle) ? null : angle;
  }

  public setTouchAttack(active: boolean): void {
    if (this.touchAttack === active) return;
    this.touchAttack = active;
    if (active) this.latchAttack();
    this.markChanged();
  }

  public setTouchBlock(active: boolean): void {
    if (this.touchBlock === active) return;
    this.touchBlock = active;
    this.markChanged();
  }

  public setTouchReload(active: boolean): void {
    if (this.touchReload === active) return;
    this.touchReload = active;
    this.markChanged();
  }

  public action(key: "KeyE", active: boolean): void {
    if (active && !this.suspended) {
      this.keysDown.add(key);
      this.interactUntil = performance.now() + 90;
    } else this.keysDown.delete(key);
    this.markChanged();
  }
  private respawning = false;
  private respawnSkin?: number;
  public setRespawning(active: boolean) {
    if (this.respawning === active) return;
    this.respawning = active;
    this.respawnSkin = undefined;
    this.clearKeys();
    this.cancelThrow();
    this.pendingAttack = false;
  }
  public get requestedCharacter() {
    return this.respawnSkin;
  }
  public chooseRespawnCharacter(id: number) {
    if (!this.respawning || this.suspended || this.destroyed) return;
    this.respawnSkin = id;
    // Avoid waiting for another (possibly slow) render frame at the end of the countdown.
    this.sendInput(this.seq, {
      ...createEmptyInput(),
      weaponIndex: this.weaponIndex,
      respawnSkin: id,
    });
    this.lastSentSeq = this.seq++;
    this.markChanged();
  }
  public setCharacter(skin: number, selected = DEFAULT_WEAPON_INDEX) {
    if (skin === this.skin) return;
    this.cancelThrow();
    this.pendingAttack = false;
    this.skin = skin;
    const ids = loadout(skin);
    this.weaponIndex = ids.includes(selected) ? selected : ids[0];
    this.markChanged();
  }

  public setWeaponIndex(index: number): void {
    const next = loadout(this.skin)[index - 1];
    if (next === undefined) return;
    if (next === this.weaponIndex) return;
    this.pendingAttack = false;
    this.attackLatchUntil = 0;
    if (releaseWeapon(next) || releaseWeapon(this.weaponIndex))
      this.cancelThrow();
    this.weaponIndex = next;
    this.markChanged();
  }

  public clearKeys(): void {
    this.cancelThrow();
    this.orbit = undefined;
    this.keysDown.clear();
    this.interactUntil = 0;
    this.attackKey = false;
    this.attackMouse = false;
    this.attackLatchUntil = 0;
    this.blockKey = false;
    this.reloadKey = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchAttack = false;
    this.touchBlock = false;
    this.touchReload = false;
    this.accumulator = 0;
    this.pendingImmediate = true;
  }

  /**
   * 每帧调用。返回本帧用于本地预测的输入。
   */
  public update(
    dt: number,
    origin: { x: number; y: number },
    worldOffset: { x: number; y: number; scale: number },
    status: GameStatus,
  ): MoveInput {
    const input = this.buildInput(origin, worldOffset);
    if (this.respawning)
      Object.assign(input, {
        respawnSkin: this.respawnSkin,
        moveX: 0,
        moveY: 0,
        attack: false,
        block: false,
        interact: false,
        reload: false,
        throwRange: 0,
      });

    if (this.destroyed) return input;

    if (this.suspended) {
      const neutral: MoveInput = {
        ...input,
        moveX: 0,
        moveY: 0,
        attack: false,
        block: false,
        reload: false,
        interact: false,
        upgrade: false,
      };
      if (
        this.pendingImmediate &&
        (status === "playing" || status === "finished")
      ) {
        this.sendInput(this.seq, neutral);
        this.lastSentSeq = this.seq;
        this.seq += 1;
        this.accumulator = 0;
        this.pendingImmediate = false;
        this.lastSentInput = neutral;
      }
      return neutral;
    }

    if (status !== "playing" && status !== "finished") {
      this.accumulator = 0;
      this.lastSentInput = null;
      return input;
    }

    this.accumulator += dt;
    const changed =
      this.lastSentInput === null || this.differs(this.lastSentInput, input);

    if (
      changed ||
      this.pendingImmediate ||
      this.accumulator >= SEND_INTERVAL_SECONDS
    ) {
      this.sendInput(this.seq, input);
      this.pendingAttack = false;
      this.lastSentSeq = this.seq;
      this.seq += 1;
      this.accumulator = 0;
      this.pendingImmediate = false;
      this.lastSentInput = input;
    }

    return input;
  }

  private buildInput(
    origin: { x: number; y: number },
    worldOffset: { x: number; y: number; scale: number },
  ): MoveInput {
    let moveX = this.touchMoveX;
    let moveY = this.touchMoveY;
    if (this.keysDown.has("KeyD")) moveX += 1;
    if (this.keysDown.has("KeyA")) moveX -= 1;
    if (this.keysDown.has("KeyS")) moveY += 1;
    if (this.keysDown.has("KeyW")) moveY -= 1;
    moveX = Math.max(-1, Math.min(1, moveX));
    moveY = Math.max(-1, Math.min(1, moveY));

    let aim = 0;
    let cursorDistance = this.throwLimit;
    if (this.touchAim !== null) {
      aim = this.touchAim;
    } else if (this.hasPointer) {
      const scale = worldOffset.scale > 0 ? worldOffset.scale : 1;
      const worldX = (this.pointerX - worldOffset.x) / scale;
      const worldY = (this.pointerY - worldOffset.y) / scale;
      aim = Math.atan2(worldY - origin.y, worldX - origin.x);
      cursorDistance = Math.max(
        50,
        Math.min(
          this.throwLimit,
          Math.hypot(worldX - origin.x, worldY - origin.y),
        ),
      );
    }

    if (this.aimedBlast && this.touchAim === null)
      this.throwPreview =
        this.attackKey || this.attackMouse ? cursorDistance : 0;
    // Preserve a tap through a slow render frame, but expire stalled inputs.
    const now = performance.now();
    const released =
      releaseWeapon(this.activeWeapon) &&
      this.releaseUntil > 0 &&
      (now < this.releaseUntil ||
        (!this.releasedShot && now < this.releaseUntil + 380));
    if (released && this.releaseAngle === null) {
      this.releaseAngle = aim;
      this.releaseRange = cursorDistance;
    }
    const touch = this.touchAim !== null;
    const result = this.resolveAim?.(
      released ? (this.releaseAngle ?? aim) : aim,
      touch,
      (this.pointerX - worldOffset.x) / worldOffset.scale,
      (this.pointerY - worldOffset.y) / worldOffset.scale,
      this.activeWeapon,
      (this.aimedBlast || placesField(this.activeWeapon)) && touch
        ? this.stickRange
        : 0,
    );
    this.lockDistance = touch && result?.locked ? result.distance : 0;
    if (result) {
      aim = result.aim;
      this.slope = result.slope;
      if (this.aimedBlast && touch && !result.locked && this.throwPreview)
        this.throwPreview = this.stickRange;
      if (this.aimedBlast && (!touch || result.locked)) {
        const range = Math.max(50, Math.min(this.throwLimit, result.distance));
        if (this.throwPreview) this.throwPreview = range;
        if (released) this.releaseRange = range;
      }
    } else if (released) aim = this.releaseAngle ?? aim;
    if (released) {
      this.releasedShot ??= {
        aim,
        slope: this.slope,
        range: this.releaseRange,
      };
      ({
        aim,
        slope: this.slope,
        range: this.releaseRange,
      } = this.releasedShot);
    }
    return {
      moveX: Math.cos(this.yaw) * moveX - Math.sin(this.yaw) * moveY,
      moveY: Math.sin(this.yaw) * moveX + Math.cos(this.yaw) * moveY,
      aim,
      slope: this.slope,
      throwRange:
        released && (this.aimedBlast || placesField(this.activeWeapon))
          ? this.releaseRange
          : 0,
      touchDraw:
        this.charging || (touch && this.activeWeapon === DRAW)
          ? touch
            ? this.throwPreview > 0
            : this.attackKey || this.attackMouse
          : undefined,
      attack:
        this.charging ||
        this.aimedBlast ||
        (touch && releaseWeapon(this.activeWeapon))
          ? released
          : this.attackKey ||
            this.attackMouse ||
            this.touchAttack ||
            now < this.attackLatchUntil ||
            (this.pendingAttack && now < this.attackLatchUntil + 380),
      block: this.blockKey || this.touchBlock,
      weaponIndex: this.weaponIndex,
      interact:
        this.keysDown.has("KeyE") || performance.now() < this.interactUntil,
      upgrade: false,
      reload: this.reloadKey || this.touchReload,
    };
  }

  private differs(a: MoveInput, b: MoveInput): boolean {
    return (
      a.moveX !== b.moveX ||
      a.moveY !== b.moveY ||
      a.attack !== b.attack ||
      a.touchDraw !== b.touchDraw ||
      a.block !== b.block ||
      a.respawnSkin !== b.respawnSkin ||
      a.weaponIndex !== b.weaponIndex ||
      a.interact !== b.interact ||
      a.upgrade !== b.upgrade ||
      a.reload !== b.reload
    );
  }

  private markChanged(): void {
    this.pendingImmediate = true;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.destroyed || this.suspended) return;
    if (isTypingTarget(event.target)) return;

    if (PREVENT_DEFAULT_CODES.has(event.code)) {
      event.preventDefault();
    }

    if (this.respawning) {
      const digit = /^(?:Digit|Numpad)([1-8])$/.exec(event.code);
      if (digit && !event.repeat)
        this.chooseRespawnCharacter(
          [0, 4, 5, 6, 7, 8, 9, 10][Number(digit[1]) - 1],
        );
      return;
    }
    const weapon = WEAPON_KEYS[event.code];
    if (weapon !== undefined) {
      this.setWeaponIndex(weapon);
    }

    if (event.code === "KeyJ" && !this.attackKey) {
      this.attackKey = true;
      this.latchAttack();
      this.markChanged();
    } else if (event.code === "Space" && !this.blockKey) {
      this.blockKey = true;
      this.markChanged();
    } else if (event.code === "KeyR" && !this.reloadKey) {
      this.reloadKey = true;
      this.markChanged();
    }

    if (event.code === "KeyE" && !event.repeat) this.action(event.code, true);
    if (
      event.code === "KeyQ" ||
      event.code === "KeyC" ||
      event.code === "KeyW" ||
      event.code === "KeyA" ||
      event.code === "KeyS" ||
      event.code === "KeyD"
    ) {
      if (!this.keysDown.has(event.code)) {
        this.keysDown.add(event.code);
        this.markChanged();
      }
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    if (this.destroyed) return;

    if (event.code === "KeyJ" && this.attackKey) {
      if (this.aimedBlast || this.charging) this.releaseThrow(null);
      this.attackKey = false;
      this.markChanged();
    } else if (event.code === "Space" && this.blockKey) {
      this.blockKey = false;
      this.markChanged();
    } else if (event.code === "KeyR" && this.reloadKey) {
      this.reloadKey = false;
      this.markChanged();
    }

    if (this.keysDown.delete(event.code)) {
      this.markChanged();
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (this.orbit?.id === event.pointerId) {
      this.yaw += (event.clientX - this.orbit.x) * 0.008;
      this.orbit.x = event.clientX;
      if (event.pointerType !== "touch") this.updatePointer(event);
      return;
    }
    if (this.destroyed || event.pointerType === "touch") return;
    this.touchAim = null;
    this.updatePointer(event);
  };

  private handlePointerDown = (event: PointerEvent): void => {
    if (this.respawning) return;
    if (this.destroyed || this.suspended) return;
    if (event.pointerType === "touch" || event.button === 2) {
      if (event.target === this.canvas && !this.orbit) {
        if (this.aimedBlast && this.attackMouse) this.cancelThrow();
        this.orbit = { id: event.pointerId, x: event.clientX };
        this.canvas?.setPointerCapture(event.pointerId);
      }
      return;
    }
    if (event.button !== 0) return;
    if (!(event.target instanceof HTMLCanvasElement)) return;

    this.touchAim = null;
    this.updatePointer(event);
    this.latchAttack();
    if (!this.attackMouse) {
      this.attackMouse = true;
      this.markChanged();
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (this.orbit?.id === event.pointerId) {
      this.orbit = undefined;
      if (event.pointerType !== "touch") this.updatePointer(event);
      if (event.pointerType === "touch" || event.button !== 0) return;
    }
    if (this.destroyed || event.pointerType === "touch") return;
    if (event.button !== 0) return;
    if (this.attackMouse) {
      if (this.aimedBlast || this.charging) {
        this.touchAim = null;
        this.updatePointer(event);
        this.releaseThrow(null);
      }
      this.attackMouse = false;
      this.markChanged();
    }
  };

  private handleBlur = (): void => {
    this.clearKeys();
    this.markChanged();
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.clearKeys();
      this.markChanged();
    }
  };

  private updatePointer(event: PointerEvent): void {
    const rect = this.canvas?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const scaleX = this.viewportW / rect.width;
      const scaleY = this.viewportH / rect.height;
      this.pointerX = (event.clientX - rect.left) * scaleX;
      this.pointerY = (event.clientY - rect.top) * scaleY;
    } else {
      this.pointerX = event.clientX;
      this.pointerY = event.clientY;
    }
    this.hasPointer = true;
  }
}
