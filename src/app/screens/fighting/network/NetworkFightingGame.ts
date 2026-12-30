import equal from "fast-deep-equal";
import { RoomPresence } from "./RoomPresence";
import { BattleCamera } from "./BattleCamera";
import { LocalFeedback } from "./LocalFeedback";
import { MatchChat } from "./MatchChat";
import { presentCombatEvents } from "./combatFeedback";
import { projectAimGuide, type AimGuide } from "./aimGuide";
import {
  openHelpDialog,
  openSettingsDialog,
} from "../../../ui/SettingsDialogs";
import { roomSettingsDialog } from "../../../ui/RoomDialogs";
import { userSettings } from "../../../utils/userSettings";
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

import { Container } from "pixi.js";
import type { DestroyOptions } from "pixi.js";
import type {
  ChatMessagePayload,
  GameEventsPayload,
  GameOverPayload,
  GameStartedPayload,
  GameStartingPayload,
  RoomClosedPayload,
  RoomErrorPayload,
  RoomStatePayload,
} from "@shared/net/protocol";
import { resolveAim } from "./aim3d";
import { Battlefield } from "./Battlefield";
import { IslandMinimap } from "./IslandMinimap";
import type {
  GameMap,
  GameSnapshot,
  GameStatus,
  PlayerSnapshot,
} from "@shared/sim/types";

import { roomPathFor, showPath } from "../../../routes";
import { gameAudio } from "../../../audio/gameAudio";
import { engine } from "../../../getEngine";
import { closedReasonLabel, i18n, t } from "../../../i18n";
import { NetworkClient } from "../../../multiplayer/NetworkClient";
import { closeAllModals, confirmDialog } from "../../../ui/DomModal";
import { isTouchDevice } from "../../../utils/device";

import { LocalPredictor } from "./LocalPredictor";

import { MatchMenu } from "./MatchMenu";
import { MatchPanel } from "./MatchPanel";

import { NetworkEffects } from "./NetworkEffects";
import { NetworkHud } from "./NetworkHud";
import { NetworkInputController } from "./NetworkInputController";
import { GameOverOverlay } from "./GameOverOverlay";
import { resultFromSnapshot, wonMatch } from "./matchResult";

import { ShoppingPlan } from "@shared/sim/shop";
import { ShopPanel } from "./ShopPanel";
import { TouchControls } from "./TouchControls";
import { platform } from "../../../platform";
import {
  platformInviteRoomId,
  setPendingPlatformInvite,
} from "../../../platform/invite";

const MAX_FRAME_DT = 0.05;

export class NetworkFightingGame extends Container {
  public readonly isNetworkMode = true;

  private readonly field = new Battlefield();
  private readonly minimap = new IslandMinimap();
  private readonly worldContainer = new Container();
  private readonly effectLayer = new NetworkEffects();
  private panel?: MatchPanel;
  private readonly hud = new NetworkHud();
  private readonly overlayLayer = new Container();

  private readonly predictor = new LocalPredictor();
  private readonly input: NetworkInputController;
  private touchControls: TouchControls | null = null;
  private readonly camera = new BattleCamera();
  private readonly feedback = new LocalFeedback(
    this.effectLayer,
    this.camera.shake,
  );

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
  private localPlayerId: string | null = null;
  private lastPredictedSeq = 0;
  private predictionAt = 0;
  private lastIsHost = false;
  private readonly presence = new RoomPresence(
    (text, tone) => this.hud.pushNotice(text, tone),
    (id) =>
      this.client.players.find((player) => player.id === id)?.name ||
      this.index.player(id)?.name,
  );
  private shownThrowHint = false;
  private readonly plan = new ShoppingPlan();
  private shopPanel: ShopPanel | null = null;

  private gameOverPayload: GameOverPayload | null = null;
  private gameOverOverlay: GameOverOverlay | null = null;
  private gameMenuOverlay: MatchMenu | null = null;
  private dialogOpen = false;

