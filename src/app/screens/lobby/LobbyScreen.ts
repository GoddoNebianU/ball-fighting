import type { Ticker } from "pixi.js";
import { Container, Graphics, Text } from "pixi.js";

import type {
  AiDifficulty,
  ChatMessagePayload,
  CreateRoomPayload,
  JoinRoomPayload,
  RoomErrorCode,
  RoomErrorPayload,
  RoomListEntry,
  RoomPlayerInfo,
  RoomStatePayload,
} from "@shared/net/protocol";
import type { GameStatus } from "@shared/sim/types";

import { engine } from "../../getEngine";
import { NetworkClient } from "../../multiplayer/NetworkClient";
import {
  closeAllModals,
  confirmDialog,
  createRoomDialog,
  type CreateRoomDialogResult,
  openHelpDialog,
  openSettingsDialog,
  promptText,
} from "../../ui/DomModal";

import {
  clearContainer,
  colorForName,
  drawPanel,
  drawPill,
  formatRoomStatus,
  formatStatusColor,
  lobbyText,
  LobbyButton,
  mixColor,
  PALETTE,
  truncateText,
} from "./LobbyUI";

const STORAGE_NAME_KEY = "bf_player_name";
const STORAGE_SESSION_KEY = "bf_session_token";
const PLAYER_NAME_MAX = 16;
const ROOM_LIST_REFRESH_MS = 2000;
const QUICK_START_TIMEOUT_MS = 500;
const CHAT_LINES = 10;
const CHAT_HISTORY_LIMIT = 50;
const TOAST_WIDTH = 330;
const TOAST_HEIGHT = 44;
const TOAST_DURATION_MS = 2600;
const MAX_TOASTS = 1;
const MAX_MESSAGE_LENGTH = 120;

const ROOM_ERROR_TEXT: Record<RoomErrorCode, string> = {
  room_full: "房间已满",
  wrong_password: "房间密码错误",
  room_not_found: "房间不存在或已关闭",
  already_in_room: "你已经在房间中了",
  game_already_started: "游戏已经开始，无法加入",
  not_in_room: "你当前不在房间中",
  not_host: "只有房主可以开始游戏",
  invalid_request: "请求无效，请重试",
};

const CLOSED_REASON_TEXT: Record<string, string> = {
  server_shutdown: "服务器关闭了房间",
  empty: "房间已空，自动关闭",
};

type LobbyView = "menu" | "roomList" | "waiting";
type PendingAction = "join" | "create" | "start" | null;
type ToastTone = "info" | "error";

interface ToastEntry {
  node: Container;
  expiresAt: number;
}

interface CountdownState {
  node: Container;
  dim: Graphics;
  ring: Graphics;
  label: Text;
  value: number;
  nextTickAt: number;
}

interface QuickStartState {
  deadline: number;
}

export class LobbyScreen extends Container {
  private readonly net = NetworkClient.getInstance();
  private readonly backdrop = new Graphics();
  private readonly viewLayer = new Container();
  private readonly countdownLayer = new Container();
  private readonly toastLayer = new Container();
  private readonly banner = new Container();
  private readonly bannerBg = new Graphics();
  private readonly bannerLabel: Text;
  private readonly status = new Container();
  private readonly statusDot = new Graphics();
  private readonly statusLabel: Text;

  private screenWidth = 0;
  private screenHeight = 0;
  private playerName = "";
  private playerColor = 0;

  private active = false;
  private view: LobbyView = "menu";
  private unsubscribers: Array<() => void> = [];
  private rooms: RoomListEntry[] = [];
  private roomsLoaded = false;
  private waitingPlayers: RoomPlayerInfo[] = [];
  private chatMessages: ChatMessagePayload[] = [];
  private toasts: ToastEntry[] = [];
  private countdown: CountdownState | null = null;
  private chatInput: HTMLDivElement | null = null;
  private chatPanelLeft = 0;
  private chatPanelTop = 0;
  private chatPanelWidth = 0;
  private chatPanelHeight = 0;

  private quickStart: QuickStartState | null = null;
  private actionPending: PendingAction = null;
  private pendingQuickJoin = false;
  private dialogOpen = false;
  private resumePending = false;
  private enteredRoomId: string | null = null;
  private lastRoomListRequest = Number.NEGATIVE_INFINITY;
  private lastConnectionState = "";
  private gameNavTimer: number | null = null;
  private navigating = false;

  constructor() {
    super();

    this.playerName = this.loadPlayerName();
    this.playerColor = colorForName(this.playerName);

    this.bannerLabel = lobbyText("", {
      fontSize: 14,
      fontWeight: "600",
      fill: PALETTE.text,
    });
    this.statusLabel = lobbyText("", {
      fontSize: 13,
      fontWeight: "600",
      fill: PALETTE.textDim,
    });

    this.buildStatusRow();
    this.buildBanner();

    this.addChild(
      this.backdrop,
      this.viewLayer,
      this.countdownLayer,
      this.toastLayer,
      this.banner,
      this.status,
    );

    const width = engine().screen.width;
    const height = engine().screen.height;
    if (width > 0 && height > 0) {
      this.drawBackdrop(width, height);
    }
  }

  public async show(): Promise<void> {
    this.active = false;
    this.cleanupSession();
    this.destroyVisuals();
    this.active = true;

    if (this.screenWidth <= 0 || this.screenHeight <= 0) {
      this.screenWidth = Math.max(1, engine().screen.width);
      this.screenHeight = Math.max(1, engine().screen.height);
    }

    this.view = "menu";
    this.rooms = [];
    this.roomsLoaded = false;
    this.waitingPlayers = [];
    this.chatMessages = [];
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.navigating = false;
    this.enteredRoomId = null;
    this.lastRoomListRequest = Number.NEGATIVE_INFINITY;
    this.lastConnectionState = "";
    this.resumePending = !this.net.roomId && this.hasStoredSession();

    this.subscribe();
    this.net.connect();
    this.updateChrome();

    if (this.net.roomId) {
      this.enteredRoomId = this.net.roomId;
      this.waitingPlayers = [...this.net.players];
      this.view = "waiting";
      this.renderView();

      if (this.net.status === "playing" || this.net.status === "countdown") {
        this.toast("正在进入对战…");
        this.scheduleNavigateToGame(80);
      } else if (this.net.status === "finished") {
        this.toast("上一局已结束，等待房主开始新一局");
      }
      return;
    }

    this.view = "menu";
    this.renderView();

    if (this.resumePending) {
      this.toast("正在尝试恢复上次的房间…");
    }
  }

  public async hide(): Promise<void> {
    this.active = false;
    this.cleanupSession();
  }

  public reset(): void {
    this.active = false;
    this.navigating = false;
    this.cleanupSession();
    this.destroyVisuals();

    this.rooms = [];
    this.roomsLoaded = false;
    this.waitingPlayers = [];
    this.chatMessages = [];
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.resumePending = false;
    this.enteredRoomId = null;
    this.lastConnectionState = "";
    this.view = "menu";

    this.updateChrome();
  }

  public update(_time: Ticker): void {
    if (!this.active) return;

    const now = performance.now();
    this.updateToasts(now);
    this.updateCountdown(now);
    this.updateChrome();

    if (this.quickStart && now >= this.quickStart.deadline) {
      this.quickStart = null;
      if (!this.actionPending) {
        this.createFallbackRoom();
      }
    }
  }

  public resize(width: number, height: number): void {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.drawBackdrop(width, height);
    this.layoutStatus();
    this.banner.position.set(Math.max(20, width / 2 - 230), 18);
    this.layoutCountdown();
    this.layoutToasts();
    this.layoutChatBar();

    if (this.active) {
      this.renderView();
    }
  }

  private subscribe(): void {
    this.unsubscribeAll();
    const net = this.net;

    this.unsubscribers.push(
      net.on("room:list", (data) => this.handleRoomList(data)),
      net.on("room:created", () => this.handleEnteredRoom("created")),
      net.on("room:joined", () => this.handleEnteredRoom("joined")),
      net.on("room:resumed", () => {
        this.resumePending = false;
        this.handleEnteredRoom("resumed");
      }),
      net.on("room:state", (data) => this.handleRoomState(data)),
      net.on("room:player_joined", (data) => this.handlePlayerJoined(data)),
      net.on("room:player_left", (data) => this.handlePlayerLeft(data)),
      net.on("room:closed", (data) => this.handleRoomClosed(data)),
      net.on("room:error", (data) => this.handleRoomError(data)),
      net.on("chat:message", (data) => this.handleChatMessage(data)),
      net.on("game:starting", (data) => this.handleGameStarting(data)),
      net.on("game:started", () => this.handleGameStarted()),
      net.on("connectionState", () => this.updateChrome()),
      net.on("connected", () => {
        this.updateChrome();
        if (this.view === "roomList") {
          this.requestRooms(true);
        }
      }),
      net.on("disconnected", () => this.updateChrome()),
    );
  }

