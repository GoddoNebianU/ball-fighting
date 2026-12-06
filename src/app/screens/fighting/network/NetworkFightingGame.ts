/**
 * 服务器权威的多人对战渲染层。
 *
 * 职责：
 * - 只根据 NetworkClient.snapshot 创建/更新/移除实体
 * - 本地移动预测 + 软校正，远程实体时间插值
 * - 相机跟随、HUD、特效、倒计时、复活、结算
 * - 完整订阅/退订，可被 Pixi Navigation 池复用
 */

import { Container } from "pixi.js";
import type { DestroyOptions } from "pixi.js";
import type {
  GameEventsPayload,
  GameOverPayload,
  GameStartedPayload,
  GameStartingPayload,
  RoomClosedPayload,
} from "@shared/net/protocol";
import { ARENA } from "@shared/sim/config";
import type {
  GameSnapshot,
  GameStatus,
  PlayerSnapshot,
  SimEvent,
} from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import { engine } from "../../../getEngine";
import { NetworkClient } from "../../../multiplayer/NetworkClient";
import { isTouchDevice } from "../../../utils/device";
import { BulletView } from "./BulletView";
import { HealthPackView } from "./HealthPackView";
import { LocalPredictor } from "./LocalPredictor";
import { NetworkArena } from "./NetworkArena";
import { NetworkEffects } from "./NetworkEffects";
import { NetworkHud } from "./NetworkHud";
import { NetworkInputController } from "./NetworkInputController";
import {
  GameMenuOverlay,
  GameOverOverlay,
  type GameOverScore,
} from "./NetworkOverlays";
import { NETWORK_THEME } from "./NetworkTheme";
import { PlayerView } from "./PlayerView";
import { TouchControls } from "./TouchControls";

const MAX_FRAME_DT = 0.05;

export class NetworkFightingGame extends Container {
  public readonly isNetworkMode = true;

  private readonly worldContainer = new Container();
  private readonly packLayer = new Container();
  private readonly bulletLayer = new Container();
  private readonly playerLayer = new Container();
  private readonly effectLayer = new NetworkEffects();
  private readonly arena = new NetworkArena();
  private readonly hud = new NetworkHud();
  private readonly overlayLayer = new Container();

  private readonly players = new Map<string, PlayerView>();
  private readonly bullets = new Map<string, BulletView>();
  private readonly packs = new Map<string, HealthPackView>();

  private readonly predictor = new LocalPredictor();
  private readonly input: NetworkInputController;
  private touchControls: TouchControls | null = null;

  private readonly unsubscribers: Array<() => void> = [];

  private viewportW = 1280;
  private viewportH = 720;
  private lastFrameAt = 0;
  private latestSnapshot: GameSnapshot | null = null;
  private snapshotReceivedAt = 0;
  private lastSnapshotStatus: GameStatus | null = null;
  private lastLocalShotPreviewAt = 0;
  private lastAttackInput = false;
  private localPlayerId: string | null = null;

  private gameOverPayload: GameOverPayload | null = null;
  private gameOverOverlay: GameOverOverlay | null = null;
  private gameMenuOverlay: GameMenuOverlay | null = null;
  private roomClosed = false;
  private navigating = false;
  private navigationTimer: number | null = null;

  private shakeRemaining = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;

  private activated = false;
  private disposed = false;

  constructor(
    private readonly client: NetworkClient = NetworkClient.getInstance(),
  ) {
    super();

    this.localPlayerId = client.playerId;
    this.input = new NetworkInputController((seq, input) => {
      this.client.sendInput(seq, input);
    });

    this.worldContainer.addChild(
      this.arena,
      this.packLayer,
      this.bulletLayer,
      this.playerLayer,
      this.effectLayer,
    );
    this.addChild(this.worldContainer, this.hud, this.overlayLayer);
  }

  public activate(): void {
    if (this.activated || this.disposed) return;
    this.activated = true;

    this.input.attach();
    this.subscribe();
    window.addEventListener("keydown", this.handleMenuKeyDown);
    this.setupTouchControls();

    this.localPlayerId = this.client.playerId;

    if (this.client.snapshot) {
      this.handleSnapshot(this.client.snapshot);
    }
    if (this.client.gameOver) {
      this.handleGameOver(this.client.gameOver);
    }

    this.hud.setViewport(this.viewportW, this.viewportH);
    this.applyCameraNow();
  }