  private roomClosed = false;
  private navigating = false;
  private navigationTimer: number | null = null;
  private readonly chat = new MatchChat(
    (message) => this.client.sendChat(message),
    (open) => {
      if (!this.disposed) this.suspendInput(open || !!this.gameMenuOverlay);
    },
  );
  private unsubscribeLanguage: () => void = () => undefined;

  private activated = false;
  private disposed = false;
  private gameplayActive = false;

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
      this.chat.refreshLanguage();
    });

    this.worldContainer.addChild(this.effectLayer);
    this.addChild(
      this.field.overlay,
      this.worldContainer,
      this.minimap,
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
      this.plan,
    );
    this.subscribe();
    window.addEventListener("keydown", this.handleMenuKeyDown);
    this.setupTouchControls();

    this.localPlayerId = this.client.playerId;
    this.lastIsHost = this.client.isHost;
    this.presence.reset(this.localPlayerId, this.client.players);
    if (!platform().settings.disableChat) {
      for (const message of this.client.chatHistory.slice(-5)) {
        this.hud.pushChat(message, this.localPlayerId);
      }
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
    this.field.resize(this.viewportW, this.viewportH);
    this.hud.setViewport(this.viewportW, this.viewportH);
    this.minimap.setViewport(width, height, !!this.touchControls);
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

    if (localSnapshot) this.feedback.reload(localSnapshot);

    this.input.turn(dt);
    const inputOffset = this.cameraOffset(origin);
    const tank =
      localSnapshot?.vehicleKind === "tank" &&
      localSnapshot.vehicleSeat === "driver";
    this.input.setRespawning(!!localSnapshot?.isDead);
    this.input.setCharacter(
      localSnapshot?.skin ?? 0,
      localSnapshot?.weaponIndex,
    );
    const rigDriver =
      localSnapshot?.vehicleSeat === "driver" &&
      !!this.index.vehicleFor(localSnapshot.id)?.equipment;
    this.input.setMountedWeapon(tank || rigDriver);
    if (
      !tank &&
      !rigDriver &&
      localSnapshot?.weaponIndex === 6 &&
      !this.shownThrowHint
    ) {
      this.shownThrowHint = true;
      this.hud.pushNotice(
        t(this.touchControls ? "touch.throwHint" : "hud.throwHint"),
        "info",
      );
    }
    this.input.resolveAim =
      snapshot && localSnapshot
        ? (angle, touch, x, y, weapon, stickRange) =>
            resolveAim(
              this.map,
              snapshot,
              localSnapshot,
              origin,
              angle,
              touch,
              x,
              y,
              weapon,
              this.input.yaw,
              stickRange,
            )
        : undefined;
    const input = this.input.update(dt, origin, inputOffset, status);

    if (
      status === "playing" &&
      localSnapshot &&
      !localSnapshot.isDead &&
      this.predictor.isReady()
    ) {
      this.feedback.preview(
        origin,
        this.input.yaw,
        !!this.index.vehicleFor(localSnapshot.id)?.equipment,
        input,
        localSnapshot,
        now,
      );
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
      this.feedback.lastAttackInput = input.attack;
      this.predictionAt = 0;
      this.lastPredictedSeq = this.input.getLastSentSeq();
    }

    const focus = this.predictor.isReady()
      ? this.predictor.getPosition()
      : origin;
    gameAudio.setListener(focus.x, focus.y);
    this.camera.follow(
      focus,
      localSnapshot?.z ?? 0,
      this.input.yaw,
      this.touchControls && this.input.hasTouchAim() ? input.aim : null,
      dt,
    );
    const camera = this.cameraOffset(focus, true);
    this.applyTransform(camera);
    const aimGuide = this.buildAimGuide(
      focus,
      input.aim,
      localSnapshot,
      status,
    );

    this.effectLayer.update(dt);
    if (snapshot && this.map)
      this.field.render({
        map: this.map,
        snapshot,
        local: localSnapshot,
        focus,
        aim: input.aim,
        heading: this.predictor.getHeading(),
        camera,
        width: this.viewportW,
        height: this.viewportH,
        dt,
        time: this.estimatedServerTime(now),
        yaw: this.input.yaw,
      });
    this.touchControls?.setDriving(localSnapshot?.vehicleSeat === "driver");
    this.touchControls?.setWeaponIndex(
      this.input.activeWeapon,
      localSnapshot?.skin ?? 0,
      localSnapshot?.ammo,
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
    this.setGameplayActive(
      status === "playing" && !covered && !this.roomClosed,
    );
    this.hud.visible = !covered && !this.panel?.rankVisible;
    this.minimap.visible = userSettings.showMinimap;
    if (this.minimap.visible)
      this.minimap.update(snapshot, this.localPlayerId ?? "", this.input.yaw);
    this.panel?.update(
      snapshot,
      localSnapshot,
      covered || this.chat.active,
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
      tickHz: this.client.tickHz,
      jitterMs: this.field.jitterMs,
      snapshotAge: now - this.snapshotReceivedAt,
      now,
      aimGuide,
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.setGameplayActive(false);
    this.disposed = true;
    this.field.dispose();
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
    this.chat.close();
    this.closeGameMenu();
    this.shopPanel?.close();
    this.shopPanel = null;
    if (this.dialogOpen) closeAllModals();
    this.panel?.destroy();
    this.input.destroy();
    this.touchControls?.destroy();
    this.touchControls = null;
    this.removeGameOverOverlay();
    this.index.replace(null);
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
      this.client.on("game:snapshot", (data) => this.handleSnapshot(data)),
      this.client.on("game:events", (data) => this.handleEvents(data)),
      this.client.on("game:over", (data) => this.handleGameOver(data)),
      this.client.on("game:starting", (data) => this.handleStarting(data)),
      this.client.on("game:started", (data) => this.handleStarted(data)),
      this.client.on("room:closed", (data) => this.handleRoomClosed(data)),
      this.client.on("room:state", (data) => this.handleRoomState(data)),
      this.client.on("room:error", (data) => this.handleRoomError(data)),
      this.client.on("room:player_joined", (data) =>
        this.presence.joined(data),
      ),
      this.client.on("room:player_left", (data) => this.presence.left(data)),
      this.client.on("chat:message", (data) => this.handleChatMessage(data)),
      platform().onJoinRequest((params) => this.handlePlatformJoin(params)),
      platform().onSettingsChange((settings) => {
        if (!settings.disableChat) return;
        this.chat.close();
        this.hud.clearChat();
        if (this.gameMenuOverlay) this.closeGameMenu();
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
    this.field.receive(snapshot, now);
    const current = this.index.player(this.localPlayerId);
    const order = this.plan.take(current, snapshot);
    if (order) this.client.buyShopItem(order);
    if (previous && current && previous.gold < current.gold)
      gameAudio.play("pickup");

    this.snapshotReceivedAt = now;
    if (snapshot.status !== this.lastSnapshotStatus)
      gameAudio.setMusic(snapshot.status === "playing");
    this.lastSnapshotStatus = snapshot.status;

    if (snapshot.status === "playing") {
      gameAudio.setWave(snapshot.mode === "zombie" ? snapshot.defense.wave : 0);
      this.hud.hideCountdown();
    }

    this.reconcilePrediction(current);

    if (snapshot.status === "finished") {
      if (!this.gameOverOverlay)
        this.handleGameOver(
          this.client.gameOver ?? resultFromSnapshot(snapshot),
        );
    } else this.removeGameOverOverlay();
  }

  private handleStarting(payload: GameStartingPayload): void {
    if (this.lastSnapshotStatus !== "countdown") {
      this.closeGameMenu();
      this.resetDynamic();
    }
    this.lastSnapshotStatus = "countdown";
    if (payload.map) this.applyMap(payload.map);
    this.hud.showCountdown(payload.countdown);
    gameAudio.play("countdown");
  }

  private handleStarted(payload: GameStartedPayload): void {
    this.resetDynamic();
    this.lastSnapshotStatus = payload.status;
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
    // The terminal snapshot and game:over can describe the same result.
    if (this.disposed || equal(this.gameOverPayload, payload)) return;
    this.closeGameMenu();
    this.chat.close();
    this.shopPanel?.close();
    if (this.dialogOpen) closeAllModals();
    this.lastSnapshotStatus = "finished";
    this.hud.hideCountdown();
    if (!this.gameOverOverlay) {
      gameAudio.setMusic(false);
      gameAudio.play(
        wonMatch(
          payload.winnerId,
          this.localPlayerId,
          this.index.player(this.localPlayerId)?.team,
        )
          ? "win"
          : "lose",
      );
    }
    this.showGameOver(payload);
  }

  private handleEvents(payload: GameEventsPayload): void {
    if (this.disposed || !payload || !Array.isArray(payload.events)) return;

    if (this.client.map && this.map !== this.client.map)
      this.applyMap(this.client.map);
    presentCombatEvents(payload.events, {
      field: this.field,
      effectLayer: this.effectLayer,
      hud: this.hud,
      index: this.index,
      players: this.client.players,
      map: this.map,
      yaw: this.input.yaw,
      localPlayerId: this.localPlayerId,
      lastLocalShotPreviewAt: this.feedback.lastLocalShotPreviewAt,
      applyShake: this.camera.shake,
    });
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
    this.presence.sync(payload.players);
    const isHost =
      payload.hostId !== null && payload.hostId === this.client.playerId;
    if (isHost === this.lastIsHost) return;
    this.closeGameMenu();
    this.lastIsHost = isHost;
    if (this.gameOverPayload && this.gameOverOverlay) {
      this.showGameOver(this.gameOverPayload);
    }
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
    if (this.disposed || platform().settings.disableChat) return;
    if (message.roomId !== this.client.roomId) return;
    this.hud.pushChat(message, this.localPlayerId);
  }

  private handlePlatformJoin(params: Record<string, string>): void {
    const roomId = platformInviteRoomId(params);
    if (!roomId || roomId === this.client.roomId) return;
    setPendingPlatformInvite(roomId);
    this.chat.close();
    this.hud.clearChat();
    this.closeGameMenu();
    this.navigateToLobby(true);
  }

  private setGameplayActive(active: boolean): void {
    if (this.gameplayActive === active) return;
    this.gameplayActive = active;
    if (active) platform().gameplayStart();
    else platform().gameplayStop();
  }

  private reconcilePrediction(local: PlayerSnapshot | undefined): void {
    if (!local) {
      this.predictor.reset();
      return;
    }
    this.input.syncSeq(local.lastProcessedSeq);
    this.predictor.sync(
      local,
      this.index.vehicleFor(local.id),
      this.latestSnapshot ?? undefined,
    );
  }

  private canShop(): boolean {
    const snapshot = this.latestSnapshot;
    if (!snapshot || snapshot.status !== "playing") return false;
    const local = this.index.player(this.localPlayerId);
    if (!local || local.isDead) return false;
    return this.client.connected;
  }

  private openShop(): void {
    if (
      this.disposed ||
      this.dialogOpen ||
      this.shopPanel ||
      this.gameMenuOverlay ||
      this.gameOverOverlay ||
      this.roomClosed ||
      this.chat.active ||
      !this.canShop()
    ) {
      return;
    }
    const panel = new ShopPanel(this.client, this.plan);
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
    if (this.chat.active) {
      if (
        event.code === "Escape" &&
        !event.isComposing &&
        event.keyCode !== 229
      ) {
        event.preventDefault();
        this.chat.close();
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
      this.canShop()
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
      !platform().settings.disableChat &&
      !this.gameOverOverlay &&
      !this.gameMenuOverlay &&
      !this.roomClosed &&
      !this.navigating &&
      this.client.connected
    );
  }

  private openChat(): void {
    if (this.canOpenChat()) this.chat.open();
  }
  private suspendInput(suspended: boolean) {
    this.input.setSuspended(suspended);
    this.touchControls?.setSuspended(suspended);
  }
  private toggleGameMenu(): void {
    if (this.chat.active) {
      this.chat.close();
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
      chatEnabled: !platform().settings.disableChat,

      onResume: () => this.closeGameMenu(),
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
    this.suspendInput(true);
  }

  /** Keep the game input neutral while a native DOM dialog owns the screen. */
  private suspendForDialog(promise: Promise<unknown>): void {
    this.dialogOpen = true;
    this.suspendInput(true);
    void promise.finally(() => {
      if (this.disposed) return;
      this.dialogOpen = false;
      const suspended = !!this.gameMenuOverlay || !!this.gameOverOverlay;
      this.suspendInput(suspended);
    });
  }

  private closeGameMenu(): void {
    if (!this.gameMenuOverlay) return;
    this.gameMenuOverlay.destroy();
    this.gameMenuOverlay = null;
    if (!this.disposed) {
      this.suspendInput(false);
    }
  }

  private showGameOver(payload: GameOverPayload): void {
    this.setGameplayActive(false);
    this.gameOverOverlay?.destroy({ children: true });
    this.gameOverPayload = payload;
    this.touchControls?.setSuspended(true);
    const scores =
      payload.scores.length || !this.latestSnapshot
        ? payload.scores
        : resultFromSnapshot(this.latestSnapshot).scores;
    const overlay = new GameOverOverlay({
      ...payload,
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

  private removeGameOverOverlay(): void {
    if (!this.gameOverOverlay) return;
    this.gameOverOverlay.removeFromParent();
    this.gameOverOverlay.destroy({ children: true });
    this.gameOverOverlay = null;
    this.gameOverPayload = null;
    if (!this.disposed) this.touchControls?.setSuspended(false);
  }

  private applyMap(map: GameMap): void {
    this.map = map;
    this.minimap.setMap(map);
    this.predictor.setObstacles(map.obstacles, map.houses);
  }

  private resetDynamic(): void {
    this.plan.item = null;
    this.index.replace(null);
    this.field.clear();
    this.effectLayer.clear();
    this.predictor.reset();

    this.snapshotReceivedAt = 0;
    this.feedback.reset();
    this.lastPredictedSeq = 0;
    this.predictionAt = 0;
    this.removeGameOverOverlay();
    this.camera.resetShake();
    this.input.clearKeys();
    this.touchControls?.reset();
    this.hud.reset();
  }

  private estimatedServerTime(now: number): number {
    if (!this.latestSnapshot) return 0;
    return this.latestSnapshot.serverTime + (now - this.snapshotReceivedAt);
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
      this.chat.active ||
      this.gameMenuOverlay ||
      this.gameOverOverlay ||
      this.roomClosed
    ) {
      return null;
    }

    if (
      localSnapshot.vehicleSeat === "driver" &&
      this.index.vehicleFor(localSnapshot.id)?.equipment
    )
      return null;
    return projectAimGuide(
      this.map,
      focus,
      aim,
      localSnapshot,
      this.input,
      this.worldContainer.scale.x,
      this.worldContainer.position,
    );
  }

  private cameraOffset(focus: { x: number; y: number }, shake = false) {
    return this.camera.offset(
      focus,
      this.viewportW,
      this.viewportH,
      this.input.yaw,
      shake,
    );
  }
  private applyTransform(camera: { x: number; y: number; scale: number }) {
    this.worldContainer.scale.set(camera.scale, 0.8 * camera.scale);
    this.effectLayer.rotation = -this.input.yaw;
    this.worldContainer.position.set(camera.x, camera.y);
  }
  private applyCameraNow(): void {
    const local = this.index.player(this.localPlayerId);
    const focus = this.predictor.isReady()
      ? this.predictor.getPosition()
      : local
        ? { x: local.x, y: local.y }
        : { x: 0, y: 0 };
    this.camera.snap(focus);
    this.applyTransform(this.cameraOffset(focus));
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