  private unsubscribeAll(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
  }

  private cleanupSession(): void {
    this.unsubscribeAll();
    this.removeChatBar();
    closeAllModals();

    if (this.gameNavTimer !== null) {
      window.clearTimeout(this.gameNavTimer);
      this.gameNavTimer = null;
    }
  }

  private destroyVisuals(): void {
    this.clearCountdown();
    clearContainer(this.viewLayer);
    clearContainer(this.countdownLayer);
    clearContainer(this.toastLayer);
    this.toasts = [];
  }

  private handleEnteredRoom(kind: "created" | "joined" | "resumed"): void {
    const roomId = this.net.roomId;
    const roomChanged = roomId !== this.enteredRoomId;
    this.enteredRoomId = roomId;

    if (roomChanged) {
      this.chatMessages = [];
    }

    this.waitingPlayers = [...this.net.players];
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.view = "waiting";
    this.renderView();

    if (this.net.status === "playing" || this.net.status === "countdown") {
      this.scheduleNavigateToGame(80);
      return;
    }

    const roomName = truncateText(this.net.roomName || "房间", 18);
    if (kind === "created") {
      this.toast(`房间「${roomName}」已创建`);
    } else if (kind === "joined") {
      this.toast(`已加入「${roomName}」`);
    } else {
      this.toast(`已恢复「${roomName}」的连接`);
    }
  }

  private handleRoomList(data: unknown): void {
    const rooms = readRoomList(data);
    if (rooms === null) return;

    this.rooms = rooms;
    this.roomsLoaded = true;
    this.lastRoomListRequest = performance.now();

    if (this.view === "roomList") {
      this.renderView();
    }

    if (this.quickStart) {
      this.resolveQuickStart(rooms);
    }
  }

  private handleRoomState(data: unknown): void {
    const state = readRoomState(data);
    if (!state) return;

    this.waitingPlayers = state.players;

    if (this.view === "waiting") {
      this.renderView();
    } else if (this.net.roomId) {
      this.enteredRoomId = this.net.roomId;
      this.view = "waiting";
      this.renderView();
    }

    if (state.status === "playing") {
      this.scheduleNavigateToGame(80);
    }
  }

  private handlePlayerJoined(data: unknown): void {
    const player = readPlayerPayload(data);
    if (!player) return;

    if (!this.waitingPlayers.some((entry) => entry.id === player.id)) {
      this.waitingPlayers.push(player);
    }

    if (this.view === "waiting") {
      this.renderView();
    }

    if (player.id !== this.net.playerId) {
      this.toast(`${truncateText(player.name, 10)} 加入了房间`);
    }
  }

  private handlePlayerLeft(data: unknown): void {
    const playerId = readStringField(data, "playerId");
    if (!playerId) return;

    this.waitingPlayers = this.waitingPlayers.filter(
      (player) => player.id !== playerId,
    );

    if (this.view === "waiting") {
      this.renderView();
      this.toast("有玩家离开了房间");
    }
  }

  private handleRoomClosed(data: unknown): void {
    this.cancelGameNavigation();
    const reason = readStringField(data, "reason") ?? "empty";
    const message = CLOSED_REASON_TEXT[reason] ?? "房间已关闭";

    this.enteredRoomId = null;
    this.chatMessages = [];
    this.waitingPlayers = [];
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.clearCountdown();

    if (this.view === "waiting") {
      this.view = "menu";
      this.renderView();
    }

    this.toast(message, "error");
  }

  private handleRoomError(data: unknown): void {
    const payload = readRoomError(data);
    if (!payload) return;

    const wasQuickJoin = this.pendingQuickJoin;
    this.pendingQuickJoin = false;
    this.actionPending = null;
    this.quickStart = null;

    this.toast(ROOM_ERROR_TEXT[payload.error], "error");

    if (payload.error === "room_not_found" && this.resumePending) {
      this.resumePending = false;
      this.net.leaveRoom();
      this.view = "menu";
      this.renderView();
      return;
    }

    if (payload.error === "room_not_found" && this.view === "roomList") {
      this.requestRooms(true);
      return;
    }

    if (wasQuickJoin && this.view !== "waiting") {
      this.createFallbackRoom();
    }
  }

  private handleChatMessage(data: unknown): void {
    const message = readChatMessage(data);
    if (!message || this.view !== "waiting") return;

    this.chatMessages.push(message);
    if (this.chatMessages.length > CHAT_HISTORY_LIMIT) {
      this.chatMessages.splice(
        0,
        this.chatMessages.length - CHAT_HISTORY_LIMIT,
      );
    }
    this.renderView();
  }

  private handleGameStarting(data: unknown): void {
    this.actionPending = null;
    this.showCountdown(readCountdown(data));
  }

  private handleGameStarted(): void {
    this.actionPending = null;
    this.clearCountdown();
    this.scheduleNavigateToGame(0);
  }

  private updateChrome(): void {
    const state = this.net.connectionState;

    if (state !== this.lastConnectionState) {
      if (
        this.active &&
        this.lastConnectionState === "disconnected" &&
        state === "connected"
      ) {
        this.toast("网络已重新连接");
      }
      this.lastConnectionState = state;
      this.refreshChrome(state);
    }

    this.banner.visible = this.active && state !== "connected";
  }

  private refreshChrome(state: string): void {
    const connected = state === "connected";
    const connecting = state === "connecting";
    const color = connected
      ? PALETTE.success
      : connecting
        ? PALETTE.gold
        : PALETTE.danger;

    this.statusDot.clear();
    this.statusDot.circle(5, 0, 4).fill({ color });
    this.statusLabel.text = connected
      ? "已连接 · 多人服务器"
      : connecting
        ? "正在连接服务器…"
        : "未连接 · 点击重连";
    this.statusLabel.style.fill = color;
    this.status.cursor = connected ? "default" : "pointer";

    this.paintBanner(state);

    const input = this.chatInput?.querySelector<HTMLInputElement>("input");
    if (input) {
      input.disabled = !connected;
      input.placeholder = connected
        ? "发送消息…按 Enter 发送"
        : "等待网络连接…";
    }
  }

  private paintBanner(state: string): void {
    const color = state === "connecting" ? PALETTE.gold : PALETTE.danger;
    this.bannerBg.clear();
    this.bannerBg
      .roundRect(0, 0, 460, 42, 12)
      .fill({
        color: mixColor(PALETTE.panelDeep, color, 0.18),
        alpha: 0.96,
      })
      .stroke({ width: 1, color, alpha: 0.62 });
    this.bannerLabel.text =
      state === "connecting"
        ? "正在连接多人服务器…"
        : "网络已断开 · 正在自动重连 · 点击重试";
    this.bannerLabel.style.fill =
      state === "connecting" ? PALETTE.gold : 0xffd7dc;
  }

  private buildStatusRow(): void {
    this.statusDot.circle(5, 0, 4).fill({ color: PALETTE.textMuted });
    this.statusLabel.position.set(16, -8);
    this.status.addChild(this.statusDot, this.statusLabel);
    this.status.eventMode = "static";
    this.status.cursor = "pointer";
    this.status.on("pointerdown", () => {
      if (!this.net.connected) {
        this.net.connect();
      }
    });
  }

  private buildBanner(): void {
    this.bannerLabel.anchor.set(0.5);
    this.bannerLabel.position.set(230, 21);
    this.banner.addChild(this.bannerBg, this.bannerLabel);
    this.banner.eventMode = "static";
    this.banner.cursor = "pointer";
    this.banner.visible = false;
    this.banner.on("pointerdown", () => this.net.connect());
  }

