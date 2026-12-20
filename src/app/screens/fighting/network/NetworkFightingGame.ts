import { SnapshotIndex } from "./SnapshotIndex";
/**
 * 服务器权威的多人对战渲染层。
 *
 * 职责：
 * - 只根据 NetworkClient.snapshot 创建/更新/移除实体
 * - 本地移动预测 + 软校正，远程实体时间插值
 * - 相机跟随、HUD、特效、倒计时、复活、结算
 * - 完整订阅/退订，可被 Pixi Navigation 池复用
 */

import { Container, Graphics } from "pixi.js";
import type { DestroyOptions } from "pixi.js";
import type {
  ChatMessagePayload,
  GameEventsPayload,
  GameOverPayload,
  GameStartedPayload,
  GameStartingPayload,
  RoomClosedPayload,
  RoomErrorPayload,
  RoomPlayerJoinedPayload,
  RoomPlayerLeftPayload,
  RoomStatePayload,
} from "@shared/net/protocol";
import { ARENA } from "@shared/sim/config";
import { rayRectDistance } from "@shared/sim/geometry";
import type {
  GameMap,
  GameSnapshot,
  GameStatus,
  PlayerSnapshot,
  SimEvent,
} from "@shared/sim/types";
import { VEHICLE_WEAPON_INDEX } from "@shared/sim/vehicles";
import { VEHICLE_RAM_WEAPON_INDEX, getWeapon } from "@shared/sim/weapons";

import { roomPathFor, showPath } from "../../../routes";
import { gameAudio } from "../../../audio/gameAudio";
import { engine } from "../../../getEngine";
import {
  closedReasonLabel,
  i18n,
  localizedPlayerName,
  t,
  type TranslationKey,
} from "../../../i18n";
import { NetworkClient } from "../../../multiplayer/NetworkClient";
import {
  closeAllModals,
  roomSettingsDialog,
  confirmDialog,
  openHelpDialog,
  openSettingsDialog,
} from "../../../ui/DomModal";
import { isTouchDevice } from "../../../utils/device";
import { BulletView } from "./BulletView";
import { HealthPackView } from "./HealthPackView";
import { LocalPredictor } from "./LocalPredictor";
import { IslandEntities } from "./IslandEntities";
import { MatchMenu } from "./MatchMenu";
import { MatchPanel } from "./MatchPanel";
import { NetworkArena } from "./NetworkArena";
import { NetworkEffects } from "./NetworkEffects";
import { NetworkHud, type AimGuide } from "./NetworkHud";
import { NetworkInputController } from "./NetworkInputController";
import { GameOverOverlay, type GameOverScore } from "./NetworkOverlays";
import { NETWORK_THEME } from "./NetworkTheme";
import { PlayerView } from "./PlayerView";
import { nearShop } from "@shared/sim/shop";
import { ShopPanel } from "./ShopPanel";
import { TouchControls } from "./TouchControls";
import { cameraScaleForViewport } from "./camera";

const MAX_FRAME_DT = 0.05;
/** 相机朝准星方向的前瞻距离（触屏）。 */
const TOUCH_CAMERA_LEAD = 130;

export class NetworkFightingGame extends Container {
  public readonly isNetworkMode = true;

  private readonly paperField = new Graphics();
  private readonly worldContainer = new Container();
  private readonly packLayer = new Container();
  private readonly bulletLayer = new Container();
  private readonly playerLayer = new Container();
  private readonly effectLayer = new NetworkEffects();
  private readonly island = new IslandEntities();
  private panel?: MatchPanel;
  private readonly arena = new NetworkArena();
  private readonly hud = new NetworkHud();
  private readonly overlayLayer = new Container();

  private readonly players = new Map<string, PlayerView>();
  private readonly bullets = new Map<string, BulletView>();
  private readonly packs = new Map<string, HealthPackView>();

  private readonly predictor = new LocalPredictor();
  private readonly input: NetworkInputController;
  private touchControls: TouchControls | null = null;
  private readonly cameraFocus = { x: 0, y: 0 };
  private cameraReady = false;

  private readonly unsubscribers: Array<() => void> = [];

  private viewportW = 1280;
  private viewportH = 720;
  private lastFrameAt = 0;
  private readonly index = new SnapshotIndex();
  private get latestSnapshot() {
    return this.index.snapshot;
  }
  private map: GameMap | null = null;
  private snapshotReceivedAt = 0;
  private lastSnapshotStatus: GameStatus | null = null;
  private lastLocalShotPreviewAt = 0;
  private lastAttackInput = false;
  private localPlayerId: string | null = null;
  private lastPredictedSeq = 0;
  private predictionAt = 0;
  private wasReloading = false;
  private lastIsHost = false;
  private knownConnections = new Map<string, boolean>();
  private shownThrowHint = false;
  private shopPanel: ShopPanel | null = null;

  private gameOverPayload: GameOverPayload | null = null;
  private gameOverOverlay: GameOverOverlay | null = null;
  private gameMenuOverlay: MatchMenu | null = null;
  private dialogOpen = false;
  private mapVisible = false;
  private roomClosed = false;
  private navigating = false;
  private navigationTimer: number | null = null;
  private chatInput: HTMLDivElement | null = null;
  private chatOpen = false;
  private unsubscribeLanguage: () => void = () => undefined;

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
    this.unsubscribeLanguage = i18n.onLanguageChange(() => {
      if (this.disposed) return;
      this.updateBanner();
      for (const view of this.players.values()) view.refreshName();
      const input = this.chatInput?.querySelector<HTMLInputElement>("input");
      if (input) input.placeholder = t("hud.chatPlaceholder");
      const button = this.chatInput?.querySelector<HTMLButtonElement>("button");
      if (button) button.textContent = t("chat.send");
    });

