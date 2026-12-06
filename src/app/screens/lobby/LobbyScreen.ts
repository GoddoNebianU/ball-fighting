import type { Ticker } from "pixi.js";
import { Container, Graphics, Text } from "pixi.js";

import type {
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
const MAX_TOASTS = 4;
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
  server_full: "服务器人数已满，请稍后再试",
};

const CLOSED_REASON_TEXT: Record<string, string> = {
  host_left: "房主已离开，房间已关闭",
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
  public static assetBundles = ["main"];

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
  private chatPanelWidth = 0;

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

    if (
      this.view === "roomList" &&
      this.net.connected &&
      now - this.lastRoomListRequest >= ROOM_LIST_REFRESH_MS
    ) {
      this.requestRooms();
    }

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

    const bands = 18;
    for (let index = 0; index < bands; index += 1) {
      graphics
        .rect(0, (height * index) / bands, width, height / bands + 1)
        .fill({
          color: mixColor(PALETTE.bg0, PALETTE.bg1, index / (bands - 1)),
        });
    }

    graphics
      .circle(width * 0.18, height * 0.1, Math.min(width, height) * 0.32)
      .fill({ color: PALETTE.accent, alpha: 0.05 });
    graphics
      .circle(width * 0.86, height * 0.82, Math.min(width, height) * 0.36)
      .fill({ color: PALETTE.gold, alpha: 0.035 });

    for (let x = 0; x <= width; x += 72) {
      graphics.moveTo(x, 0).lineTo(x, height);
    }
    graphics.stroke({ width: 1, color: PALETTE.line, alpha: 0.08 });

    for (let y = 0; y <= height; y += 72) {
      graphics.moveTo(0, y).lineTo(width, y);
    }
    graphics.stroke({ width: 1, color: PALETTE.line, alpha: 0.055 });
  }

  private renderView(): void {
    if (!this.active) return;

    if (this.screenWidth <= 0 || this.screenHeight <= 0) {
      this.screenWidth = Math.max(1, engine().screen.width);
      this.screenHeight = Math.max(1, engine().screen.height);
    }

    clearContainer(this.viewLayer);
    this.chatPanelLeft = 0;
    this.chatPanelWidth = 0;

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

    const narrow = width < 560;
    const compact = height < 680;
    const short = height < 520;
    const buttonWidth = Math.min(
      440,
      Math.max(220, width - (narrow ? 32 : 48)),
    );
    const titleY = short
      ? 44
      : compact
        ? Math.max(96, height * 0.16)
        : Math.max(132, height * 0.185);
    const buttonHeight = short ? 40 : compact ? 54 : 60;
    const buttonGap = short ? 8 : compact ? 10 : 14;
    const backHeight = short ? 36 : compact ? 46 : 52;

    const kicker = lobbyText("MULTIPLAYER ARENA", {
      fontSize: 12,
      fontWeight: "700",
      fill: PALETTE.accent,
      letterSpacing: 4,
    });
    kicker.anchor.set(0.5);
    kicker.position.set(centerX, titleY - (short ? 32 : compact ? 42 : 60));

    const title = lobbyText("球球乱斗", {
      fontSize: short ? 32 : narrow ? 42 : compact ? 50 : 64,
      fontWeight: "800",
      fill: PALETTE.text,
      letterSpacing: 2,
    });
    title.anchor.set(0.5);
    title.position.set(centerX, titleY);

    const subtitle = lobbyText("多人竞技大厅 · 创建房间，召集好友开战", {
      fontSize: short ? 12 : narrow ? 14 : 16,
      fill: PALETTE.textDim,
      align: "center",
      wordWrap: true,
      wordWrapWidth: buttonWidth,
    });
    subtitle.anchor.set(0.5);
    subtitle.position.set(centerX, titleY + (short ? 26 : compact ? 38 : 54));

    const nameRow = this.buildNameRow(
      centerX,
      titleY + (short ? 42 : compact ? 88 : 116),
      buttonWidth,
    );

    const buttonX = centerX - buttonWidth / 2;
    const quickY = titleY + (short ? 122 : compact ? 174 : 208);
    const listY = quickY + buttonHeight + buttonGap;
    const createY = listY + buttonHeight + buttonGap;
    const backY = createY + buttonHeight + buttonGap;

    const quickButton = new LobbyButton({
      text: "快速开始",
      width: buttonWidth,
      height: buttonHeight,
      variant: "primary",
      fontSize: 19,
      onClick: () => this.startQuickMatch(),
    });
    quickButton.position.set(buttonX, quickY);

    const listButton = new LobbyButton({
      text: "房间列表",
      width: buttonWidth,
      height: buttonHeight,
      variant: "secondary",
      onClick: () => this.openRoomList(),
    });
    listButton.position.set(buttonX, listY);

    const createButton = new LobbyButton({
      text: "创建房间",
      width: buttonWidth,
      height: buttonHeight,
      variant: "secondary",
      onClick: () => void this.openCreateRoom(),
    });
    createButton.position.set(buttonX, createY);

    const backButton = new LobbyButton({
      text: "返回主菜单",
      width: buttonWidth,
      height: backHeight,
      variant: "ghost",
      fontSize: 15,
      onClick: () => this.goBackToMainMenu(),
    });
    backButton.position.set(buttonX, backY);

    const hint = lobbyText(
      "快速开始会加入第一个空闲房间，没有可加入房间时自动创建",
      {
        fontSize: short ? 11 : 12,
        fill: PALETTE.textMuted,
        align: "center",
        wordWrap: true,
        wordWrapWidth: buttonWidth,
      },
    );
    hint.anchor.set(0.5);
    const hintY = backY + backHeight + (short ? 6 : compact ? 12 : 16);
    hint.position.set(centerX, hintY);

    root.addChild(
      kicker,
      title,
      subtitle,
      nameRow,
      quickButton,
      listButton,
      createButton,
      backButton,
      hint,
    );
  }

  private buildNameRow(centerX: number, y: number, width: number): Container {
    const row = new Container();
    const background = new Graphics();
    drawPanel(background, width, 74);
    row.addChild(background);

    const dot = new Graphics();
    dot.circle(0, 0, 6).fill({ color: this.playerColor });
    dot.position.set(28, 37);

    const label = lobbyText("玩家名", {
      fontSize: 11,
      fontWeight: "600",
      fill: PALETTE.textMuted,
      letterSpacing: 1,
    });
    label.position.set(46, 17);

    const name = lobbyText(this.playerName, {
      fontSize: 20,
      fontWeight: "700",
      fill: this.playerColor,
    });
    name.position.set(46, 36);

    const edit = lobbyText("点击修改", {
      fontSize: 12,
      fill: PALETTE.textDim,
    });
    edit.anchor.set(1, 0.5);
    edit.position.set(width - 20, 37);

    row.addChild(dot, label, name, edit);
    row.position.set(centerX - width / 2, y);
    row.eventMode = "static";
    row.cursor = "pointer";

    row.on("pointerover", () => {
      drawPanel(background, width, 74, {
        fill: PALETTE.panelRaised,
        border: PALETTE.lineBright,
      });
    });
    row.on("pointerout", () => {
      drawPanel(background, width, 74);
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
    const root = new Container();
    this.viewLayer.addChild(root);

    const backButton = new LobbyButton({
      text: "返回",
      width: 104,
      height: 42,
      variant: "ghost",
      fontSize: 14,
      onClick: () => {
        this.quickStart = null;
        this.view = "menu";
        this.renderView();
      },
    });
    backButton.position.set(40, 34);

    const refreshButton = new LobbyButton({
      text: "刷新",
      width: 104,
      height: 42,
      variant: "secondary",
      fontSize: 14,
      onClick: () => this.requestRooms(true, true),
    });
    refreshButton.position.set(width - 144, 34);

    const kicker = lobbyText("ROOM BROWSER", {
      fontSize: 11,
      fontWeight: "700",
      fill: PALETTE.accent,
      letterSpacing: 4,
    });
    kicker.anchor.set(0.5);
    kicker.position.set(centerX, 38);

    const title = lobbyText("房间列表", {
      fontSize: 32,
      fontWeight: "800",
      fill: PALETTE.text,
    });
    title.anchor.set(0.5);
    title.position.set(centerX, 70);

    const subtitle = lobbyText("每 2 秒自动刷新 · 点击房间加入", {
      fontSize: 13,
      fill: PALETTE.textDim,
    });
    subtitle.anchor.set(0.5);
    subtitle.position.set(centerX, 102);

    root.addChild(kicker, title, subtitle, backButton, refreshButton);

    const listWidth = Math.min(880, width - 80);
    const listLeft = centerX - listWidth / 2;
    const listTop = 142;
    const rowHeight = 72;
    const rowGap = 10;
    const listBottom = height - 90;
    const visibleRows = Math.max(
      1,
      Math.floor((listBottom - listTop + rowGap) / (rowHeight + rowGap)),
    );

    if (this.rooms.length === 0) {
      const empty = new Container();
      const emptyBg = new Graphics();
      drawPanel(emptyBg, listWidth, 152, { fill: PALETTE.panelDeep });
      empty.addChild(emptyBg);

      const emptyTitle = lobbyText(
        this.roomsLoaded ? "暂无可用房间" : "正在获取房间列表…",
        {
          fontSize: 22,
          fontWeight: "700",
          fill: PALETTE.text,
        },
      );
      emptyTitle.anchor.set(0.5);
      emptyTitle.position.set(listWidth / 2, 42);

      const emptyHint = lobbyText(
        this.roomsLoaded
          ? "创建一个房间，或直接快速开始"
          : "连接服务器后会自动显示房间",
        {
          fontSize: 13,
          fill: PALETTE.textDim,
        },
      );
      emptyHint.anchor.set(0.5);
      emptyHint.position.set(listWidth / 2, 70);

      const emptyCreate = new LobbyButton({
        text: "创建房间",
        width: 180,
        height: 44,
        variant: "primary",
        fontSize: 15,
        onClick: () => void this.openCreateRoom(),
      });
      emptyCreate.position.set((listWidth - 180) / 2, 92);

      empty.addChild(emptyTitle, emptyHint, emptyCreate);
      empty.position.set(listLeft, listTop);
      root.addChild(empty);
      return;
    }

    this.rooms.slice(0, visibleRows).forEach((room, index) => {
      const joinable = this.isJoinable(room);
      const row = new Container();
      const background = new Graphics();
      drawPanel(background, listWidth, rowHeight, {
        fill: joinable ? PALETTE.panel : PALETTE.panelDeep,
        border: joinable
          ? PALETTE.line
          : mixColor(PALETTE.line, PALETTE.bg0, 0.4),
        alpha: joinable ? 0.95 : 0.8,
      });

      const statusColor = formatStatusColor(room.status);
      const dot = new Graphics();
      dot.circle(0, 0, 4).fill({ color: statusColor });
      dot.position.set(24, rowHeight / 2);

      const name = lobbyText(truncateText(room.name, 26), {
        fontSize: 19,
        fontWeight: "700",
        fill: joinable ? PALETTE.text : PALETTE.textDim,
      });
      name.position.set(38, 17);

      const detailParts = [
        `${room.playerCount}/${room.maxPlayers} 人`,
        formatRoomStatus(room.status),
      ];
      if (room.hasPassword) detailParts.push("密码房");
      const detail = lobbyText(detailParts.join(" · "), {
        fontSize: 13,
        fill: room.hasPassword ? PALETTE.gold : PALETTE.textDim,
      });
      detail.position.set(38, 43);

      const hintText = joinable
        ? "加入"
        : room.status === "waiting"
          ? "已满"
          : formatRoomStatus(room.status);
      const hint = lobbyText(hintText, {
        fontSize: 14,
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
          });
        });
        row.on("pointerout", () => {
          drawPanel(background, listWidth, rowHeight);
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
        `还有 ${this.rooms.length - visibleRows} 个房间未显示`,
        {
          fontSize: 12,
          fill: PALETTE.textMuted,
        },
      );
      more.anchor.set(0.5);
      more.position.set(
        centerX,
        listTop + visibleRows * (rowHeight + rowGap) + 4,
      );
      root.addChild(more);
    }
  }

  private renderWaitingRoom(): void {
    const width = this.screenWidth;
    const height = this.screenHeight;
    const root = new Container();
    this.viewLayer.addChild(root);

    const narrow = width < 720;
    const short = height < 560;
    const compactHeader = narrow || short;
    const margin = compactHeader ? 16 : 40;
    const roomName = truncateText(
      this.net.roomName || "未命名房间",
      compactHeader ? 16 : 26,
    );
    const kicker = lobbyText("WAITING ROOM", {
      fontSize: 11,
      fontWeight: "700",
      fill: PALETTE.accent,
      letterSpacing: 4,
    });
    kicker.position.set(margin, short ? 8 : narrow ? 18 : 26);

    const title = lobbyText(roomName, {
      fontSize: short ? 22 : narrow ? 26 : 32,
      fontWeight: "800",
      fill: PALETTE.text,
    });
    title.position.set(margin, short ? 24 : narrow ? 38 : 46);

    const statusColor = formatStatusColor(this.net.status);
    const pill = new Container();
    const pillBg = new Graphics();
    drawPill(pillBg, 92, 28, statusColor);
    const pillLabel = lobbyText(formatRoomStatus(this.net.status), {
      fontSize: 12,
      fontWeight: "700",
      fill: statusColor,
    });
    pillLabel.anchor.set(0.5);
    pillLabel.position.set(46, 14);
    pill.addChild(pillBg, pillLabel);
    const pillY = short ? 54 : narrow ? 78 : 94;
    pill.position.set(margin, pillY);

    const humans = this.waitingPlayers.filter((player) => !player.isAI).length;
    const meta = lobbyText(
      `${humans} 名玩家 · 最多 ${this.net.maxPlayers} 人`,
      {
        fontSize: 13,
        fill: PALETTE.textDim,
      },
    );
    meta.anchor.set(0, 0.5);
    meta.position.set(margin + 106, pillY + 14);

    root.addChild(kicker, title, pill, meta);

    const contentTop = short ? 88 : narrow ? 136 : 148;
    const contentBottom = height - Math.max(104, this.chatReserve() + 20);
    const contentHeight = Math.max(
      short ? 140 : narrow ? 240 : 320,
      contentBottom - contentTop,
    );

    let leftX = margin;
    let leftTop = contentTop;
    let leftWidth: number;
    let leftHeight: number;
    let rightX = 0;
    let rightTop = 0;
    let rightWidth = 0;
    let rightHeight = 0;
    const showChatPanel = !narrow || !short;

    if (!narrow) {
      leftWidth = Math.max(300, (width - 120) * 0.46);
      leftHeight = contentHeight;
      rightX = leftX + leftWidth + 20;
      rightWidth = Math.max(260, width - 40 - rightX);
      rightTop = contentTop;
      rightHeight = contentHeight;
    } else {
      leftWidth = width - margin * 2;
      leftHeight = contentHeight;
      leftX = margin;
      if (showChatPanel) {
        const gap = 12;
        const chatHeight = Math.max(150, Math.min(220, contentHeight * 0.34));
        leftHeight = Math.max(210, contentHeight - chatHeight - gap);
        rightX = margin;
        rightTop = contentTop + leftHeight + gap;
        rightWidth = leftWidth;
        rightHeight = Math.max(120, contentBottom - rightTop);
      }
    }

    this.chatPanelLeft = showChatPanel ? rightX : leftX;
    this.chatPanelWidth = showChatPanel ? rightWidth : leftWidth;

    const sideBySide = short && leftWidth >= 300;

    const leftPanel = new Container();
    leftPanel.position.set(leftX, leftTop);
    const leftBg = new Graphics();
    drawPanel(leftBg, leftWidth, leftHeight);
    leftPanel.addChild(leftBg);

    const playersTitle = lobbyText(
      `玩家 ${this.waitingPlayers.length}/${this.net.maxPlayers}`,
      {
        fontSize: 18,
        fontWeight: "700",
        fill: PALETTE.text,
      },
    );
    playersTitle.position.set(20, 20);

    const aiHint = lobbyText("AI 会补足空位", {
      fontSize: 12,
      fill: PALETTE.textMuted,
    });
    aiHint.anchor.set(1, 0.5);
    aiHint.position.set(leftWidth - 20, 29);
    leftPanel.addChild(playersTitle, aiHint);

    const rowHeight = 48;
    const rowGap = 6;
    const actionWidth = sideBySide
      ? Math.min(200, (leftWidth - 60) / 2)
      : leftWidth - 40;
    const controlsReserve = sideBySide ? 64 : 148;
    const rowsTop = 64;
    const availableRows = Math.max(
      1,
      Math.floor(
        (leftHeight - rowsTop - controlsReserve + rowGap) /
          (rowHeight + rowGap),
      ),
    );
    const visiblePlayers = this.waitingPlayers.slice(0, availableRows);

    visiblePlayers.forEach((player, index) => {
      leftPanel.addChild(
        this.buildPlayerRow(player, leftWidth - 40, rowHeight, index),
      );
    });

    if (this.waitingPlayers.length > availableRows) {
      const more = lobbyText(
        `其余 ${this.waitingPlayers.length - availableRows} 名玩家…`,
        {
          fontSize: 12,
          fill: PALETTE.textMuted,
        },
      );
      more.position.set(20, rowsTop + availableRows * (rowHeight + rowGap));
      leftPanel.addChild(more);
    }

    const leaveHeight = 44;
    const leaveButton = new LobbyButton({
      text: "离开房间",
      width: actionWidth,
      height: leaveHeight,
      variant: "danger",
      fontSize: 15,
      onClick: () => void this.requestLeaveRoom(),
    });
    leaveButton.position.set(
      sideBySide ? leftWidth - 20 - actionWidth : 20,
      leftHeight - 20 - leaveHeight,
    );
    leftPanel.addChild(leaveButton);

    if (this.net.isHost) {
      const startHeight = 50;
      const startButton = new LobbyButton({
        text: "开始游戏",
        width: actionWidth,
        height: startHeight,
        variant: "primary",
        fontSize: 17,
        disabled: humans === 0,
        onClick: () => this.startGame(),
      });
      startButton.position.set(
        sideBySide ? leftWidth - 20 - actionWidth * 2 - 10 : 20,
        sideBySide
          ? leftHeight - 20 - startHeight
          : leftHeight - 20 - leaveHeight - 12 - startHeight,
      );
      leftPanel.addChild(startButton);
    } else {
      const waitHint = lobbyText(
        this.net.status === "finished"
          ? "等待房主开始下一局"
          : "等待房主开始游戏",
        {
          fontSize: 13,
          fill: PALETTE.textDim,
        },
      );
      waitHint.anchor.set(0.5);
      waitHint.position.set(leftWidth / 2, leftHeight - 96);
      leftPanel.addChild(waitHint);
    }

    root.addChild(leftPanel);

    if (!showChatPanel) return;

    const chatPanel = new Container();
    chatPanel.position.set(rightX, rightTop);
    const chatBg = new Graphics();
    drawPanel(chatBg, rightWidth, rightHeight);
    chatPanel.addChild(chatBg);

    const chatTitle = lobbyText("房间聊天", {
      fontSize: 18,
      fontWeight: "700",
      fill: PALETTE.text,
    });
    chatTitle.position.set(20, 20);

    const chatHint = lobbyText("最近 10 条", {
      fontSize: 11,
      fill: PALETTE.textMuted,
    });
    chatHint.anchor.set(1, 0.5);
    chatHint.position.set(rightWidth - 20, 29);
    chatPanel.addChild(chatTitle, chatHint);

    const logTop = 64;
    const logBottom = rightHeight - 26;
    const lineHeight = 24;
    const maxLines = Math.max(1, Math.floor((logBottom - logTop) / lineHeight));
    const messages = this.chatMessages.slice(-Math.min(CHAT_LINES, maxLines));

    if (messages.length === 0) {
      const placeholder = lobbyText("还没有消息，打个招呼吧", {
        fontSize: 13,
        fill: PALETTE.textMuted,
      });
      placeholder.position.set(20, logTop + 8);
      chatPanel.addChild(placeholder);
    } else {
      const maxChars = Math.max(12, Math.floor((rightWidth - 70) / 13));
      messages.forEach((message, index) => {
        const y = logBottom - (messages.length - index) * lineHeight;
        const name = lobbyText(`${truncateText(message.playerName, 8)}：`, {
          fontSize: 14,
          fontWeight: "700",
          fill: colorForName(message.playerName || message.playerId),
        });
        name.position.set(20, y);

        const body = lobbyText(truncateText(message.message, maxChars), {
          fontSize: 14,
          fill: PALETTE.text,
        });
        body.position.set(20 + name.width, y);
        chatPanel.addChild(name, body);
      });
    }

    root.addChild(chatPanel);
  }

  private buildPlayerRow(
    player: RoomPlayerInfo,
    rowWidth: number,
    rowHeight: number,
    index: number,
  ): Container {
    const row = new Container();
    const isSelf = player.id === this.net.playerId;
    const background = new Graphics();
    drawPanel(background, rowWidth, rowHeight, {
      fill: isSelf
        ? mixColor(PALETTE.panelDeep, PALETTE.accent, 0.14)
        : PALETTE.panelDeep,
      border: isSelf ? PALETTE.accent : PALETTE.line,
      radius: 10,
      alpha: player.connected ? 0.92 : 0.6,
      borderAlpha: isSelf ? 0.75 : 0.65,
    });

    const dot = new Graphics();
    dot
      .circle(0, 0, 5)
      .fill({ color: player.color, alpha: player.connected ? 1 : 0.5 });
    dot.position.set(18, rowHeight / 2);

    const nameColor = player.connected ? PALETTE.text : PALETTE.textMuted;
    const nameLimit = Math.min(
      12,
      Math.max(4, Math.floor((rowWidth - 140) / 16)),
    );
    const name = lobbyText(truncateText(player.name, nameLimit), {
      fontSize: 15,
      fontWeight: player.isHost ? "700" : "600",
      fill: nameColor,
    });
    name.position.set(32, rowHeight / 2);
    name.anchor.set(0, 0.5);

    row.addChild(background, dot, name);

    let rightX = rowWidth - 14;
    const centerY = rowHeight / 2;

    if (isSelf) {
      rightX = this.addPlayerBadge(row, rightX, centerY, "你", PALETTE.accent);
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
    if (player.isHost) {
      rightX = this.addPlayerBadge(
        row,
        rightX,
        centerY,
        "♛ 房主",
        PALETTE.gold,
      );
    }

    row.position.set(20, 64 + index * (rowHeight + 6));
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
      fontSize: 10,
      fontWeight: "700",
      fill: color,
    });
    label.anchor.set(0, 0.5);
    const badgeWidth = Math.ceil(label.width) + 14;
    const background = new Graphics();
    drawPill(background, badgeWidth, 20, color);
    label.position.set(7, 10);

    const badge = new Container();
    badge.addChild(background, label);
    badge.position.set(rightX - badgeWidth, centerY - 10);
    row.addChild(badge);

    return rightX - badgeWidth - 6;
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

  private goBackToMainMenu(): void {
    if (this.net.roomId) {
      this.toast("请先离开当前房间", "error");
      return;
    }

    void import("../main/MainScreen")
      .then(({ MainScreen }) => engine().navigation.showScreen(MainScreen))
      .catch((error: unknown) => {
        console.error("[LobbyScreen] 无法返回主菜单", error);
        this.toast("无法返回主菜单，请重试", "error");
      });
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
  ): CreateRoomPayload {
    const payload: CreateRoomPayload = {
      roomName: roomName.trim().slice(0, 24) || "新房间",
      maxPlayers: Math.min(10, Math.max(2, Math.round(maxPlayers))),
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
      if (!this.active) {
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

    if (
      this.view !== "waiting" ||
      this.chatPanelWidth <= 0 ||
      window.innerWidth < 820
    ) {
      bar.style.left = "";
      bar.style.width = "";
      bar.style.transform = "";
      return;
    }

    const scaleX = window.innerWidth / this.screenWidth;
    const left = this.chatPanelLeft * scaleX;
    const width = Math.max(320, this.chatPanelWidth * scaleX);
    bar.style.left = `${left}px`;
    bar.style.width = `min(${width}px, calc(100vw - 32px))`;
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
    input.placeholder = this.net.connected
      ? "发送消息…按 Enter 发送"
      : "等待网络连接…";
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
    const x = Math.max(24, this.screenWidth - TOAST_WIDTH - 24);

    if (this.view === "waiting" && !this.isCompactViewport()) {
      let top = 12;
      for (const entry of this.toasts) {
        entry.node.position.set(x, top);
        top += TOAST_HEIGHT + 8;
      }
      return;
    }

    const chatOffset =
      this.view === "waiting" && this.isCompactViewport()
        ? this.chatReserve() + 24
        : 0;
    let bottom = this.screenHeight - 24 - chatOffset;
    for (let index = this.toasts.length - 1; index >= 0; index -= 1) {
      const entry = this.toasts[index];
      entry.node.position.set(x, bottom - TOAST_HEIGHT);
      bottom -= TOAST_HEIGHT + 10;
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

  private chatReserve(): number {
    const viewportHeight = window.innerHeight;
    if (
      !Number.isFinite(viewportHeight) ||
      viewportHeight <= 0 ||
      this.screenHeight <= 0
    ) {
      return 84;
    }
    return 84 * Math.max(1, this.screenHeight / viewportHeight);
  }

  private layoutStatus(): void {
    const liftForChat = this.view === "waiting" && this.isCompactViewport();
    const reserve = liftForChat ? this.chatReserve() + 24 : 40;
    this.status.position.set(28, this.screenHeight - reserve);
  }

  private isCompactViewport(): boolean {
    return window.innerWidth < 820;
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
    hostId: typeof data.hostId === "string" ? data.hostId : null,
    status: data.status,
    players,
  };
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