  private drawBackdrop(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;

    const graphics = this.backdrop;
    graphics.clear();

    const bands = 40;
    for (let index = 0; index < bands; index += 1) {
      graphics
        .rect(0, (height * index) / bands, width, height / bands + 1)
        .fill({
          color: mixColor(PALETTE.bg0, PALETTE.bg1, index / (bands - 1)),
        });
    }

    // Two soft arena glows, built from stacked translucent circles so the
    // backdrop keeps the same faceted feel as the in-game arena.
    const glow = (
      cx: number,
      cy: number,
      radius: number,
      color: number,
    ): void => {
      for (let layer = 10; layer >= 1; layer -= 1) {
        graphics.circle(cx, cy, (radius * layer) / 10).fill({
          color,
          alpha: 0.003 + (10 - layer) * 0.0009,
        });
      }
    };
    glow(
      width * 0.16,
      height * 0.18,
      Math.min(width, height) * 0.6,
      PALETTE.accent,
    );
    glow(
      width * 0.84,
      height * 0.88,
      Math.min(width, height) * 0.7,
      PALETTE.gold,
    );

    const centerX = width / 2;
    const centerY = height * 0.52;
    const ringBase = Math.min(width, height) * 0.62;
    for (let ring = 1; ring <= 4; ring += 1) {
      graphics.circle(centerX, centerY, (ringBase * ring) / 4).stroke({
        width: 1,
        color: PALETTE.lineBright,
        alpha: 0.055 - ring * 0.008,
      });
    }

    graphics.rect(0, 0, width, 2).fill({ color: PALETTE.accent, alpha: 0.16 });
    graphics
      .rect(0, height - 2, width, 2)
      .fill({ color: PALETTE.accent, alpha: 0.08 });
  }

  private renderView(): void {
    if (!this.active) return;

    if (this.screenWidth <= 0 || this.screenHeight <= 0) {
      this.screenWidth = Math.max(1, engine().screen.width);
      this.screenHeight = Math.max(1, engine().screen.height);
    }

    clearContainer(this.viewLayer);
    this.chatPanelLeft = 0;
    this.chatPanelTop = 0;
    this.chatPanelWidth = 0;
    this.chatPanelHeight = 0;

    if (this.view === "menu") {
      this.renderMenu();
    } else if (this.view === "roomList") {
      this.renderRoomList();
    } else {
      this.renderWaitingRoom();
    }

    this.layoutStatus();
    this.layoutToasts();
    this.syncChatBar();
  }

  private renderMenu(): void {
    const width = this.screenWidth;
    const height = this.screenHeight;
    const centerX = width / 2;
    const root = new Container();
    this.viewLayer.addChild(root);

    const compact = height < 640;
    const narrow = width < 620;
    const contentWidth = Math.min(680, width - (narrow ? 36 : 64));
    const emblemRadius = compact ? 26 : 32;
    const titleSize = compact ? 34 : 42;
    const totalHeight =
      emblemRadius * 2 +
      14 +
      titleSize +
      10 +
      18 +
      28 +
      64 +
      14 +
      58 +
      14 +
      50 +
      18 +
      38;

    let cursor = Math.max(28, (height - totalHeight) / 2);
    const emblemY = cursor + emblemRadius;
    cursor += emblemRadius * 2 + 14;

    const emblem = this.buildEmblem(centerX, emblemY, emblemRadius);
    root.addChild(emblem);

    const title = lobbyText("球球乱斗", {
      fontSize: titleSize,
      fontWeight: "800",
      fill: PALETTE.text,
      letterSpacing: 3,
    });
    title.anchor.set(0.5, 0);
    title.position.set(centerX, cursor);
    cursor += titleSize + 10;

    const subtitle = lobbyText("6 人竞技 · 先到 15 杀 · 全服务器判定", {
      fontSize: 13,
      fill: PALETTE.textDim,
      letterSpacing: 0.5,
    });
    subtitle.anchor.set(0.5, 0);
    subtitle.position.set(centerX, cursor);
    cursor += 18 + 28;

    const nameRow = this.buildNameRow(centerX, cursor, contentWidth);
    cursor += 64 + 14;

    const primary = new LobbyButton({
      text: "快速开始",
      width: contentWidth,
      height: 58,
      variant: "primary",
      fontSize: 18,
      onClick: () => this.startQuickMatch(),
    });
    primary.position.set(centerX - contentWidth / 2, cursor);
    cursor += 58 + 14;

    const halfWidth = (contentWidth - 12) / 2;
    const createButton = new LobbyButton({
      text: "创建房间",
      width: halfWidth,
      height: 50,
      variant: "secondary",
      fontSize: 15,
      onClick: () => void this.openCreateRoom(),
    });
    createButton.position.set(centerX - contentWidth / 2, cursor);

    const listButton = new LobbyButton({
      text: "浏览房间",
      width: halfWidth,
      height: 50,
      variant: "secondary",
      fontSize: 15,
      onClick: () => this.openRoomList(),
    });
    listButton.position.set(centerX + 6, cursor);
    cursor += 50 + 18;

    const footerWidth = 120;
    const helpButton = new LobbyButton({
      text: "操作说明",
      width: footerWidth,
      height: 38,
      variant: "ghost",
      fontSize: 13,
      onClick: () => void openHelpDialog(),
    });
    helpButton.position.set(centerX - footerWidth - 5, cursor);

    const settingsButton = new LobbyButton({
      text: "设置",
      width: footerWidth,
      height: 38,
      variant: "ghost",
      fontSize: 13,
      onClick: () => void openSettingsDialog(),
    });
    settingsButton.position.set(centerX + 5, cursor);

    root.addChild(
      title,
      subtitle,
      nameRow,
      primary,
      createButton,
      listButton,
      helpButton,
      settingsButton,
    );
  }

  /** Small drawn mascot used as the lobby brand mark. */
  private buildEmblem(
    centerX: number,
    centerY: number,
    radius: number,
  ): Container {
    const node = new Container();
    const graphics = new Graphics();

    for (let layer = 4; layer >= 1; layer -= 1) {
      graphics.circle(0, 0, (radius * layer) / 4 + 8).fill({
        color: PALETTE.accent,
        alpha: 0.012,
      });
    }
    graphics.circle(0, 0, radius).fill({ color: PALETTE.accent });
    graphics.circle(0, 0, radius).stroke({
      width: 3,
      color: PALETTE.bg0,
      alpha: 0.9,
    });
    graphics.circle(0, -radius * 0.12, radius * 0.82).fill({
      color: 0x9af4ff,
      alpha: 0.22,
    });
    const eyeRadius = radius * 0.2;
    const eyeY = -radius * 0.1;
    graphics.circle(-radius * 0.24, eyeY, eyeRadius).fill({
      color: PALETTE.white,
    });
    graphics.circle(radius * 0.24, eyeY, eyeRadius).fill({
      color: PALETTE.white,
    });
    graphics
      .circle(-radius * 0.21, eyeY + radius * 0.02, eyeRadius * 0.45)
      .fill({
        color: PALETTE.bg0,
      });
    graphics
      .circle(radius * 0.27, eyeY + radius * 0.02, eyeRadius * 0.45)
      .fill({
        color: PALETTE.bg0,
      });

    const smileStart = Math.PI * 0.2;
    const smileEnd = Math.PI * 0.8;
    const smileRadius = radius * 0.5;
    graphics
      .moveTo(
        Math.cos(smileStart) * smileRadius,
        Math.sin(smileStart) * smileRadius,
      )
      .arc(0, 0, smileRadius, smileStart, smileEnd)
      .stroke({ width: 2, color: PALETTE.bg0, alpha: 0.65 });

    node.addChild(graphics);
    node.position.set(centerX, centerY);
    return node;
  }

  private buildNameRow(centerX: number, y: number, width: number): Container {
    const row = new Container();
    const background = new Graphics();
    drawPanel(background, width, 64, { radius: 12 });
    row.addChild(background);

    const avatar = new Graphics();
    avatar.circle(0, 0, 14).fill({ color: this.playerColor });
    avatar.circle(0, 0, 14).stroke({
      width: 2,
      color: PALETTE.panelDeep,
      alpha: 0.9,
    });
    avatar.circle(4, -3, 3).fill({ color: PALETTE.white, alpha: 0.9 });
    avatar.circle(10, -3, 3).fill({ color: PALETTE.white, alpha: 0.9 });
    avatar.position.set(30, 32);

    const label = lobbyText("你的昵称", {
      fontSize: 10,
      fontWeight: "600",
      fill: PALETTE.textMuted,
      letterSpacing: 1,
    });
    label.position.set(54, 13);

    const name = lobbyText(this.playerName, {
      fontSize: 18,
      fontWeight: "700",
      fill: this.playerColor,
    });
    name.position.set(54, 30);

    const edit = lobbyText("修改", {
      fontSize: 11,
      fontWeight: "600",
      fill: PALETTE.textMuted,
    });
    edit.anchor.set(1, 0.5);
    edit.position.set(width - 20, 32);

    row.addChild(avatar, label, name, edit);
    row.position.set(centerX - width / 2, y);
    row.eventMode = "static";
    row.cursor = "pointer";

    row.on("pointerover", () => {
      drawPanel(background, width, 64, {
        fill: PALETTE.panelRaised,
        border: PALETTE.lineBright,
        radius: 12,
      });
      edit.style.fill = PALETTE.accent;
    });
    row.on("pointerout", () => {
      drawPanel(background, width, 64, { radius: 12 });
      edit.style.fill = PALETTE.textMuted;
    });
    row.on("pointerdown", () => {
      void this.editPlayerName();
    });

    return row;
  }