  private setupTouchControls(): void {
    if (!isTouchDevice() || this.touchControls) return;

    this.input.setTouchAim(0);
    this.touchControls = new TouchControls({
      onMove: (x, y) => this.input.setTouchMove(x, y),
      onAim: (angle) => this.input.setTouchAim(angle),
      onAttack: (active) => this.input.setTouchAttack(active),
      onBlock: (active) => this.input.setTouchBlock(active),
      onReload: (active) => this.input.setTouchReload(active),
      onWeaponSelect: (index) => this.input.setWeaponIndex(index),
      onMenu: () => this.toggleGameMenu(),
    });
    this.touchControls.mount();
    this.hud.setTouchMode(true);
    this.hud.setCrosshairVisible(false);
  }

  public setViewport(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.input.setViewport(this.viewportW, this.viewportH);
    this.hud.setViewport(this.viewportW, this.viewportH);
    this.gameOverOverlay?.setViewport(this.viewportW, this.viewportH);
    this.gameMenuOverlay?.setViewport(this.viewportW, this.viewportH);
    this.input.setDefaultPointer(this.viewportW / 2, this.viewportH / 2);
    this.applyCameraNow();
  }

  public update(now: number): void {
    if (this.disposed) return;

    const dt =
      this.lastFrameAt > 0
        ? Math.min(MAX_FRAME_DT, Math.max(0, (now - this.lastFrameAt) / 1000))
        : 1 / 60;
    this.lastFrameAt = now;

    this.localPlayerId = this.client.playerId ?? this.localPlayerId;
    const status = this.client.status;
    const snapshot = this.latestSnapshot;
    const localSnapshot = this.getLocalPlayer(snapshot);

    const origin = this.predictor.isReady()
      ? this.predictor.getPosition()
      : localSnapshot
        ? { x: localSnapshot.x, y: localSnapshot.y }
        : { x: 0, y: 0 };

    const inputOffset = this.computeCameraOffset(origin);
    const input = this.input.update(dt, origin, inputOffset, status);

    if (
      status === "playing" &&
      localSnapshot &&
      !localSnapshot.isDead &&
      this.predictor.isReady()
    ) {
      this.previewLocalFire(input, localSnapshot, now);
      this.predictor.step(input, dt, this.input.getLastSentSeq());
    } else {
      this.lastAttackInput = input.attack;
    }

    const focus = this.predictor.isReady()
      ? this.predictor.getPosition()
      : origin;
    const camera = this.computeCameraOffset(focus);
    this.updateShake(dt);
    this.worldContainer.position.set(
      camera.x + this.shakeX(),
      camera.y + this.shakeY(),
    );

    this.updateViews(dt, now);

    const localPlayer = this.getLocalPlayer(snapshot);
    this.touchControls?.setWeaponIndex(localPlayer?.weaponIndex ?? -1);
    this.touchControls?.setPlayable(
      status === "playing" && !!localPlayer && !localPlayer.isDead,
    );

    this.updateBanner();

    this.hud.update(dt, {
      snapshot,
      status,
      roomName: this.client.roomName,
      connected: this.client.connected,
      localId: this.localPlayerId,
      pointer: this.input.getPointer(),
      estimatedServerTime: this.estimatedServerTime(now),
      now,
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.activated = false;

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;

    if (this.navigationTimer !== null) {
      window.clearTimeout(this.navigationTimer);
      this.navigationTimer = null;
    }

    window.removeEventListener("keydown", this.handleMenuKeyDown);
    this.closeGameMenu();
    this.input.destroy();
    this.touchControls?.destroy();
    this.touchControls = null;
    this.removeGameOverOverlay();
    this.clearEntities();
    this.effectLayer.clear();
    this.latestSnapshot = null;
    this.gameOverPayload = null;

    this.destroy({ children: true });
  }

  public override destroy(options?: DestroyOptions): void {
    if (!this.disposed) {
      this.dispose();
      return;
    }
    super.destroy(options);
  }

  /** 输入被窗口失焦时清空。 */
  public blur(): void {
    this.input.clearKeys();
  }

  private subscribe(): void {
    this.unsubscribers.push(
      this.client.on("game:snapshot", (data) => {
        this.handleSnapshot(data as GameSnapshot);
      }),
    );
    this.unsubscribers.push(
      this.client.on("game:events", (data) => {
        this.handleEvents(data as GameEventsPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("game:over", (data) => {
        this.handleGameOver(data as GameOverPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("game:starting", (data) => {
        this.handleStarting(data as GameStartingPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("game:started", (data) => {
        this.handleStarted(data as GameStartedPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("room:closed", (data) => {
        this.handleRoomClosed(data as RoomClosedPayload);
      }),
    );
  }

  private handleSnapshot(snapshot: GameSnapshot): void {
    if (this.disposed) return;

    const now = performance.now();
    const previousStatus = this.lastSnapshotStatus;

    if (
      snapshot.status === "playing" &&
      previousStatus !== null &&
      previousStatus !== "playing"
    ) {
      this.resetDynamic();
    }

    this.localPlayerId = this.client.playerId ?? this.localPlayerId;
    this.latestSnapshot = snapshot;
    this.snapshotReceivedAt = now;
    this.lastSnapshotStatus = snapshot.status;

    if (snapshot.status === "playing") {
      this.hud.hideCountdown();
    }

    this.syncEntities(snapshot, now);
    this.reconcilePrediction(snapshot);

    if (snapshot.status === "finished") {
      this.ensureGameOverFromSnapshot(snapshot);
    } else {
      this.removeGameOverOverlay();
    }
  }

  private handleStarting(payload: GameStartingPayload): void {
    this.closeGameMenu();
    this.resetDynamic();
    this.lastSnapshotStatus = "countdown";
    this.gameOverPayload = null;
    this.hud.showCountdown(payload.countdown);
  }

  private handleStarted(payload: GameStartedPayload): void {
    this.closeGameMenu();
    this.resetDynamic();
    this.lastSnapshotStatus = payload.status;
    this.gameOverPayload = null;
    this.roomClosed = false;
    this.navigating = false;
    this.hud.hideCountdown();
    if (payload.snapshot) {
      this.handleSnapshot(payload.snapshot);
    }
  }

  private handleGameOver(payload: GameOverPayload): void {
    if (this.disposed) return;
    this.closeGameMenu();
    this.gameOverPayload = payload;
    this.lastSnapshotStatus = "finished";
    this.hud.hideCountdown();
    this.touchControls?.setSuspended(true);
    this.showGameOver(payload);
  }

  private handleEvents(payload: GameEventsPayload): void {
    if (this.disposed || !payload || !Array.isArray(payload.events)) return;

    for (const event of payload.events) {
      this.handleSimEvent(event);
    }
  }

  private handleSimEvent(event: SimEvent): void {
    switch (event.type) {
      case "damage": {
        const color = getWeapon(event.weaponIndex).projectileColor;
        this.effectLayer.spawnHitSpark(event.x, event.y, color);
        if (event.targetId === this.localPlayerId) {
          this.hud.flashDamage();
          this.applyShake(7, 0.22);
        }
        break;
      }
      case "death": {
        const victim = this.latestSnapshot?.players.find(
          (player) => player.id === event.playerId,
        );
        this.effectLayer.spawnDeathBurst(
          event.x,
          event.y,
          victim?.color ?? NETWORK_THEME.colors.danger,
        );
        break;
      }
      case "respawn":
        this.effectLayer.spawnPickup(event.x, event.y);
        break;
      case "shot":
      case "melee":
        // 本地开火已经在输入帧即时预览；服务器确认事件只用于远程玩家，
        // 避免同一发子弹在 100ms 后重复闪一次。
        if (
          event.playerId === this.localPlayerId &&
          performance.now() - this.lastLocalShotPreviewAt < 220
        ) {
          break;
        }
        this.effectLayer.spawnMuzzleFlash(
          event.x,
          event.y,
          event.aim,
          event.weaponIndex,
        );
        break;
      case "pack_pickup":
        this.effectLayer.spawnPickup(event.x, event.y);
        break;
      default:
        break;
    }
  }

  private handleRoomClosed(payload: RoomClosedPayload): void {
    if (this.disposed) return;
    this.closeGameMenu();
    this.roomClosed = true;

    this.hud.hideCountdown();
    const reason =
      payload.reason === "host_left"
        ? "房主已离开"
        : payload.reason === "server_shutdown"
          ? "服务器已关闭"
          : "房间已结束";
    this.hud.setBanner(`房间已关闭（${reason}），即将返回大厅…`, "warning");
    this.scheduleLobbyNavigation(false, 1600);
  }

  private syncEntities(snapshot: GameSnapshot, now: number): void {
    const playerIds = new Set<string>();
    for (const player of snapshot.players) {
      playerIds.add(player.id);
      const isLocal = player.id === this.localPlayerId;
      let view = this.players.get(player.id);
      if (!view) {
        view = new PlayerView(player, isLocal);
        this.players.set(player.id, view);
        this.playerLayer.addChild(view);
      }
      view.applySnapshot(player, isLocal, now);
    }
    for (const [id, view] of this.players) {
      if (!playerIds.has(id)) {
        view.removeFromParent();
        view.destroy({ children: true });
        this.players.delete(id);
      }
    }

    const bulletIds = new Set<string>();
    for (const bullet of snapshot.bullets) {
      bulletIds.add(bullet.id);
      const view = this.bullets.get(bullet.id);
      if (!view) {
        const created = new BulletView(bullet, now);
        this.bullets.set(bullet.id, created);
        this.bulletLayer.addChild(created);
      } else {
        view.sync(bullet, now);
      }
    }
    for (const [id, view] of this.bullets) {
      if (!bulletIds.has(id)) {
        view.removeFromParent();
        view.destroy({ children: true });
        this.bullets.delete(id);
      }
    }

    const packIds = new Set<string>();
    for (const pack of snapshot.packs) {
      packIds.add(pack.id);
      if (!this.packs.has(pack.id)) {
        const view = new HealthPackView(pack);
        this.packs.set(pack.id, view);
        this.packLayer.addChild(view);
      }
    }
    for (const [id, view] of this.packs) {
      if (!packIds.has(id)) {
        view.removeFromParent();
        view.destroy({ children: true });
        this.packs.delete(id);
      }
    }
  }

  private reconcilePrediction(snapshot: GameSnapshot): void {
    const local = this.getLocalPlayer(snapshot);
    if (!local) {
      this.predictor.reset();
      return;
    }
    this.predictor.sync(local);
  }

  private updateViews(dt: number, now: number): void {
    for (const [id, view] of this.players) {
      const usePrediction =
        id === this.localPlayerId && this.predictor.isReady();
      if (usePrediction) {
        const position = this.predictor.getPosition();
        view.syncLocal(position.x, position.y, this.predictor.getAim());
      }
      view.update(dt, now, usePrediction);
    }

    for (const view of this.bullets.values()) {
      view.update(now, dt);
    }
    for (const view of this.packs.values()) {
      view.update(now);
    }
    this.effectLayer.update(dt);
  }

  /**
   * 本地开火即时反馈：不等服务器快照/事件，先画出枪口特效。
   * 伤害仍由服务器判定；这里只负责手感。
   */
  private previewLocalFire(
    input: { attack: boolean; block: boolean; aim: number },
    localSnapshot: PlayerSnapshot,
    now: number,
  ): void {
    const weapon = getWeapon(localSnapshot.weaponIndex);
    const hasAmmo = localSnapshot.ammo === -1 || localSnapshot.ammo > 0;
    const canFire =
      input.attack && !input.block && !localSnapshot.reloading && hasAmmo;
    const rising = input.attack && !this.lastAttackInput;
    const repeat = now - this.lastLocalShotPreviewAt >= weapon.cooldownMs;
    const ready = now - this.lastLocalShotPreviewAt >= weapon.cooldownMs * 0.9;

    if (canFire && ready && (rising || repeat)) {
      const position = this.predictor.getPosition();
      const muzzleX =
        position.x + Math.cos(input.aim) * (ARENA.playerRadius + 8);
      const muzzleY =
        position.y + Math.sin(input.aim) * (ARENA.playerRadius + 8);
      this.effectLayer.spawnMuzzleFlash(
        muzzleX,
        muzzleY,
        input.aim,
        localSnapshot.weaponIndex,
      );
      this.lastLocalShotPreviewAt = now;
    }
    this.lastAttackInput = input.attack;
  }

  private updateBanner(): void {
    if (this.roomClosed) return;

    if (!this.client.connected) {
      this.hud.setBanner("连接已断开，正在尝试重连…", "danger");
      return;
    }
    if (this.client.status === "waiting") {
      this.hud.setBanner("等待房主开始游戏…", "info");
      return;
    }
    this.hud.setBanner(null);
  }

  private handleMenuKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed || event.code !== "Escape") return;
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    event.preventDefault();
    this.toggleGameMenu();
  };

  private toggleGameMenu(): void {
    if (this.gameMenuOverlay) {
      this.closeGameMenu();
      return;
    }
    if (this.gameOverOverlay || this.roomClosed || this.navigating) return;

    const overlay = new GameMenuOverlay({
      onResume: () => this.closeGameMenu(),
      onLeave: () => {
        this.closeGameMenu();
        this.navigateToLobby(true);
      },
    });
    overlay.setViewport(this.viewportW, this.viewportH);
    this.overlayLayer.addChild(overlay);
    this.gameMenuOverlay = overlay;
    this.input.setSuspended(true);
    this.touchControls?.setSuspended(true);
  }

  private closeGameMenu(): void {
    if (!this.gameMenuOverlay) return;
    this.gameMenuOverlay.removeFromParent();
    this.gameMenuOverlay.destroy({ children: true });
    this.gameMenuOverlay = null;
    if (!this.disposed) {
      this.input.setSuspended(false);
      this.touchControls?.setSuspended(false);
    }
  }

  private showGameOver(payload: GameOverPayload): void {
    this.removeGameOverOverlay();

    const scores =
      payload.scores.length > 0 ? payload.scores : this.snapshotScores();

    const overlay = new GameOverOverlay({
      winnerName: payload.winnerName || "无人获胜",
      localId: this.localPlayerId,
      scores,
      isHost: this.client.isHost,
      onRestart: () => {
        if (this.disposed) return;
        this.client.restartGame();
      },
      onLeave: () => {
        this.navigateToLobby(true);
      },
    });
    overlay.setViewport(this.viewportW, this.viewportH);
    this.overlayLayer.addChild(overlay);
    this.gameOverOverlay = overlay;
  }

  private ensureGameOverFromSnapshot(snapshot: GameSnapshot): void {
    if (this.gameOverOverlay || this.disposed) return;

    if (this.gameOverPayload) {
      this.showGameOver(this.gameOverPayload);
      return;
    }

    const winner =
      snapshot.players.find((player) => player.id === snapshot.winnerId) ??
      null;
    const payload: GameOverPayload = {
      winnerId: snapshot.winnerId ?? winner?.id ?? "",
      winnerName: snapshot.winnerName ?? winner?.name ?? "无人获胜",
      scores: snapshot.players.map((player) => ({
        id: player.id,
        name: player.name,
        kills: player.kills,
        deaths: player.deaths,
      })),
    };
    this.gameOverPayload = payload;
    this.touchControls?.setSuspended(true);
    this.showGameOver(payload);
  }

  private snapshotScores(): GameOverScore[] {
    const snapshot = this.latestSnapshot;
    if (!snapshot) return [];
    return snapshot.players.map((player) => ({
      id: player.id,
      name: player.name,
      kills: player.kills,
      deaths: player.deaths,
    }));
  }

  private removeGameOverOverlay(): void {
    if (!this.gameOverOverlay) return;
    this.gameOverOverlay.removeFromParent();
    this.gameOverOverlay.destroy({ children: true });
    this.gameOverOverlay = null;
    if (!this.disposed) this.touchControls?.setSuspended(false);
  }

  private resetDynamic(): void {
    this.clearEntities();
    this.effectLayer.clear();
    this.predictor.reset();
    this.latestSnapshot = null;
    this.snapshotReceivedAt = 0;
    this.lastLocalShotPreviewAt = 0;
    this.lastAttackInput = false;
    this.gameOverPayload = null;
    this.removeGameOverOverlay();
    this.shakeRemaining = 0;
    this.input.clearKeys();
    this.touchControls?.reset();
    this.hud.reset();
  }

  private clearEntities(): void {
    for (const view of this.players.values()) {
      view.removeFromParent();
      view.destroy({ children: true });
    }
    this.players.clear();

    for (const view of this.bullets.values()) {
      view.removeFromParent();
      view.destroy({ children: true });
    }
    this.bullets.clear();

    for (const view of this.packs.values()) {
      view.removeFromParent();
      view.destroy({ children: true });
    }
    this.packs.clear();
  }

  private getLocalPlayer(
    snapshot: GameSnapshot | null,
  ): PlayerSnapshot | undefined {
    if (!snapshot || !this.localPlayerId) return undefined;
    return snapshot.players.find((player) => player.id === this.localPlayerId);
  }

  private estimatedServerTime(now: number): number {
    if (!this.latestSnapshot) return 0;
    return this.latestSnapshot.serverTime + (now - this.snapshotReceivedAt);
  }

  private computeCameraOffset(focus: { x: number; y: number }): {
    x: number;
    y: number;
  } {
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;
    const viewW = this.viewportW;
    const viewH = this.viewportH;

    let camX = 0;
    let camY = 0;

    if (viewW < ARENA.width) {
      const minX = -halfW + viewW / 2;
      const maxX = halfW - viewW / 2;
      camX = Math.max(minX, Math.min(maxX, focus.x));
    }
    if (viewH < ARENA.height) {
      const minY = -halfH + viewH / 2;
      const maxY = halfH - viewH / 2;
      camY = Math.max(minY, Math.min(maxY, focus.y));
    }

    return {
      x: viewW / 2 - camX,
      y: viewH / 2 - camY,
    };
  }

  private applyCameraNow(): void {
    const local = this.getLocalPlayer(this.latestSnapshot);
    const focus = this.predictor.isReady()
      ? this.predictor.getPosition()
      : local
        ? { x: local.x, y: local.y }
        : { x: 0, y: 0 };
    const camera = this.computeCameraOffset(focus);
    this.worldContainer.position.set(camera.x, camera.y);
  }

  private applyShake(intensity: number, duration: number): void {
    this.shakeIntensity = intensity;
    this.shakeDuration = duration;
    this.shakeRemaining = duration;
  }

  private updateShake(dt: number): void {
    if (this.shakeRemaining > 0) {
      this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
    }
  }

  private shakeX(): number {
    if (this.shakeRemaining <= 0 || this.shakeDuration <= 0) return 0;
    const falloff = this.shakeRemaining / this.shakeDuration;
    return (Math.random() * 2 - 1) * this.shakeIntensity * falloff;
  }

  private shakeY(): number {
    if (this.shakeRemaining <= 0 || this.shakeDuration <= 0) return 0;
    const falloff = this.shakeRemaining / this.shakeDuration;
    return (Math.random() * 2 - 1) * this.shakeIntensity * falloff;
  }

  private scheduleLobbyNavigation(leaveRoom: boolean, delayMs: number): void {
    if (this.navigationTimer !== null || this.navigating) return;
    this.navigationTimer = window.setTimeout(() => {
      this.navigationTimer = null;
      this.navigateToLobby(leaveRoom);
    }, delayMs);
  }

  private navigateToLobby(leaveRoom: boolean): void {
    if (this.navigating || this.disposed) return;
    this.navigating = true;

    if (leaveRoom) {
      this.client.leaveRoom();
    }

    void import("../../lobby/LobbyScreen")
      .then(({ LobbyScreen }) => {
        if (this.disposed) return;
        return engine().navigation.showScreen(LobbyScreen);
      })
      .catch((error: unknown) => {
        console.error("[NetworkFightingGame] 返回大厅失败", error);
        this.navigating = false;
      });
  }
}