    this.worldContainer.addChild(
      this.arena,
      this.island,
      this.packLayer,
      this.bulletLayer,
      this.playerLayer,
      this.effectLayer,
    );
    this.addChild(
      this.paperField,
      this.worldContainer,
      this.arena.minimap,
      this.hud,
      this.overlayLayer,
    );
  }

  public activate(): void {
    if (this.activated || this.disposed) return;
    this.activated = true;

    this.input.attach();
    this.panel = new MatchPanel(
      this.input,
      () => this.toggleGameMenu(),
      () => this.openShop(),
    );
    this.subscribe();
    window.addEventListener("keydown", this.handleMenuKeyDown);
    this.setupTouchControls();

    this.localPlayerId = this.client.playerId;
    this.lastIsHost = this.client.isHost;
    this.knownConnections.clear();
    for (const player of this.client.players) {
      if (!player.isAI) {
        this.knownConnections.set(player.id, player.connected);
      }
    }
    for (const message of this.client.chatHistory.slice(-5)) {
      this.hud.pushChat(message, this.localPlayerId);
    }

    if (this.client.roomId) showPath(roomPathFor(this.client.roomId, true));
    if (this.client.map) {
      this.applyMap(this.client.map);
    }
    if (this.client.snapshot) {
      this.handleSnapshot(this.client.snapshot);
    }
    if (this.client.gameOver) {
      this.handleGameOver(this.client.gameOver);
    }

    this.setViewport(this.viewportW, this.viewportH);
    this.applyCameraNow();
  }

  private setupTouchControls(): void {
    if (!isTouchDevice() || this.touchControls) return;

    this.input.setTouchAim(0);
    this.touchControls = new TouchControls({
      onMove: (x, y) => this.input.setTouchMove(x, y),
      onAim: (angle) => this.input.setTouchAim(angle),
      onThrow: (value, release) => this.input.setThrow(value, release),
      onAttack: (active) => this.input.setTouchAttack(active),
      onBlock: (active) => this.input.setTouchBlock(active),
      onReload: (active) => this.input.setTouchReload(active),
      onWeaponSelect: (index) => this.input.setWeaponIndex(index),
    });
    this.touchControls.mount();
    this.hud.setTouchMode(true);
    this.hud.setCrosshairVisible(false);
  }

  public setViewport(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.input.setViewport(this.viewportW, this.viewportH);
    this.paperField
      .clear()
      .rect(0, 0, this.viewportW, this.viewportH)
      .fill({ color: NETWORK_THEME.colors.arenaBase });
    this.hud.setViewport(this.viewportW, this.viewportH);
    this.arena.minimap.setViewport(this.viewportW, this.viewportH);
    if (this.touchControls || width < 520) {
      this.arena.minimap.position.set(10, width < 520 ? 138 : 78);
      this.arena.minimap.scale.set(
        Math.min(0.62, Math.max(0.4, (width / 2 - 91) / 160)),
      );
    } else this.arena.minimap.position.set(16, 16);
    this.gameOverOverlay?.setViewport(this.viewportW, this.viewportH);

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
    this.predictor.decay(dt);

    this.localPlayerId = this.client.playerId ?? this.localPlayerId;
    const status = this.client.status;
    const snapshot = this.latestSnapshot;
    const localSnapshot = this.index.player(this.localPlayerId);

    const origin = this.predictor.isReady()
      ? this.predictor.getPosition()
      : localSnapshot
        ? { x: localSnapshot.x, y: localSnapshot.y }
        : { x: 0, y: 0 };

    if (localSnapshot) {
      const reloading = localSnapshot.reloading && !localSnapshot.isDead;
      if (reloading && !this.wasReloading) gameAudio.play("reload");
      if (!reloading && this.wasReloading) gameAudio.play("reloadDone");
      this.wasReloading = reloading;
    }

    const inputOffset = this.computeCameraOffset(
      this.cameraReady ? this.cameraFocus : origin,
    );
    const tank =
      localSnapshot?.vehicleKind === "tank" &&
      localSnapshot.vehicleSeat === "driver";
    this.input.setTankDriver(tank);
    if (!tank && localSnapshot?.weaponIndex === 6 && !this.shownThrowHint) {
      this.shownThrowHint = true;
      this.hud.pushNotice(
        t(this.touchControls ? "touch.throwHint" : "hud.throwHint"),
        "info",
      );
    }
    const input = this.input.update(dt, origin, inputOffset, status);

    if (
      status === "playing" &&
      localSnapshot &&
      !localSnapshot.isDead &&
      this.predictor.isReady()
    ) {
      this.previewLocalFire(input, localSnapshot, now);
      const sentSeq = this.input.getLastSentSeq();
      if (sentSeq > this.lastPredictedSeq) {
        const stepDt =
          this.predictionAt > 0
            ? Math.min(MAX_FRAME_DT, (now - this.predictionAt) / 1000)
            : dt;
        this.predictor.step(input, stepDt, sentSeq);
        this.lastPredictedSeq = sentSeq;
        this.predictionAt = now;
      }
    } else {
      this.lastAttackInput = input.attack;
      this.predictionAt = 0;
      this.lastPredictedSeq = this.input.getLastSentSeq();
    }

    const spectating = localSnapshot?.isDead && snapshot?.mode === "bomb";
    const focus = spectating
      ? (snapshot.players.find(
          (player) =>
            player.team === localSnapshot.team &&
            !player.isDead &&
            player.connected,
        ) ?? snapshot.bomb.site)
      : this.predictor.isReady()
        ? this.predictor.getPosition()
        : origin;
    gameAudio.setListener(focus.x, focus.y);
    this.updateCameraFocus(
      focus,
      input.aim,
      !spectating && this.input.hasTouchAim(),
      dt,
    );
    const camera = this.computeCameraOffset(this.cameraFocus);
    this.updateShake(dt);
    this.worldContainer.scale.set(camera.scale);
    this.worldContainer.position.set(
      camera.x + this.shakeX(),
      camera.y + this.shakeY(),
    );
    const aimGuide = this.buildAimGuide(
      focus,
      input.aim,
      localSnapshot,
      status,
    );

    this.updateViews(dt, now, camera.scale);
    if (snapshot?.strikes.length)
      this.island.drawWarnings(snapshot, this.estimatedServerTime(now));

    this.touchControls?.setWeaponIndex(
      tank ? 7 : (localSnapshot?.weaponIndex ?? -1),
    );
    this.touchControls?.setPlayable(
      status === "playing" &&
        !!localSnapshot &&
        !localSnapshot.isDead &&
        !this.panel?.rankVisible,
    );

    this.updateBanner();
    const covered =
      this.dialogOpen || !!this.gameMenuOverlay || !!this.gameOverOverlay;
    this.hud.visible = !covered && !this.panel?.rankVisible;
    this.arena.minimap.update(
      this.mapVisible && this.hud.visible && status === "playing"
        ? snapshot
        : null,
      this.localPlayerId ?? "",
    );
    this.panel?.update(
      snapshot,
      localSnapshot,
      covered || this.chatOpen,
      this.client.roomName,
      this.map,
    );
    this.hud.update(dt, {
      snapshot,
      status,
      local: localSnapshot ?? null,
      vehicle: localSnapshot ? this.index.vehicleFor(localSnapshot.id) : null,
      pointer: this.input.getPointer(),
      estimatedServerTime: this.estimatedServerTime(now),
      latencyMs: this.client.latencyMs,
      now,
      aimGuide,
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    gameAudio.setMusic(false);
    this.activated = false;

    this.unsubscribeLanguage();
    this.unsubscribeLanguage = () => undefined;
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;

    if (this.navigationTimer !== null) {
      window.clearTimeout(this.navigationTimer);
      this.navigationTimer = null;
    }

    window.removeEventListener("keydown", this.handleMenuKeyDown);
    this.closeChat();
    this.closeGameMenu();
    this.shopPanel?.close();
    this.shopPanel = null;
    if (this.dialogOpen) closeAllModals();
    this.panel?.destroy();
    this.input.destroy();
    this.touchControls?.destroy();
    this.touchControls = null;
    this.removeGameOverOverlay();
    this.clearEntities();
    this.island.clear();
    this.effectLayer.clear();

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
    this.unsubscribers.push(
      this.client.on("room:state", (data) => {
        this.handleRoomState(data as RoomStatePayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("room:error", (data) => {
        this.handleRoomError(data as RoomErrorPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("room:player_joined", (data) => {
        this.handleRoomPlayerJoined(data as RoomPlayerJoinedPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("room:player_left", (data) => {
        this.handleRoomPlayerLeft(data as RoomPlayerLeftPayload);
      }),
    );
    this.unsubscribers.push(
      this.client.on("chat:message", (data) => {
        this.handleChatMessage(data as ChatMessagePayload);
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
    const previous = this.index.player(this.localPlayerId);
    this.index.replace(snapshot);
    const current = this.index.player(this.localPlayerId);
    if (
      previous &&
      current &&
      (previous.gold < current.gold || previous.level < current.level)
    )
      gameAudio.play("pickup");

    this.snapshotReceivedAt = now;
    if (snapshot.status !== this.lastSnapshotStatus)
      gameAudio.setMusic(snapshot.status === "playing");
    this.lastSnapshotStatus = snapshot.status;

    if (snapshot.status === "playing") {
      this.hud.hideCountdown();
    }

    this.island.sync(snapshot);
    this.syncEntities(snapshot, now);
    this.reconcilePrediction(current);

    if (snapshot.status === "finished") {
      this.ensureGameOverFromSnapshot(snapshot);
    } else {
      this.removeGameOverOverlay();
    }
  }

  private handleStarting(payload: GameStartingPayload): void {
    if (this.lastSnapshotStatus !== "countdown") {
      this.closeGameMenu();
      this.resetDynamic();
      this.gameOverPayload = null;
    }
    this.lastSnapshotStatus = "countdown";
    if (payload.map) this.applyMap(payload.map);
    this.hud.showCountdown(payload.countdown);
    gameAudio.play("countdown");
  }

  private handleStarted(payload: GameStartedPayload): void {
    this.resetDynamic();
    this.lastSnapshotStatus = payload.status;
    this.gameOverPayload = null;
    this.roomClosed = false;
    this.navigating = false;
    this.hud.hideCountdown();
    gameAudio.setMusic(true);
    gameAudio.play("fight");
    if (payload.map) this.applyMap(payload.map);
    if (payload.snapshot) {
      this.handleSnapshot(payload.snapshot);
    }
  }

  private handleGameOver(payload: GameOverPayload): void {
    if (this.disposed) return;
    this.closeGameMenu();
    this.closeChat();
    this.shopPanel?.close();
    if (this.dialogOpen) closeAllModals();
    this.lastSnapshotStatus = "finished";
    this.hud.hideCountdown();
    this.presentResult(payload);
  }

  private presentResult(payload: GameOverPayload): void {
    gameAudio.setMusic(false);
    this.gameOverPayload = payload;
    this.touchControls?.setSuspended(true);
    gameAudio.play(
      payload.winnerId &&
        (payload.winnerId === this.localPlayerId ||
          payload.winnerId ===
            "team" + this.index.player(this.localPlayerId)?.team)
        ? "win"
        : "lose",
    );
    this.showGameOver(payload);
  }

  private handleEvents(payload: GameEventsPayload): void {
    if (this.disposed || !payload || !Array.isArray(payload.events)) return;

    if (this.client.map && this.map !== this.client.map)
      this.applyMap(this.client.map);
    for (const event of payload.events) {
      this.handleSimEvent(event);
    }
  }

  private handleSimEvent(event: SimEvent): void {
    switch (event.type) {
      case "damage": {
        const ram = event.weaponIndex === VEHICLE_RAM_WEAPON_INDEX;
        const color = getWeapon(event.weaponIndex).projectileColor;
        const hitLocal = event.targetId === this.localPlayerId;
        const hitByLocal = event.attackerId === this.localPlayerId;
        this.effectLayer.spawnHitSpark(event.x, event.y, color);

        if (hitLocal) {
          const local = this.index.player(this.localPlayerId);
          const attacker = this.index.player(event.attackerId);
          const angle =
            local && attacker
              ? Math.atan2(attacker.y - local.y, attacker.x - local.x)
              : null;
          this.hud.flashDamage(angle);
          this.applyShake(ram ? 12 : 7, ram ? 0.32 : 0.22);
          gameAudio.play("hurt", { volume: 0.8 });
        }
        if (hitByLocal) {
          this.hud.showHitmarker();
          if (ram) this.applyShake(6, 0.2);
          gameAudio.play("hit", {
            x: event.x,
            y: event.y,
            volume: 0.75,
          });
        } else if (!hitLocal) {
          gameAudio.play("hit", { x: event.x, y: event.y, volume: 0.35 });
        }
        break;
      }
      case "death": {
        const victim = this.index.player(event.playerId);
        this.effectLayer.spawnDeathBurst(
          event.x,
          event.y,
          victim?.color ?? NETWORK_THEME.colors.danger,
        );
        if (event.playerId === this.localPlayerId) {
          gameAudio.play("death", { volume: 0.9 });
        } else {
          gameAudio.play("death", { x: event.x, y: event.y, volume: 0.6 });
        }

        if (event.killerId === this.localPlayerId) {
          this.hud.showHitmarker(true);
          this.hud.showKillConfirm(event.victimName);
          gameAudio.play("kill", { volume: 0.9 });
          this.applyShake(5, 0.18);
        }
        if (event.playerId === this.localPlayerId) {
          this.applyShake(10, 0.34);
        }
        const victimName = localizedPlayerName(event.victimName);
        const killerName =
          event.killerId && event.killerName
            ? localizedPlayerName(event.killerName)
            : "";
        this.hud.pushNotice(
          killerName
            ? t("hud.killFeedEntry", { killer: killerName, victim: victimName })
            : t("hud.killFeedEnv", { victim: victimName }),
          event.killerId === this.localPlayerId ||
            event.playerId === this.localPlayerId
            ? "danger"
            : "info",
        );
        break;
      }
      case "respawn":
        this.effectLayer.spawnPickup(event.x, event.y);
        gameAudio.play(
          event.playerId === this.localPlayerId ? "respawn" : "pickup",
          { x: event.x, y: event.y, volume: 0.6 },
        );
        break;
      case "shot":
      case "melee": {
        // Local fire is previewed on the input frame; server confirmation only
        // fills in remote players so a shot never flashes twice.
        const localPreviewed =
          event.playerId === this.localPlayerId &&
          performance.now() - this.lastLocalShotPreviewAt < 220;
        if (localPreviewed) break;

        this.effectLayer.spawnMuzzleFlash(
          event.x,
          event.y,
          event.aim,
          event.weaponIndex,
        );
        gameAudio.play(event.type === "shot" ? "shot" : "melee", {
          weaponIndex: event.weaponIndex,
          x: event.x,
          y: event.y,
          volume: 0.7,
        });
        break;
      }
      case "impact": {
        if (event.weaponIndex === 6 || event.weaponIndex === 7) {
          this.effectLayer.explosion(
            event.x,
            event.y,
            event.weaponIndex === 7 ? 175 : 155,
          );
          gameAudio.play("crash", event);
        }
        const color = getWeapon(event.weaponIndex).projectileColor;
        this.effectLayer.spawnHitSpark(event.x, event.y, color);
        break;
      }
      case "bomb_planted":
        this.hud.pushNotice(
          t("hud.bombPlanted", {
            name: localizedPlayerName(event.playerName),
          }),
          "warning",
        );
        break;
      case "bomb_defused":
        this.hud.pushNotice(
          t("hud.bombDefused", {
            name: localizedPlayerName(event.playerName),
          }),
          "info",
        );
        break;
      case "vehicle_out_of_fuel": {
        const owner =
          this.index.player(event.playerId) ??
          this.client.players.find((p) => p.id === event.playerId);
        this.hud.pushNotice(
          t("hud.vehicleOutOfFuel", {
            name: owner ? localizedPlayerName(owner.name) : event.playerId,
          }),
          "warning",
        );
        break;
      }
      case "vehicle_destroyed": {
        this.effectLayer.explosion(event.x, event.y, 190);
        gameAudio.play("crash", {
          x: event.x,
          y: event.y,
          volume: 0.9,
        });
        if (
          this.localPlayerId !== null &&
          event.occupantIds.includes(this.localPlayerId)
        ) {
          this.applyShake(12, 0.36);
        }
        this.hud.pushNotice(
          t("hud.vehicleDestroyed", {
            name: localizedPlayerName(event.playerName || "?"),
            vehicle: t(`vehicle.${event.kind}` as TranslationKey),
          }),
          "danger",
        );
        break;
      }
      case "elite_slain": {
        this.hud.pushNotice(
          t("hud.elite", { name: localizedPlayerName(event.playerName) }),
          "warning",
        );
        this.effectLayer.explosion(event.x, event.y, 210);
        gameAudio.play("crash", event);
        break;
      }
      case "strike_landed": {
        if (event.kind === 2) this.effectLayer.lightning(event.x, event.y);
        this.effectLayer.explosion(event.x, event.y, 155);
        gameAudio.play(event.kind === 2 ? "thunder" : "crash", event);
        const local = this.index.player(this.localPlayerId);
        if (local) {
          const d = Math.hypot(event.x - local.x, event.y - local.y);
          if (d < 480) this.applyShake((1 - d / 480) * 10, 0.22);
        }
        break;
      }
      case "house_searched": {
        this.hud.pushNotice(
          t("hud.houseSearched", {
            name: localizedPlayerName(event.playerName),
            gold: event.gold,
            reward: t(`shop.${event.reward}.name` as TranslationKey),
          }),
          "info",
        );
        this.effectLayer.spawnPickup(event.x, event.y);
        gameAudio.play("pickup", {
          x: event.x,
          y: event.y,
          volume: event.playerId === this.localPlayerId ? 0.9 : 0.45,
        });
        break;
      }
      case "cover_destroyed": {
        const wood = event.kind === "pine";
        if (wood)
          this.effectLayer.toppleTree(
            event.x,
            event.y,
            this.map?.season === "winter",
          );
        this.effectLayer.breakCover(event.x, event.y, wood);
        gameAudio.play(wood ? "wood" : "crash", event);
        break;
      }
      case "tree_chopped": {
        this.hud.pushNotice(
          t("hud.treeChopped", {
            name: localizedPlayerName(event.playerName),
          }),
          "info",
        );
        this.effectLayer.breakCover(event.x, event.y, true);
        gameAudio.play("wood", {
          x: event.x,
          y: event.y,
          volume: event.playerId === this.localPlayerId ? 1 : 0.7,
        });
        break;
      }
      case "pack_pickup":
        this.effectLayer.spawnPickup(event.x, event.y);
        gameAudio.play("pickup", {
          x: event.x,
          y: event.y,
          volume: event.playerId === this.localPlayerId ? 0.9 : 0.5,
        });
        break;
      default:
        break;
    }
  }

  private handleRoomClosed(payload: RoomClosedPayload): void {
    if (this.disposed) return;
    this.closeGameMenu();
    this.shopPanel?.close();
    this.roomClosed = true;

    this.hud.hideCountdown();
    const reason = closedReasonLabel(payload.reason);
    this.hud.setBanner(t("hud.roomClosed", { reason }), "warning");
    this.scheduleLobbyNavigation(false, 1600);
  }

  private handleRoomState(payload: RoomStatePayload): void {
    if (this.disposed) return;
    const previous = this.knownConnections;
    const next = new Map<string, boolean>();
    for (const player of payload.players) {
      if (player.isAI) continue;
      next.set(player.id, player.connected);
      if (player.id === this.localPlayerId) continue;
      const before = previous.get(player.id);
      if (before !== undefined && before !== player.connected) {
        this.hud.pushNotice(
          t(
            player.connected
              ? "hud.playerReconnected"
              : "hud.playerDisconnected",
            { name: localizedPlayerName(player.name) },
          ),
          player.connected ? "info" : "warning",
        );
      }
    }
    this.knownConnections = next;
    const isHost =
      payload.hostId !== null && payload.hostId === this.client.playerId;
    if (isHost === this.lastIsHost) return;
    this.closeGameMenu();
    this.lastIsHost = isHost;
    if (this.gameOverPayload && this.gameOverOverlay) {
      this.showGameOver(this.gameOverPayload);
    }
  }

  private handleRoomPlayerJoined(payload: RoomPlayerJoinedPayload): void {
    if (this.disposed || !payload?.player) return;
    if (payload.playerId === this.localPlayerId) return;
    this.hud.pushNotice(
      t("hud.playerJoined", {
        name: localizedPlayerName(payload.player.name),
      }),
      "info",
    );
  }

  private handleRoomPlayerLeft(payload: RoomPlayerLeftPayload): void {
    if (this.disposed || !payload?.playerId) return;
    if (payload.playerId === this.localPlayerId) return;
    const name =
      payload.playerName ||
      this.client.players.find((player) => player.id === payload.playerId)
        ?.name ||
      this.index.player(payload.playerId)?.name ||
      "";
    if (!name) return;
    this.hud.pushNotice(
      t("hud.playerLeft", { name: localizedPlayerName(name) }),
      "warning",
    );
  }

  private handleRoomError(payload: RoomErrorPayload): void {
    if (this.disposed || this.navigating || this.roomClosed) return;
    const fatal =
      payload.error === "room_not_found" ||
      payload.error === "not_in_room" ||
      payload.error === "game_already_started";
    if (!fatal) return;

    this.roomClosed = true;
    this.shopPanel?.close();
    this.hud.hideCountdown();
    this.hud.setBanner(t("hud.roomExpired"), "warning");
    this.scheduleLobbyNavigation(true, 1500);
  }

  private handleChatMessage(message: ChatMessagePayload): void {
    if (this.disposed) return;
    if (message.roomId !== this.client.roomId) return;
    this.hud.pushChat(message, this.localPlayerId);
  }

  private syncEntities(snapshot: GameSnapshot, now: number): void {
    for (const player of snapshot.players) {
      const isLocal = player.id === this.localPlayerId;
      let view = this.players.get(player.id);
      if (!view) {
        view = new PlayerView(player, isLocal, snapshot.serverTime);
        this.players.set(player.id, view);
        this.playerLayer.addChild(view);
      }
      view.applySnapshot(
        player,
        isLocal,
        snapshot.serverTime,
        this.index.vehicleFor(player.id),
      );
    }
    for (const [id, view] of this.players) {
      if (!this.index.player(id)) {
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

  private reconcilePrediction(local: PlayerSnapshot | undefined): void {
    if (!local) {
      this.predictor.reset();
      return;
    }
    this.input.syncSeq(local.lastProcessedSeq);
    this.predictor.sync(local, this.index.vehicleFor(local.id));
  }

  private updateViews(dt: number, now: number, cameraScale: number): void {
    const serverTime = this.estimatedServerTime(now);
    for (const [id, view] of this.players) {
      const usePrediction =
        id === this.localPlayerId && this.predictor.isReady();
      if (usePrediction) {
        const position = this.predictor.getPosition();
        view.syncLocal(
          position.x,
          position.y,
          this.predictor.getAim(),
          this.predictor.getHeading(),
        );
      }
      view.setCameraScale(cameraScale);
      view.update(dt, now, usePrediction, serverTime);
    }

    for (const view of this.bullets.values()) {
      view.update(now, dt);
    }
    for (const view of this.packs.values()) {
      view.update(now, serverTime);
    }
    this.effectLayer.update(dt);
    this.arena.update(now);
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
    const driver = localSnapshot.vehicleSeat === "driver";
    const kind = localSnapshot.vehicleKind;
    const tankDriver = driver && kind === "tank";
    const weapon = getWeapon(
      tankDriver ? VEHICLE_WEAPON_INDEX : localSnapshot.weaponIndex,
    );
    const hasAmmo =
      weapon.vehicleOnly || localSnapshot.ammo === -1 || localSnapshot.ammo > 0;
    const canFire =
      input.attack &&
      !input.block &&
      (tankDriver || !localSnapshot.reloading) &&
      hasAmmo;
    const rising = input.attack && !this.lastAttackInput;
    const repeat = now - this.lastLocalShotPreviewAt >= weapon.cooldownMs;
    const ready = now - this.lastLocalShotPreviewAt >= weapon.cooldownMs * 0.9;

    if (canFire && ready && (rising || repeat)) {
      const position = this.predictor.getPosition();
      const offset = tankDriver
        ? ARENA.playerRadius + 43
        : ARENA.playerRadius + 8;
      const muzzleX = position.x + Math.cos(input.aim) * offset;
      const muzzleY = position.y + Math.sin(input.aim) * offset;
      this.effectLayer.spawnMuzzleFlash(
        muzzleX,
        muzzleY,
        input.aim,
        weapon.index,
      );
      gameAudio.play(weapon.kind === "melee" ? "melee" : "shot", {
        weaponIndex: weapon.index,
        volume: 0.7,
      });
      if (weapon.index === 4 || weapon.index === 7) this.applyShake(4, 0.2);
      else if (weapon.index === 1) this.applyShake(2, 0.12);
      this.lastLocalShotPreviewAt = now;
    }
    this.lastAttackInput = input.attack;
  }

  private nearShop(): boolean {
    const snapshot = this.latestSnapshot;
    if (!snapshot || snapshot.status !== "playing") return false;
    const local = this.index.player(this.localPlayerId);
    if (!local || local.isDead) return false;
    return nearShop(local, snapshot.shops);
  }

  private openShop(): void {
    if (
      this.disposed ||
      this.dialogOpen ||
      this.shopPanel ||
      this.gameMenuOverlay ||
      this.gameOverOverlay ||
      this.roomClosed ||
      this.chatOpen ||
      !this.nearShop()
    ) {
      return;
    }
    const panel = new ShopPanel(this.client);
    this.shopPanel = panel;
    panel.open();
    this.suspendForDialog(
      panel.closed.finally(() => {
        if (this.shopPanel === panel) this.shopPanel = null;
      }),
    );
  }

  private updateBanner(): void {
    if (this.roomClosed) return;

    if (!this.client.connected) {
      this.hud.setBanner(t("hud.disconnected"), "danger");
      return;
    }
    if (this.client.status === "waiting") {
      this.hud.setBanner(t("hud.waitingHost"), "info");
      return;
    }
    this.hud.setBanner(null);
  }

  private handleMenuKeyDown = (event: KeyboardEvent): void => {
    if (
      this.disposed ||
      this.dialogOpen ||
      event.defaultPrevented ||
      this.gameMenuOverlay
    )
      return;
    if (event.code === "Escape" && this.panel?.dismissRank()) return;
    if (event.target instanceof HTMLButtonElement && event.code === "Enter")
      return;
    if (this.chatOpen) {
      if (event.code === "Escape") {
        event.preventDefault();
        this.closeChat();
      }
      return;
    }

    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }

    if (
      event.code === "KeyM" &&
      !event.repeat &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      this.mapVisible = !this.mapVisible;
      return;
    }

    if (
      (event.code === "Enter" || event.code === "KeyT") &&
      this.canOpenChat()
    ) {
      event.preventDefault();
      this.openChat();
      return;
    }

    if (
      event.code === "KeyF" &&
      !event.repeat &&
      !event.ctrlKey &&
      !event.metaKey &&
      this.nearShop()
    ) {
      event.preventDefault();
      this.openShop();
      return;
    }

    if (event.code !== "Escape") return;
    event.preventDefault();
    this.toggleGameMenu();
  };

  private canOpenChat(): boolean {
    return (
      !this.gameOverOverlay &&
      !this.gameMenuOverlay &&
      !this.roomClosed &&
      !this.navigating &&
      this.client.connected
    );
  }

  private openChat(): void {
    if (this.chatInput || !this.canOpenChat()) return;
    this.chatOpen = true;
    this.input.setSuspended(true);
    this.touchControls?.setSuspended(true);

    const bar = document.createElement("div");
    bar.className = "bf-chat-bar";

    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 120;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = t("hud.chatPlaceholder");
    input.setAttribute("aria-label", t("hud.chatAria"));

    const send = (): void => {
      const value = input.value.trim();
      if (value.length === 0) {
        this.closeChat();
        return;
      }
      this.client.sendChat(value);
      input.value = "";
      this.closeChat();
    };

    let composing = false;
    input.addEventListener("compositionstart", () => {
      composing = true;
    });
    input.addEventListener("compositionend", () => {
      composing = false;
    });
    input.addEventListener("keydown", (event) => {
      if (
        event.key !== "Enter" ||
        event.isComposing ||
        composing ||
        event.keyCode === 229
      ) {
        return;
      }
      event.preventDefault();
      send();
    });

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = t("chat.send");
    button.addEventListener("click", send);

    bar.append(input, button);
    document.body.appendChild(bar);
    this.chatInput = bar;
    input.focus();
  }

  private closeChat(): void {
    if (!this.chatInput) return;
    this.chatInput.remove();
    this.chatInput = null;
    this.chatOpen = false;
    if (!this.disposed) {
      this.input.setSuspended(!!this.gameMenuOverlay);
      this.touchControls?.setSuspended(!!this.gameMenuOverlay);
    }
  }

  private toggleGameMenu(): void {
    if (this.chatOpen) {
      this.closeChat();
      return;
    }
    if (this.gameMenuOverlay) {
      this.closeGameMenu();
      return;
    }
    if (this.gameOverOverlay || this.roomClosed || this.navigating) return;

    const select = (action: () => void) => () => {
      this.closeGameMenu();
      action();
    };
    const overlay = new MatchMenu({
      isHost: this.client.isHost,
      mapVisible: this.mapVisible,
      onResume: () => this.closeGameMenu(),
      onMap: select(() => {
        this.mapVisible = !this.mapVisible;
      }),
      onRank: select(() => this.panel?.showRank()),
      onChat: select(() => this.openChat()),
      onRoom: select(() =>
        this.suspendForDialog(roomSettingsDialog(this.client)),
      ),
      onLeave: select(() => {
        this.suspendForDialog(
          confirmDialog(
            t("leave.title"),
            t("leave.message"),
            t("common.leave"),
            t("overlay.resume"),
          ).then((confirmed) => {
            if (confirmed && !this.disposed) this.navigateToLobby(true);
          }),
        );
      }),
      onHelp: select(() => this.suspendForDialog(openHelpDialog())),
      onSettings: select(() => this.suspendForDialog(openSettingsDialog())),
    });
    this.gameMenuOverlay = overlay;
    this.input.setSuspended(true);
    this.touchControls?.setSuspended(true);
  }

  /** Keep the game input neutral while a native DOM dialog owns the screen. */
  private suspendForDialog(promise: Promise<unknown>): void {
    this.dialogOpen = true;
    this.input.setSuspended(true);
    this.touchControls?.setSuspended(true);
    void promise.finally(() => {
      if (this.disposed) return;
      this.dialogOpen = false;
      const suspended = !!this.gameMenuOverlay || !!this.gameOverOverlay;
      this.input.setSuspended(suspended);
      this.touchControls?.setSuspended(suspended);
    });
  }

  private closeGameMenu(): void {
    if (!this.gameMenuOverlay) return;
    this.gameMenuOverlay.destroy();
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
      winnerName:
        i18n.language === "en" && payload.winnerId === "team1"
          ? "Red team"
          : i18n.language === "en" && payload.winnerId === "team2"
            ? "Blue team"
            : payload.winnerName,
      localId: this.localPlayerId,
      scores,
      isHost: this.client.isHost,
      onRoom: () => this.suspendForDialog(roomSettingsDialog(this.client)),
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

    const winner = this.index.player(snapshot.winnerId ?? null);
    this.presentResult({
      winnerId: snapshot.winnerId ?? "",
      winnerName: snapshot.winnerName ?? winner?.name ?? "",
      scores: this.snapshotScores(),
    });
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

  private applyMap(map: GameMap): void {
    this.map = map;
    this.arena.setMap(map);
    this.island.setMap(map);
    this.predictor.setObstacles(map.obstacles);
  }

  private resetDynamic(): void {
    this.clearEntities();
    this.island.clear();
    this.effectLayer.clear();
    this.predictor.reset();

    this.snapshotReceivedAt = 0;
    this.lastLocalShotPreviewAt = 0;
    this.lastAttackInput = false;
    this.lastPredictedSeq = 0;
    this.predictionAt = 0;
    this.wasReloading = false;
    this.gameOverPayload = null;
    this.removeGameOverOverlay();
    this.shakeRemaining = 0;
    this.input.clearKeys();
    this.touchControls?.reset();
    this.hud.reset();
  }

  private clearEntities(): void {
    this.index.replace(null);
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

  private estimatedServerTime(now: number): number {
    if (!this.latestSnapshot) return 0;
    return this.latestSnapshot.serverTime + (now - this.snapshotReceivedAt);
  }

  /** 不同尺寸/宽高比/像素密度的屏幕必须看到相同的世界面积。 */
  private worldScale(): number {
    return cameraScaleForViewport(this.viewportW, this.viewportH);
  }

  /** 触屏相机朝瞄准方向前瞻，扩大实际能看到的交战距离。 */
  private updateCameraFocus(
    base: { x: number; y: number },
    aim: number,
    aimActive: boolean,
    dt: number,
  ): void {
    const lead = this.touchControls && aimActive ? TOUCH_CAMERA_LEAD : 0;
    const targetX = base.x + Math.cos(aim) * lead;
    const targetY = base.y + Math.sin(aim) * lead;
    if (!this.cameraReady) {
      this.cameraFocus.x = targetX;
      this.cameraFocus.y = targetY;
      this.cameraReady = true;
      return;
    }
    const t = 1 - Math.exp(-9 * dt);
    this.cameraFocus.x += (targetX - this.cameraFocus.x) * t;
    this.cameraFocus.y += (targetY - this.cameraFocus.y) * t;
  }

  /**
   * Screen-space aim guide: local player centre to weapon range, clipped by
   * the arena edge, following the world container transform (incl. shake).
   */
  private buildAimGuide(
    focus: { x: number; y: number },
    aim: number,
    localSnapshot: PlayerSnapshot | null | undefined,
    status: GameStatus,
  ): AimGuide | null {
    if (
      status !== "playing" ||
      !localSnapshot ||
      localSnapshot.isDead ||
      this.chatOpen ||
      this.gameMenuOverlay ||
      this.gameOverOverlay ||
      this.roomClosed
    ) {
      return null;
    }

    const weapon = getWeapon(
      localSnapshot.vehicleKind === "tank" &&
        localSnapshot.vehicleSeat === "driver"
        ? 7
        : localSnapshot.weaponIndex,
    );
    const dirX = Math.cos(aim);
    const dirY = Math.sin(aim);
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;
    let distance = weapon.range;
    if (weapon.index === 6) {
      distance = this.input.throwPreview;
      if (!distance) return null;
    }

    if (weapon.index !== 6) {
      if (dirX > 1e-4) distance = Math.min(distance, (halfW - focus.x) / dirX);
      else if (dirX < -1e-4)
        distance = Math.min(distance, (-halfW - focus.x) / dirX);
      if (dirY > 1e-4) distance = Math.min(distance, (halfH - focus.y) / dirY);
      else if (dirY < -1e-4)
        distance = Math.min(distance, (-halfH - focus.y) / dirY);

      for (const obstacle of this.map?.obstacles ?? []) {
        const hit = rayRectDistance(focus.x, focus.y, dirX, dirY, obstacle);
        if (hit !== null) distance = Math.min(distance, hit);
      }
    }
    distance = Math.max(0, distance);

    const scale = this.worldContainer.scale.x;
    const offsetX = this.worldContainer.position.x;
    const offsetY = this.worldContainer.position.y;

    return {
      x0: focus.x * scale + offsetX,
      y0: focus.y * scale + offsetY,
      x1:
        Math.max(-halfW, Math.min(halfW, focus.x + dirX * distance)) * scale +
        offsetX,
      y1:
        Math.max(-halfH, Math.min(halfH, focus.y + dirY * distance)) * scale +
        offsetY,
      blast: weapon.index === 6 ? 155 * scale : 0,
      barrage: localSnapshot.barrage > 0,
      color: weapon.projectileColor,
    };
  }

  private computeCameraOffset(focus: { x: number; y: number }): {
    x: number;
    y: number;
    scale: number;
  } {
    const halfW = ARENA.width / 2 + 180;
    const halfH = ARENA.height / 2 + 180;
    const scale = this.worldScale();
    const viewW = this.viewportW / scale;
    const viewH = this.viewportH / scale;

    let camX = 0;
    let camY = 0;

    if (viewW < halfW * 2) {
      const minX = -halfW + viewW / 2;
      const maxX = halfW - viewW / 2;
      camX = Math.max(minX, Math.min(maxX, focus.x));
    }
    if (viewH < halfH * 2) {
      const minY = -halfH + viewH / 2;
      const maxY = halfH - viewH / 2;
      camY = Math.max(minY, Math.min(maxY, focus.y));
    }

    return {
      x: this.viewportW / 2 - camX * scale,
      y: this.viewportH / 2 - camY * scale,
      scale,
    };
  }

  private applyCameraNow(): void {
    const local = this.index.player(this.localPlayerId);
    const focus = this.predictor.isReady()
      ? this.predictor.getPosition()
      : local
        ? { x: local.x, y: local.y }
        : { x: 0, y: 0 };
    this.cameraFocus.x = focus.x;
    this.cameraFocus.y = focus.y;
    this.cameraReady = true;
    const camera = this.computeCameraOffset(this.cameraFocus);
    this.worldContainer.scale.set(camera.scale);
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