  private openRoomList(): void {
    this.quickStart = null;
    this.view = "roomList";
    this.renderView();
    this.requestRooms(true);
  }

  private renderRoomList(): void {
    const width = this.screenWidth;
    const height = this.screenHeight;
    const centerX = width / 2;
    const margin = width < 640 ? 18 : 40;
    const root = new Container();
    this.viewLayer.addChild(root);

    const backButton = new LobbyButton({
      text: "返回",
      width: 88,
      height: 38,
      variant: "ghost",
      fontSize: 13,
      onClick: () => {
        this.quickStart = null;
        this.view = "menu";
        this.renderView();
      },
    });
    backButton.position.set(margin, 24);

    const refreshButton = new LobbyButton({
      text: "刷新",
      width: 88,
      height: 38,
      variant: "secondary",
      fontSize: 13,
      onClick: () => this.requestRooms(true, true),
    });
    refreshButton.position.set(width - margin - 88, 24);

    const title = lobbyText("房间列表", {
      fontSize: 24,
      fontWeight: "800",
      fill: PALETTE.text,
    });
    title.anchor.set(0.5, 0);
    title.position.set(centerX, 18);

    const meta = lobbyText(
      this.roomsLoaded
        ? `${this.rooms.length} 个房间 · 自动同步`
        : "正在获取房间列表…",
      {
        fontSize: 12,
        fill: PALETTE.textMuted,
      },
    );
    meta.anchor.set(0.5, 0);
    meta.position.set(centerX, 50);

    root.addChild(backButton, refreshButton, title, meta);

    const listWidth = Math.min(900, width - margin * 2);
    const listLeft = centerX - listWidth / 2;
    const listTop = 96;
    const rowHeight = 66;
    const rowGap = 8;
    const listBottom = height - 34;
    const visibleRows = Math.max(
      1,
      Math.floor((listBottom - listTop + rowGap) / (rowHeight + rowGap)),
    );

    if (this.rooms.length === 0) {
      const emptyWidth = Math.min(540, listWidth);
      const empty = new Container();
      const emptyBg = new Graphics();
      drawPanel(emptyBg, emptyWidth, 214, { fill: PALETTE.panelDeep });
      empty.addChild(emptyBg);

      const icon = new Graphics();
      icon.circle(0, 0, 26).stroke({
        width: 2,
        color: PALETTE.textMuted,
        alpha: 0.8,
      });
      icon.circle(0, 0, 10).stroke({
        width: 2,
        color: PALETTE.textMuted,
        alpha: 0.5,
      });
      icon.position.set(emptyWidth / 2, 46);

      const emptyTitle = lobbyText(
        this.roomsLoaded ? "暂无公开房间" : "正在获取房间列表…",
        {
          fontSize: 19,
          fontWeight: "700",
          fill: PALETTE.text,
        },
      );
      emptyTitle.anchor.set(0.5);
      emptyTitle.position.set(emptyWidth / 2, 92);

      const emptyHint = lobbyText(
        this.roomsLoaded ? "直接开始一局，或创建自己的房间" : "请稍候…",
        {
          fontSize: 12,
          fill: PALETTE.textMuted,
        },
      );
      emptyHint.anchor.set(0.5);
      emptyHint.position.set(emptyWidth / 2, 118);

      const quick = new LobbyButton({
        text: "快速开始",
        width: 160,
        height: 44,
        variant: "primary",
        fontSize: 14,
        onClick: () => this.startQuickMatch(),
      });
      quick.position.set(emptyWidth / 2 - 170, 146);

      const create = new LobbyButton({
        text: "创建房间",
        width: 160,
        height: 44,
        variant: "secondary",
        fontSize: 14,
        onClick: () => void this.openCreateRoom(),
      });
      create.position.set(emptyWidth / 2 + 10, 146);

      empty.addChild(icon, emptyTitle, emptyHint, quick, create);
      empty.position.set(centerX - emptyWidth / 2, listTop);
      root.addChild(empty);
      return;
    }

    this.rooms.slice(0, visibleRows).forEach((room, index) => {
      const joinable = this.isJoinable(room);
      const row = new Container();
      const background = new Graphics();
      drawPanel(background, listWidth, rowHeight, {
        fill: joinable ? PALETTE.panel : PALETTE.panelDeep,
        border: joinable ? PALETTE.line : PALETTE.lineSoft,
        radius: 12,
        alpha: joinable ? 0.96 : 0.82,
      });

      const statusColor = formatStatusColor(room.status);
      const dot = new Graphics();
      dot.circle(0, 0, 5).fill({ color: statusColor });
      dot.position.set(26, rowHeight / 2);

      const name = lobbyText(truncateText(room.name, 30), {
        fontSize: 17,
        fontWeight: "700",
        fill: joinable ? PALETTE.text : PALETTE.textDim,
      });
      name.position.set(44, 14);

      const parts = [
        `${room.playerCount}/${room.maxPlayers} 人`,
        formatRoomStatus(room.status),
      ];
      if (room.hasPassword) parts.push("密码房");
      const detail = lobbyText(parts.join("  ·  "), {
        fontSize: 12,
        fill: room.hasPassword ? PALETTE.gold : PALETTE.textMuted,
      });
      detail.position.set(44, 38);

      const action = joinable
        ? "加入 →"
        : room.status === "waiting"
          ? "已满"
          : formatRoomStatus(room.status);
      const hint = lobbyText(action, {
        fontSize: 13,
        fontWeight: "700",
        fill: joinable ? PALETTE.accent : PALETTE.textMuted,
      });
      hint.anchor.set(1, 0.5);
      hint.position.set(listWidth - 24, rowHeight / 2);

      row.addChild(background, dot, name, detail, hint);
      row.position.set(listLeft, listTop + index * (rowHeight + rowGap));

      if (joinable) {
        row.eventMode = "static";
        row.cursor = "pointer";
        row.on("pointerover", () => {
          drawPanel(background, listWidth, rowHeight, {
            fill: PALETTE.panelRaised,
            border: PALETTE.lineBright,
            radius: 12,
          });
        });
        row.on("pointerout", () => {
          drawPanel(background, listWidth, rowHeight, {
            fill: PALETTE.panel,
            border: PALETTE.line,
            radius: 12,
          });
        });
        row.on("pointerdown", () => {
          void this.joinRoom(room);
        });
      } else {
        row.alpha = 0.62;
      }

      root.addChild(row);
    });

    if (this.rooms.length > visibleRows) {
      const more = lobbyText(
        `仅显示 ${visibleRows} / ${this.rooms.length} 个房间`,
        {
          fontSize: 11,
          fill: PALETTE.textMuted,
        },
      );
      more.anchor.set(0.5, 0);
      more.position.set(
        centerX,
        listTop + visibleRows * (rowHeight + rowGap) + 2,
      );
      root.addChild(more);
    }
  }

  private renderWaitingRoom(): void {
    const width = this.screenWidth;
    const height = this.screenHeight;
    const root = new Container();
    this.viewLayer.addChild(root);

    const narrow = width < 820;
    const short = height < 560;
    const margin = narrow ? 16 : 40;
    const headerTop = short ? 14 : 28;
    const titleSize = short ? 20 : narrow ? 24 : 28;
    const roomName = truncateText(
      this.net.roomName || "未命名房间",
      narrow ? 14 : 22,
    );

    const title = lobbyText(roomName, {
      fontSize: titleSize,
      fontWeight: "800",
      fill: PALETTE.text,
    });
    title.position.set(margin, headerTop);
    root.addChild(title);

    const statusColor = formatStatusColor(this.net.status);
    if (!narrow) {
      const pill = new Container();
      const pillBg = new Graphics();
      drawPill(pillBg, 76, 26, statusColor);
      const pillLabel = lobbyText(formatRoomStatus(this.net.status), {
        fontSize: 11,
        fontWeight: "700",
        fill: statusColor,
      });
      pillLabel.anchor.set(0.5);
      pillLabel.position.set(38, 13);
      pill.addChild(pillBg, pillLabel);
      pill.position.set(
        Math.min(margin + title.width + 14, width - margin - 170),
        headerTop + titleSize / 2 - 13,
      );
      root.addChild(pill);
    }

    const humans = this.waitingPlayers.filter((player) => !player.isAI).length;
    const aiLabel = formatAiDifficulty(this.net.aiDifficulty);
    const meta = lobbyText(
      narrow
        ? `${formatRoomStatus(this.net.status)} · 3 分钟 · 先到 15 杀 · AI ${aiLabel}`
        : `3 分钟 · 先到 15 杀 · AI ${aiLabel}`,
      {
        fontSize: 11,
        fill: narrow ? statusColor : PALETTE.textMuted,
      },
    );
    meta.position.set(margin, headerTop + titleSize + 7);
    root.addChild(meta);

    const leaveButton = new LobbyButton({
      text: "离开",
      width: narrow ? 72 : 88,
      height: 36,
      variant: "ghost",
      fontSize: 12,
      onClick: () => void this.requestLeaveRoom(),
    });
    leaveButton.position.set(
      width - margin - leaveButton.width,
      narrow ? 54 : headerTop - 2,
    );
    root.addChild(leaveButton);

    const contentTop = narrow ? 104 : short ? 82 : headerTop + titleSize + 34;
    const contentBottom = height - (narrow ? 18 : 26);
    const gap = 18;

    let rosterX = margin;
    let rosterY = contentTop;
    let rosterWidth: number;
    let rosterHeight: number;
    let chatX = 0;
    let chatY = 0;
    let chatWidth = 0;
    let chatHeight = 0;
    let showChat = false;

    const rowHeight = short || narrow ? 42 : 46;
    const count = this.waitingPlayers.length;
    const rosterNeeded =
      48 + count * (rowHeight + 6) + (this.net.isHost ? 64 : 42) + 10;
    const availableHeight = Math.max(180, contentBottom - contentTop);

    if (!narrow) {
      rosterWidth = Math.min(
        500,
        Math.max(360, (width - margin * 2 - gap) * 0.44),
      );
      rosterHeight = availableHeight;
      chatX = rosterX + rosterWidth + gap;
      chatY = contentTop;
      chatWidth = width - margin - chatX;
      chatHeight = availableHeight;
      showChat = chatWidth >= 280;
    } else {
      rosterWidth = width - margin * 2;
      rosterHeight = short
        ? availableHeight
        : Math.min(availableHeight, Math.max(210, rosterNeeded));
      if (!short) {
        chatX = margin;
        chatY = contentTop + rosterHeight + 12;
        chatWidth = rosterWidth;
        chatHeight = contentBottom - chatY;
        showChat = chatHeight >= 120;
      }
    }

    this.chatPanelLeft = showChat ? chatX : 0;
    this.chatPanelTop = showChat ? chatY : 0;
    this.chatPanelWidth = showChat ? chatWidth : 0;
    this.chatPanelHeight = showChat ? chatHeight : 0;

    const roster = this.buildRoster(
      rosterWidth,
      rosterHeight,
      humans,
      short || narrow,
    );
    roster.position.set(rosterX, rosterY);
    root.addChild(roster);

    if (!showChat) return;

    const chatPanel = new Container();
    chatPanel.position.set(chatX, chatY);
    const chatBg = new Graphics();
    drawPanel(chatBg, chatWidth, chatHeight);
    chatPanel.addChild(chatBg);

    const chatTitle = lobbyText("聊天", {
      fontSize: 15,
      fontWeight: "700",
      fill: PALETTE.text,
    });
    chatTitle.position.set(18, 15);

    chatPanel.addChild(chatTitle);

    const logTop = 48;
    const logBottom = chatHeight - 62;
    const lineHeight = 23;
    const maxLines = Math.max(1, Math.floor((logBottom - logTop) / lineHeight));
    const messages = this.chatMessages.slice(-Math.min(CHAT_LINES, maxLines));

    if (messages.length === 0) {
      const midY = (logTop + logBottom) / 2;
      const bubble = new Graphics();
      bubble
        .roundRect(-16, -14, 32, 22, 7)
        .stroke({ width: 1.5, color: PALETTE.textMuted, alpha: 0.7 });
      bubble
        .moveTo(-3, 8)
        .lineTo(0, 14)
        .lineTo(5, 8)
        .stroke({ width: 1.5, color: PALETTE.textMuted, alpha: 0.7 });
      bubble.position.set(chatWidth / 2, midY - 18);

      const placeholder = lobbyText("还没有消息", {
        fontSize: 12,
        fill: PALETTE.textMuted,
      });
      placeholder.anchor.set(0.5);
      placeholder.position.set(chatWidth / 2, midY + 10);
      chatPanel.addChild(bubble, placeholder);
    } else {
      const maxChars = Math.max(8, Math.floor((chatWidth - 84) / 12));
      messages.forEach((message, index) => {
        const y = logTop + index * lineHeight;
        const name = lobbyText(`${truncateText(message.playerName, 7)}：`, {
          fontSize: 12,
          fontWeight: "700",
          fill: colorForName(message.playerName || message.playerId),
        });
        name.position.set(18, y);

        const body = lobbyText(truncateText(message.message, maxChars), {
          fontSize: 12,
          fill: PALETTE.text,
        });
        body.position.set(18 + name.width, y);
        chatPanel.addChild(name, body);
      });
    }

    if (chatHeight > 90) {
      const divider = new Graphics();
      divider
        .rect(14, chatHeight - 58, chatWidth - 28, 1)
        .fill({ color: PALETTE.line, alpha: 0.6 });
      chatPanel.addChild(divider);
    }

    root.addChild(chatPanel);
  }

  private buildRoster(
    width: number,
    height: number,
    humans: number,
    compact: boolean,
  ): Container {
    const panel = new Container();
    const background = new Graphics();
    drawPanel(background, width, height);
    panel.addChild(background);

    const title = lobbyText("玩家", {
      fontSize: 15,
      fontWeight: "700",
      fill: PALETTE.text,
    });
    title.position.set(18, 15);

    const count = lobbyText(
      `${this.waitingPlayers.length} / ${this.net.maxPlayers}`,
      {
        fontSize: 12,
        fontWeight: "700",
        fill: PALETTE.textDim,
      },
    );
    count.anchor.set(1, 0);
    count.position.set(width - 18, 17);
    panel.addChild(title, count);

    const rowHeight = compact ? 42 : 46;
    const rowGap = 6;
    const rowsTop = 48;
    const controlsHeight = this.net.isHost ? 64 : 42;
    const availableRows = Math.max(
      1,
      Math.floor(
        (height - rowsTop - controlsHeight - 14 + rowGap) /
          (rowHeight + rowGap),
      ),
    );
    const visiblePlayers = this.waitingPlayers.slice(0, availableRows);

    visiblePlayers.forEach((player, index) => {
      panel.addChild(
        this.buildPlayerRow(player, width - 36, rowHeight, index, rowsTop),
      );
    });

    if (this.waitingPlayers.length > availableRows) {
      const more = lobbyText(
        `另有 ${this.waitingPlayers.length - availableRows} 名玩家未显示`,
        {
          fontSize: 11,
          fill: PALETTE.textMuted,
        },
      );
      more.position.set(18, rowsTop + availableRows * (rowHeight + rowGap));
      panel.addChild(more);
    }

    // Empty slots are a single informative surface, not five repeated rows.
    const rowsBottom = rowsTop + visiblePlayers.length * (rowHeight + rowGap);
    const controlsTop = height - 18 - (this.net.isHost ? 46 : 24);
    const emptyTop = rowsBottom + 8;
    const emptyHeight = controlsTop - 12 - emptyTop;
    const remaining = Math.max(
      0,
      this.net.maxPlayers - this.waitingPlayers.length,
    );
    if (emptyHeight > 34) {
      if (remaining > 0) {
        if (emptyHeight >= 150) {
          const cardWidth = width - 60;
          const cardHeight = Math.min(250, emptyHeight - 24);
          const cardX = 30;
          const cardY = emptyTop + (emptyHeight - cardHeight) / 2;
          const rulesBg = new Graphics();
          drawPanel(rulesBg, cardWidth, cardHeight, {
            fill: PALETTE.panelDeep,
            alpha: 0.55,
            radius: 12,
            borderAlpha: 0.45,
          });
          rulesBg.position.set(cardX, cardY);

          const rulesTitle = lobbyText("对局规则", {
            fontSize: 11,
            fontWeight: "700",
            fill: PALETTE.accent,
            letterSpacing: 1,
          });
          rulesTitle.position.set(cardX + 18, cardY + 16);
          panel.addChild(rulesBg, rulesTitle);

          const rules: Array<[string, string]> = [
            ["武器", "5 种"],
            ["复活", "3 秒"],
            ["出生保护", "1.5 秒"],
            ["血包", "10 秒刷新"],
          ];
          rules.forEach(([label, value], index) => {
            const rowY = cardY + 46 + index * 24;
            const name = lobbyText(label, {
              fontSize: 11,
              fill: PALETTE.textMuted,
            });
            name.position.set(cardX + 18, rowY);
            const amount = lobbyText(value, {
              fontSize: 11,
              fontWeight: "600",
              fill: PALETTE.textDim,
            });
            amount.anchor.set(1, 0);
            amount.position.set(cardX + cardWidth - 18, rowY);
            panel.addChild(name, amount);
          });

          const emptyLabel = lobbyText(`${remaining} 个空位 · AI 自动补足`, {
            fontSize: 11,
            fill: PALETTE.textDim,
          });
          emptyLabel.anchor.set(0.5, 0);
          emptyLabel.position.set(
            cardX + cardWidth / 2,
            cardY + cardHeight - 24,
          );
          panel.addChild(emptyLabel);
        } else {
          const plus = new Graphics();
          plus.circle(0, 0, 11).stroke({
            width: 1.5,
            color: PALETTE.textMuted,
            alpha: 0.7,
          });
          plus.moveTo(-5, 0).lineTo(5, 0);
          plus.moveTo(0, -5).lineTo(0, 5);
          plus.stroke({ width: 1.5, color: PALETTE.textMuted, alpha: 0.7 });
          plus.position.set(width / 2, emptyTop + emptyHeight / 2 - 12);

          const emptyLabel = lobbyText(`${remaining} 个空位 · 由 AI 自动补足`, {
            fontSize: 12,
            fill: PALETTE.textMuted,
          });
          emptyLabel.anchor.set(0.5);
          emptyLabel.position.set(width / 2, emptyTop + emptyHeight / 2 + 14);
          panel.addChild(plus, emptyLabel);
        }
      } else if (this.net.isHost) {
        const ready = lobbyText(
          this.net.status === "finished" ? "本局已结束" : "全员就绪 · 可以开始",
          {
            fontSize: 13,
            fill: PALETTE.textMuted,
          },
        );
        ready.anchor.set(0.5);
        ready.position.set(width / 2, emptyTop + emptyHeight / 2);
        panel.addChild(ready);
      }
    }

    if (this.net.isHost) {
      const startButton = new LobbyButton({
        text: this.net.status === "finished" ? "开始新一局" : "开始游戏",
        width: width - 36,
        height: 46,
        variant: "primary",
        fontSize: 16,
        disabled: humans === 0,
        onClick: () => this.startGame(),
      });
      startButton.position.set(18, height - 18 - 46);
      panel.addChild(startButton);
    } else {
      const waitHint = lobbyText(
        this.net.status === "finished"
          ? "等待房主开始下一局"
          : "等待房主开始游戏",
        {
          fontSize: 12,
          fill: PALETTE.textDim,
        },
      );
      waitHint.anchor.set(0.5);
      waitHint.position.set(width / 2, height - 28);
      panel.addChild(waitHint);
    }

    return panel;
  }

  private buildPlayerRow(
    player: RoomPlayerInfo,
    rowWidth: number,
    rowHeight: number,
    index: number,
    rowsTop: number,
  ): Container {
    const row = new Container();
    const isSelf = player.id === this.net.playerId;
    const background = new Graphics();
    drawPanel(background, rowWidth, rowHeight, {
      fill: isSelf
        ? mixColor(PALETTE.panelDeep, PALETTE.accent, 0.08)
        : PALETTE.panelDeep,
      border: isSelf ? PALETTE.lineBright : PALETTE.lineSoft,
      radius: 10,
      alpha: player.connected ? 0.94 : 0.6,
      borderAlpha: isSelf ? 0.6 : 0.55,
    });

    const avatar = new Graphics();
    avatar.circle(0, 0, 12).fill({
      color: player.color,
      alpha: player.connected ? 1 : 0.5,
    });
    avatar.circle(0, 0, 12).stroke({
      width: 1.5,
      color: PALETTE.bg0,
      alpha: 0.85,
    });
    avatar.circle(4, -3, 2.6).fill({ color: PALETTE.white, alpha: 0.85 });
    avatar.circle(9, -3, 2.6).fill({ color: PALETTE.white, alpha: 0.85 });
    avatar.position.set(22, rowHeight / 2);

    const nameColor = player.connected ? PALETTE.text : PALETTE.textMuted;
    const nameLimit = Math.min(
      12,
      Math.max(4, Math.floor((rowWidth - 150) / 14)),
    );
    const name = lobbyText(truncateText(player.name, nameLimit), {
      fontSize: 13,
      fontWeight: player.isHost ? "700" : "600",
      fill: isSelf ? PALETTE.accent : nameColor,
    });
    name.position.set(42, rowHeight / 2);
    name.anchor.set(0, 0.5);

    row.addChild(background, avatar, name);

    let rightX = rowWidth - 12;
    const centerY = rowHeight / 2;

    if (player.isHost) {
      rightX = this.addPlayerBadge(row, rightX, centerY, "房主", PALETTE.gold);
    }
    if (!player.connected) {
      rightX = this.addPlayerBadge(
        row,
        rightX,
        centerY,
        "掉线",
        PALETTE.danger,
      );
    }
    if (player.isAI) {
      rightX = this.addPlayerBadge(
        row,
        rightX,
        centerY,
        "AI",
        PALETTE.accentDim,
      );
    }
    if (isSelf) {
      this.addPlayerBadge(row, rightX, centerY, "你", PALETTE.accent);
    }

    row.position.set(18, rowsTop + index * (rowHeight + 6));
    row.alpha = player.connected ? 1 : 0.7;
    return row;
  }

  private addPlayerBadge(
    row: Container,
    rightX: number,
    centerY: number,
    text: string,
    color: number,
  ): number {
    const label = lobbyText(text, {
      fontSize: 9,
      fontWeight: "700",
      fill: color,
    });
    label.anchor.set(0, 0.5);
    const badgeWidth = Math.ceil(label.width) + 12;
    const background = new Graphics();
    drawPill(background, badgeWidth, 18, color, 0.14);
    label.position.set(6, 9);

    const badge = new Container();
    badge.addChild(background, label);
    badge.position.set(rightX - badgeWidth, centerY - 9);
    row.addChild(badge);

    return rightX - badgeWidth - 5;
  }

  private startQuickMatch(): void {
    if (this.quickStart || this.actionPending) return;

    this.quickStart = {
      deadline: performance.now() + QUICK_START_TIMEOUT_MS,
    };
    this.net.listRooms();
    this.toast("正在寻找可加入的房间…");
  }

  private resolveQuickStart(rooms: RoomListEntry[]): void {
    const target = rooms.find(
      (room) =>
        room.status === "waiting" &&
        room.playerCount < room.maxPlayers &&
        !room.hasPassword,
    );

    this.quickStart = null;
    if (!target) {
      this.createFallbackRoom();
      return;
    }

    this.actionPending = "join";
    this.pendingQuickJoin = true;
    this.net.joinRoom(this.buildJoinPayload(target));
    this.toast(`正在加入「${truncateText(target.name, 12)}」…`);
  }

  private createFallbackRoom(): void {
    if (this.actionPending) return;

    this.actionPending = "create";
    this.pendingQuickJoin = false;
    this.net.createRoom(
      this.buildCreatePayload(`${this.playerName}的竞技场`, 6),
    );
    this.toast("没有可加入的房间，正在创建新房间…");
  }

  private async openCreateRoom(): Promise<void> {
    if (this.actionPending || this.dialogOpen) return;

    this.quickStart = null;
    this.dialogOpen = true;
    let result: CreateRoomDialogResult | null = null;
    try {
      result = await createRoomDialog(`${this.playerName}的竞技场`, 6);
    } finally {
      this.dialogOpen = false;
    }

    if (!result || this.actionPending) return;

    this.actionPending = "create";
    this.net.createRoom(
      this.buildCreatePayload(
        result.roomName,
        result.maxPlayers,
        result.password,
        result.aiDifficulty,
      ),
    );
    this.toast("正在创建房间…");
  }

  private async joinRoom(room: RoomListEntry): Promise<void> {
    if (this.actionPending || this.dialogOpen || !this.isJoinable(room)) {
      return;
    }

    this.quickStart = null;
    let password: string | undefined;

    if (room.hasPassword) {
      this.dialogOpen = true;
      let value: string | null = null;
      try {
        value = await promptText({
          title: "密码房",
          label: `加入「${truncateText(room.name, 14)}」`,
          password: true,
          maxLength: 32,
          confirmText: "加入",
        });
      } finally {
        this.dialogOpen = false;
      }

      if (value === null) return;
      password = value;
    }

    if (this.actionPending) return;

    this.actionPending = "join";
    this.net.joinRoom(this.buildJoinPayload(room, password));
    this.toast(`正在加入「${truncateText(room.name, 12)}」…`);
  }

  private startGame(): void {
    if (this.actionPending === "start") return;

    if (!this.net.connected) {
      this.toast("尚未连接服务器，请稍后再试", "error");
      return;
    }
    if (!this.net.isHost) {
      this.toast("只有房主可以开始游戏", "error");
      return;
    }

    const humans = this.waitingPlayers.filter((player) => !player.isAI).length;
    if (humans === 0) {
      this.toast("至少需要一名玩家才能开始", "error");
      return;
    }

    this.actionPending = "start";
    this.net.startGame();
    this.toast("正在开始游戏…");
  }

  private async requestLeaveRoom(): Promise<void> {
    if (this.dialogOpen) return;

    this.dialogOpen = true;
    let confirmed = false;
    try {
      confirmed = await confirmDialog(
        "离开房间",
        "离开后当前房间会话会被清除，确定要离开吗？",
        "离开",
        "留下",
      );
    } finally {
      this.dialogOpen = false;
    }

    if (!confirmed) return;

    this.cancelGameNavigation();
    this.net.leaveRoom();
    this.enteredRoomId = null;
    this.chatMessages = [];
    this.waitingPlayers = [];
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.clearCountdown();
    this.view = "menu";
    this.renderView();
    this.toast("已离开房间");
  }

  private async editPlayerName(): Promise<void> {
    if (this.dialogOpen) return;

    this.dialogOpen = true;
    let value: string | null = null;
    try {
      value = await promptText({
        title: "修改玩家名",
        label: "玩家名称",
        defaultValue: this.playerName,
        maxLength: PLAYER_NAME_MAX,
        confirmText: "保存",
      });
    } finally {
      this.dialogOpen = false;
    }

    if (value === null) return;

    const nextName = value.trim().slice(0, PLAYER_NAME_MAX);
    if (nextName.length === 0) {
      this.toast("玩家名不能为空", "error");
      return;
    }

    this.playerName = nextName;
    this.playerColor = colorForName(nextName);
    this.persistPlayerName(nextName);
    this.renderView();
    this.toast("玩家名已更新");
  }

  private requestRooms(force = false, notify = false): void {
    const now = performance.now();
    if (!force && now - this.lastRoomListRequest < ROOM_LIST_REFRESH_MS - 100) {
      return;
    }
    if (!force && !this.net.connected) {
      return;
    }

    this.lastRoomListRequest = now;
    this.net.listRooms();
    if (notify) {
      this.toast("正在刷新房间列表…");
    }
  }

  private isJoinable(room: RoomListEntry): boolean {
    return room.status === "waiting" && room.playerCount < room.maxPlayers;
  }

  private buildCreatePayload(
    roomName: string,
    maxPlayers: number,
    password?: string,
    aiDifficulty: AiDifficulty = "normal",
  ): CreateRoomPayload {
    const payload: CreateRoomPayload = {
      roomName: roomName.trim().slice(0, 24) || "新房间",
      maxPlayers: Math.min(10, Math.max(2, Math.round(maxPlayers))),
      aiDifficulty,
      playerName: this.playerName,
      color: this.playerColor,
    };
    if (password && password.length > 0) {
      payload.password = password;
    }
    return payload;
  }

  private buildJoinPayload(
    room: RoomListEntry,
    password?: string,
  ): JoinRoomPayload {
    const payload: JoinRoomPayload = {
      roomId: room.id,
      playerName: this.playerName,
      color: this.playerColor,
    };
    if (password && password.length > 0) {
      payload.password = password;
    }
    return payload;
  }

  private cancelGameNavigation(): void {
    if (this.gameNavTimer !== null) {
      window.clearTimeout(this.gameNavTimer);
      this.gameNavTimer = null;
    }
  }

  private scheduleNavigateToGame(delay: number): void {
    if (this.gameNavTimer !== null || this.navigating) return;

    this.gameNavTimer = window.setTimeout(() => {
      this.gameNavTimer = null;
      void this.navigateToGame();
    }, delay);
  }

  private async navigateToGame(): Promise<void> {
    if (!this.active || this.navigating) return;

    this.navigating = true;
    try {
      const { NetworkFightingScreen } =
        await import("../fighting/ui/NetworkFightingScreen");
      if (
        !this.active ||
        !this.net.roomId ||
        (this.net.status !== "playing" && this.net.status !== "countdown")
      ) {
        this.navigating = false;
        return;
      }
      await engine().navigation.showScreen(NetworkFightingScreen);
    } catch (error) {
      this.navigating = false;
      console.error("[LobbyScreen] 无法进入对战界面", error);
      this.toast("无法加载对战界面，请重试", "error");
    }
  }

  private syncChatBar(): void {
    if (this.active && this.view === "waiting" && !this.countdown) {
      if (!this.chatInput || !this.chatInput.isConnected) {
        this.mountChatBar();
      } else {
        this.layoutChatBar();
      }
      return;
    }
    this.removeChatBar();
  }

  private layoutChatBar(): void {
    const bar = this.chatInput;
    if (!bar) return;

    const canvas = document.querySelector("canvas");
    const rect = canvas?.getBoundingClientRect();
    const canDock =
      this.view === "waiting" &&
      this.chatPanelWidth > 0 &&
      this.chatPanelHeight > 0 &&
      rect !== undefined &&
      rect.width > 0 &&
      rect.height > 0 &&
      window.innerWidth >= 820;

    if (!canDock) {
      bar.style.left = "";
      bar.style.top = "";
      bar.style.bottom = "";
      bar.style.width = "";
      bar.style.transform = "";
      return;
    }

    const scaleX = rect.width / this.screenWidth;
    const scaleY = rect.height / this.screenHeight;
    const left = rect.left + (this.chatPanelLeft + 10) * scaleX;
    const top =
      rect.top + (this.chatPanelTop + this.chatPanelHeight - 10) * scaleY - 50;
    const width = Math.max(240, (this.chatPanelWidth - 20) * scaleX);

    bar.style.left = `${left}px`;
    bar.style.top = `${top}px`;
    bar.style.bottom = "auto";
    bar.style.width = `${width}px`;
    bar.style.transform = "none";
  }

  private mountChatBar(): void {
    const bar = document.createElement("div");
    bar.className = "bf-chat-bar";

    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = MAX_MESSAGE_LENGTH;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = this.net.connected ? "说点什么…" : "等待网络连接…";
    input.setAttribute("aria-label", "聊天消息");

    const send = (): void => {
      const value = input.value.trim();
      if (value.length === 0) return;
      if (!this.net.connected) {
        this.toast("尚未连接服务器", "error");
        return;
      }
      this.net.sendChat(value);
      input.value = "";
      input.focus();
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
    button.textContent = "发送";
    button.addEventListener("click", send);

    bar.append(input, button);
    document.body.appendChild(bar);
    this.chatInput = bar;
    this.layoutChatBar();

    const connected = this.net.connected;
    input.disabled = !connected;
    if (!connected) {
      input.placeholder = "等待网络连接…";
    }
  }

  private removeChatBar(): void {
    if (!this.chatInput) return;
    this.chatInput.remove();
    this.chatInput = null;
  }

  private toast(message: string, tone: ToastTone = "info"): void {
    if (!this.active) return;

    const accent = tone === "error" ? PALETTE.danger : PALETTE.accent;
    const border =
      tone === "error"
        ? mixColor(PALETTE.line, PALETTE.danger, 0.7)
        : PALETTE.lineBright;

    while (this.toasts.length >= MAX_TOASTS) {
      const oldest = this.toasts.shift();
      if (oldest) {
        oldest.node.destroy({ children: true });
      }
    }

    const node = new Container();
    const background = new Graphics();
    background
      .roundRect(0, 0, TOAST_WIDTH, TOAST_HEIGHT, 10)
      .fill({
        color: mixColor(PALETTE.panelDeep, accent, 0.12),
        alpha: 0.96,
      })
      .stroke({ width: 1, color: border, alpha: 0.55 });
    background
      .roundRect(0, 8, 3, TOAST_HEIGHT - 16, 1.5)
      .fill({ color: accent, alpha: 0.95 });

    const label = lobbyText(truncateText(message, 28), {
      fontSize: 14,
      fill: PALETTE.text,
    });
    label.anchor.set(0, 0.5);
    label.position.set(16, TOAST_HEIGHT / 2);

    node.addChild(background, label);
    this.toastLayer.addChild(node);
    this.toasts.push({
      node,
      expiresAt: performance.now() + TOAST_DURATION_MS,
    });
    this.layoutToasts();
  }

  private updateToasts(now: number): void {
    let changed = false;
    for (let index = this.toasts.length - 1; index >= 0; index -= 1) {
      const entry = this.toasts[index];
      if (now >= entry.expiresAt) {
        entry.node.destroy({ children: true });
        this.toasts.splice(index, 1);
        changed = true;
      }
    }
    if (changed) {
      this.layoutToasts();
    }
  }

  private layoutToasts(): void {
    if (this.screenWidth <= 0) return;

    const x = (this.screenWidth - TOAST_WIDTH) / 2;
    const top =
      this.view === "waiting"
        ? this.screenWidth < 820
          ? this.screenHeight - 132
          : this.screenHeight < 560
            ? 92
            : 24
        : this.banner.visible
          ? 70
          : 24;

    let cursor = top;
    for (const entry of this.toasts) {
      entry.node.position.set(x, cursor);
      cursor += TOAST_HEIGHT + 8;
    }
  }

  private showCountdown(countdown: number): void {
    this.clearCountdown();

    const node = new Container();
    const dim = new Graphics();
    const ring = new Graphics();
    const value = Math.max(1, Math.min(5, Math.ceil(countdown)));
    const label = lobbyText(String(value), {
      fontSize: 132,
      fontWeight: "800",
      fill: PALETTE.accent,
    });
    label.anchor.set(0.5);

    node.addChild(dim, ring, label);
    this.countdownLayer.addChild(node);

    this.countdown = {
      node,
      dim,
      ring,
      label,
      value,
      nextTickAt: performance.now() + 1000,
    };
    this.removeChatBar();
    this.layoutCountdown();
  }

  private updateCountdown(now: number): void {
    const state = this.countdown;
    if (!state) return;

    if (now >= state.nextTickAt) {
      state.value = Math.max(0, state.value - 1);
      state.nextTickAt += 1000;
      state.label.text = state.value > 0 ? String(state.value) : "开始";
    }

    const pulse = 1 + Math.sin(now / 110) * 0.025;
    state.label.scale.set(pulse);
  }

  private layoutCountdown(): void {
    const state = this.countdown;
    if (!state) return;

    const width = this.screenWidth;
    const height = this.screenHeight;
    const centerX = width / 2;
    const centerY = height / 2;

    state.dim
      .clear()
      .rect(0, 0, width, height)
      .fill({ color: PALETTE.bg0, alpha: 0.72 });
    state.ring.clear();
    state.ring
      .circle(centerX, centerY, 122)
      .stroke({ width: 2, color: PALETTE.accent, alpha: 0.34 });
    state.ring
      .circle(centerX, centerY, 158)
      .stroke({ width: 1, color: PALETTE.accent, alpha: 0.12 });
    state.label.position.set(centerX, centerY);
  }

  private clearCountdown(): void {
    clearContainer(this.countdownLayer);
    this.countdown = null;
    this.syncChatBar();
  }

  private layoutStatus(): void {
    this.status.visible = this.view !== "waiting";
    this.status.position.set(28, this.screenHeight - 40);
  }

  private loadPlayerName(): string {
    try {
      const stored = localStorage.getItem(STORAGE_NAME_KEY);
      if (stored && stored.trim().length > 0) {
        return stored.trim().slice(0, PLAYER_NAME_MAX);
      }
    } catch (error) {
      console.warn("[LobbyScreen] 无法读取本地玩家名", error);
    }

    const name = `玩家${Math.floor(1000 + Math.random() * 9000)}`;
    this.persistPlayerName(name);
    return name;
  }

  private persistPlayerName(name: string): void {
    try {
      localStorage.setItem(STORAGE_NAME_KEY, name);
    } catch (error) {
      console.warn("[LobbyScreen] 无法保存本地玩家名", error);
    }
  }

  private hasStoredSession(): boolean {
    try {
      return sessionStorage.getItem(STORAGE_SESSION_KEY) !== null;
    } catch (error) {
      console.warn("[LobbyScreen] 无法读取会话状态", error);
      return false;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isGameStatus(value: unknown): value is GameStatus {
  return (
    value === "waiting" ||
    value === "countdown" ||
    value === "playing" ||
    value === "finished"
  );
}

function readStringField(data: unknown, key: string): string | null {
  if (!isRecord(data)) return null;
  const value = data[key];
  return typeof value === "string" ? value : null;
}

function toRoomPlayer(value: unknown): RoomPlayerInfo | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }

  return {
    id: value.id,
    name: value.name,
    color: typeof value.color === "number" ? value.color : 0xffffff,
    isAI: value.isAI === true,
    isHost: value.isHost === true,
    connected: value.connected !== false,
    kills: typeof value.kills === "number" ? value.kills : 0,
    deaths: typeof value.deaths === "number" ? value.deaths : 0,
  };
}

function readPlayerPayload(data: unknown): RoomPlayerInfo | null {
  if (!isRecord(data)) return null;
  return toRoomPlayer(data.player) ?? toRoomPlayer(data.playerInfo);
}

function readRoomList(data: unknown): RoomListEntry[] | null {
  if (!isRecord(data) || !Array.isArray(data.rooms)) return null;

  const rooms: RoomListEntry[] = [];
  for (const value of data.rooms) {
    if (!isRecord(value)) continue;
    if (typeof value.id !== "string" || typeof value.name !== "string") {
      continue;
    }
    if (!isGameStatus(value.status)) continue;

    rooms.push({
      id: value.id,
      name: value.name,
      hasPassword: value.hasPassword === true,
      playerCount:
        typeof value.playerCount === "number" ? value.playerCount : 0,
      maxPlayers: typeof value.maxPlayers === "number" ? value.maxPlayers : 6,
      status: value.status,
    });
  }

  return rooms;
}

function readRoomState(data: unknown): RoomStatePayload | null {
  if (!isRecord(data)) return null;
  if (
    typeof data.roomId !== "string" ||
    typeof data.roomName !== "string" ||
    !isGameStatus(data.status) ||
    !Array.isArray(data.players)
  ) {
    return null;
  }

  const players = data.players
    .map(toRoomPlayer)
    .filter((player): player is RoomPlayerInfo => player !== null);

  return {
    roomId: data.roomId,
    roomName: data.roomName,
    maxPlayers: typeof data.maxPlayers === "number" ? data.maxPlayers : 6,
    aiDifficulty: readAiDifficulty(data.aiDifficulty),
    hostId: typeof data.hostId === "string" ? data.hostId : null,
    status: data.status,
    players,
  };
}

function readAiDifficulty(value: unknown): AiDifficulty {
  return value === "easy" || value === "hard" ? value : "normal";
}

function formatAiDifficulty(value: AiDifficulty): string {
  switch (value) {
    case "easy":
      return "简单";
    case "hard":
      return "困难";
    default:
      return "普通";
  }
}

function isRoomErrorCode(value: unknown): value is RoomErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ROOM_ERROR_TEXT, value)
  );
}

function readRoomError(data: unknown): RoomErrorPayload | null {
  if (!isRecord(data) || !isRoomErrorCode(data.error)) return null;
  return { error: data.error };
}

function readChatMessage(data: unknown): ChatMessagePayload | null {
  if (!isRecord(data)) return null;
  if (typeof data.playerName !== "string" || typeof data.message !== "string") {
    return null;
  }

  return {
    roomId: typeof data.roomId === "string" ? data.roomId : "",
    playerId: typeof data.playerId === "string" ? data.playerId : "",
    playerName: data.playerName,
    message: data.message,
    timestamp: typeof data.timestamp === "number" ? data.timestamp : Date.now(),
  };
}

function readCountdown(data: unknown): number {
  if (!isRecord(data)) return 3;
  return typeof data.countdown === "number" ? data.countdown : 3;
}
