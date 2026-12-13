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
import {
  aiDifficultyLabel,
  i18n,
  localizedPlayerName,
  t,
  type TranslationKey,
} from "../../i18n";
import { isTouchDevice } from "../../utils/device";
import { NetworkClient } from "../../multiplayer/NetworkClient";
import {
  closeAllModals,
  confirmDialog,
  copyText,
  createRoomDialog,
  type CreateRoomDialogResult,
  inviteDialog,
  openHelpDialog,
  openSettingsDialog,
  promptText,
  roomSettingsDialog,
} from "../../ui/DomModal";

import {
  clearContainer,
  colorForName,
  drawPill,
  formatRoomStatus,
  formatStatusColor,
  lobbyDisplay,
  lobbyText,
  LobbyButton,
  PALETTE,
  truncateText,
} from "./LobbyUI";
import { LANGUAGE_SWITCH_WIDTH, LanguageSwitch } from "../../ui/LanguageSwitch";
import {
  INK,
  PAPER,
  PAPER_DIM,
  PAPER_MUTED,
  RED,
  RED_DEEP,
  YELLOW,
  drawSurface,
} from "../../ui/theme";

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
const INVITE_PARAM = "room";
const INVITE_LOOKUP_MS = 5000;

const ROOM_ERROR_KEYS: Record<RoomErrorCode, TranslationKey> = {
  room_full: "roomError.room_full",
  wrong_password: "roomError.wrong_password",
  room_not_found: "roomError.room_not_found",
  already_in_room: "roomError.already_in_room",
  game_already_started: "roomError.game_already_started",
  not_in_room: "roomError.not_in_room",
  not_host: "roomError.not_host",
  invalid_request: "roomError.invalid_request",
};

const CLOSED_REASON_KEYS: Record<string, TranslationKey> = {
  server_shutdown: "closeReason.server_shutdown",
  empty: "closeReason.empty",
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
  shadowLabel: Text;
  hint: Text;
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
  private pendingInviteId: string | null = null;
  private pendingInviteSince = 0;
  private actionPending: PendingAction = null;
  private pendingQuickJoin = false;
  private dialogOpen = false;
  private resumePending = false;
  private enteredRoomId: string | null = null;
  private lastRoomListRequest = Number.NEGATIVE_INFINITY;
  private lastConnectionState = "";
  private gameNavTimer: number | null = null;
  private navigating = false;
  private keyboardBound = false;

  constructor() {
    super();

    i18n.onLanguageChange(() => this.handleLanguageChange());

    this.playerName = this.loadPlayerName();
    this.playerColor = colorForName(this.playerName);

    this.bannerLabel = lobbyText("", {
      fontSize: 14,
      fontWeight: "600",
      fill: PALETTE.text,
    });
    this.statusLabel = lobbyText("", {
      fontSize: 13,
      fontWeight: "700",
      fill: INK,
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
    this.pendingInviteId = null;
    this.resumePending = !this.net.roomId && this.hasStoredSession();
    const inviteId = this.readInviteParam();

    this.subscribe();
    this.bindLobbyKeyboard();
    this.net.connect();
    this.updateChrome();

    if (this.net.roomId) {
      this.enteredRoomId = this.net.roomId;
      this.waitingPlayers = [...this.net.players];
      this.view = "waiting";
      this.renderView();

      if (this.net.status === "playing" || this.net.status === "countdown") {
        this.toast(t("toast.enteringMatch"));
        this.scheduleNavigateToGame(80);
      } else if (this.net.status === "finished") {
        this.toast(t("toast.lastRoundEnded"));
      }
      return;
    }

    this.view = "menu";
    this.renderView();

    if (inviteId) {
      this.pendingInviteId = inviteId;
      this.pendingInviteSince = performance.now();
      this.net.listRooms();
      this.toast(t("toast.joiningInvited"));
      return;
    }

    if (this.resumePending) {
      this.toast(t("toast.restoringRoom"));
    }
  }

  public async hide(): Promise<void> {
    this.active = false;
    this.unbindLobbyKeyboard();
    this.cleanupSession();
  }

  public reset(): void {
    this.active = false;
    this.navigating = false;
    this.unbindLobbyKeyboard();
    this.cleanupSession();
    this.destroyVisuals();

    this.rooms = [];
    this.roomsLoaded = false;
    this.waitingPlayers = [];
    this.chatMessages = [];
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.pendingInviteId = null;
    this.resumePending = false;
    this.enteredRoomId = null;
    this.lastConnectionState = "";
    this.view = "menu";

    this.updateChrome();
  }

  private handleLanguageChange(): void {
    if (!this.active) return;

    this.clearToasts();
    this.refreshChrome(this.net.connectionState);
    if (this.countdown) {
      this.countdown.hint.text = t("hud.ready");
      if (this.countdown.value === 0) {
        const start = t("countdown.start");
        this.countdown.label.text = start;
        this.countdown.shadowLabel.text = start;
      }
    }
    this.renderView();
    this.syncChatBarLanguage();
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
    const bannerWidth = Math.min(460, Math.max(240, width - 40));
    this.banner.position.set((width - bannerWidth) / 2, 18);
    this.layoutCountdown();
    this.layoutToasts();
    this.layoutChatBar();

    if (this.active) {
      this.renderView();
    }
  }

  private readonly handleLobbyKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    if (document.querySelector(".bf-modal-backdrop")) return;

    if (event.key === "Escape") {
      if (this.view === "roomList") {
        event.preventDefault();
        this.quickStart = null;
        this.view = "menu";
        this.renderView();
      }
      return;
    }

    if (event.key !== "Enter" || event.repeat) return;
    if (this.view === "menu") {
      event.preventDefault();
      this.startQuickMatch();
    } else if (
      this.view === "waiting" &&
      this.net.isHost &&
      !this.actionPending
    ) {
      event.preventDefault();
      this.startGame();
    }
  };

  private bindLobbyKeyboard(): void {
    if (this.keyboardBound) return;
    this.keyboardBound = true;
    window.addEventListener("keydown", this.handleLobbyKeyDown);
  }

  private unbindLobbyKeyboard(): void {
    if (!this.keyboardBound) return;
    this.keyboardBound = false;
    window.removeEventListener("keydown", this.handleLobbyKeyDown);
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

    const roomName = truncateText(
      this.net.roomName || t("roomList.untitled"),
      18,
    );
    if (kind === "created") {
      this.toast(t("toast.roomCreated", { name: roomName }));
    } else if (kind === "joined") {
      this.toast(t("toast.joinedRoom", { name: roomName }));
    } else {
      this.toast(t("toast.restoredRoom", { name: roomName }));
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

    this.resolvePendingInvite(rooms);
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
      this.toast(
        t("toast.playerJoined", {
          name: truncateText(localizedPlayerName(player.name), 10),
        }),
      );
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
      this.toast(t("toast.playerLeft"));
    }
  }

  private handleRoomClosed(data: unknown): void {
    this.cancelGameNavigation();
    const reason = readStringField(data, "reason") ?? "empty";
    const message = t(CLOSED_REASON_KEYS[reason] ?? "closeReason.default");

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

    this.toast(t(ROOM_ERROR_KEYS[payload.error]), "error");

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
        this.toast(t("toast.networkReconnected"));
      }
      this.lastConnectionState = state;
      this.refreshChrome(state);
    }

    this.banner.visible = this.active && state !== "connected";
  }

  private refreshChrome(state: string): void {
    const connected = state === "connected";
    const connecting = state === "connecting";
    const dotColor = connected ? 0x4f7a3a : connecting ? 0x8a5a00 : RED_DEEP;
    const textColor = connected ? INK : connecting ? 0x8a5a00 : RED_DEEP;

    this.statusDot.clear();
    this.statusDot.rect(0, 0, 7, 7).fill({ color: dotColor });
    this.statusLabel.text = connected
      ? t("status.online")
      : connecting
        ? t("status.connecting")
        : t("status.offline");
    this.statusLabel.style.fill = textColor;
    this.status.cursor = connected ? "default" : "pointer";

    this.paintBanner(state);

    const input = this.chatInput?.querySelector<HTMLInputElement>("input");
    if (input) {
      input.disabled = !connected;
      input.placeholder = connected
        ? t("chat.placeholder")
        : t("chat.waitingConnection");
    }
  }

  private paintBanner(state: string): void {
    const color = state === "connecting" ? YELLOW : PALETTE.danger;
    const bannerWidth = Math.min(460, Math.max(240, this.screenWidth - 40));
    drawSurface(this.bannerBg, bannerWidth, 42, {
      fill: INK,
      border: color,
      radius: 3,
      shadow: true,
      shadowOffset: 4,
      inner: false,
    });
    this.bannerLabel.position.set(bannerWidth / 2, 21);
    this.bannerLabel.text =
      state === "connecting"
        ? t("banner.connecting")
        : t("banner.disconnected");
    this.bannerLabel.style.fill =
      state === "connecting" ? YELLOW : PALETTE.danger;
  }

  private buildStatusRow(): void {
    this.statusDot.rect(0, 0, 7, 7).fill({ color: 0x4f7a3a });
    this.statusLabel.position.set(16, -6);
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
    graphics.rect(0, 0, width, height).fill({ color: PAPER });

    // The poster's red ring, cropped by the page edge. It sits behind every
    // card so the paper reads as one printed sheet, not a flat fill.
    const ringRadius = Math.min(width, height) * 0.7;
    const ringX = width * 0.98;
    const ringY = height * 0.36;
    graphics.circle(ringX, ringY, ringRadius).stroke({
      width: 10,
      color: RED,
      alpha: 0.14,
    });
    graphics.circle(ringX, ringY, ringRadius - 12).stroke({
      width: 2,
      color: INK,
      alpha: 0.14,
    });

    graphics.rect(0, 0, width, 5).fill({ color: INK });
    graphics.rect(0, height - 5, width, 5).fill({ color: INK });

    const mark = 26;
    const inset = 20;
    const corners: Array<[number, number, number, number]> = [
      [inset, inset, 1, 1],
      [width - inset, inset, -1, 1],
      [inset, height - inset, 1, -1],
      [width - inset, height - inset, -1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
      graphics
        .moveTo(x, y + sy * mark)
        .lineTo(x, y)
        .lineTo(x + sx * mark, y)
        .stroke({ width: 2, color: INK, alpha: 0.8 });
    }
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

  private addLanguageSwitch(root: Container, x: number, y: number): void {
    const language = new LanguageSwitch();
    language.position.set(x, y);
    root.addChild(language);
  }

  private defaultRoomName(): string {
    return t("roomList.defaultName", { name: this.playerName });
  }

  private renderMenu(): void {
    const width = this.screenWidth;
    const height = this.screenHeight;
    const root = new Container();
    this.viewLayer.addChild(root);

    const narrow = width < 760;
    const short = height < 540;
    const margin = narrow ? 22 : Math.max(32, (width - 1120) / 2);
    const contentWidth = Math.min(1120, width - margin * 2);

    if (narrow) {
      const centerX = width / 2;
      const titleSize = short ? 34 : 48;
      const emblemRadius = short ? 0 : 38;
      let cursor = Math.max(
        short ? 44 : 12,
        (height - (short ? 344 : 530)) / 2,
      );

      if (emblemRadius > 0) {
        const emblem = this.buildEmblem(
          centerX,
          cursor + emblemRadius,
          emblemRadius,
        );
        root.addChild(emblem);
        cursor += emblemRadius * 2 + 16;
      }

      const first = lobbyDisplay(t("lobby.titleTop"), {
        fontSize: titleSize,
        fill: INK,
        letterSpacing: 1,
      });
      const second = lobbyDisplay(t("lobby.titleBottom"), {
        fontSize: titleSize,
        fill: RED_DEEP,
        letterSpacing: 1,
      });
      const titleWidth = first.width + second.width;
      first.position.set(centerX - titleWidth / 2, cursor);
      second.position.set(centerX - titleWidth / 2 + first.width, cursor);
      root.addChild(first, second);
      cursor += first.height + (short ? 2 : 6);

      const subtitle = lobbyText(t("lobby.subtitle"), {
        fontSize: short ? 11 : 12,
        fontWeight: "600",
        fill: 0x5c4a36,
      });
      subtitle.anchor.set(0.5, 0);
      subtitle.position.set(centerX, cursor);
      root.addChild(subtitle);
      cursor += short ? 16 : 20;

      if (!short) {
        const tagline = lobbyText(t("lobby.tagline"), {
          fontSize: 12,
          fontWeight: "800",
          fill: RED_DEEP,
        });
        tagline.anchor.set(0.5, 0);
        tagline.position.set(centerX, cursor);
        root.addChild(tagline);
        cursor += 26;
      }

      const panelWidth = Math.min(460, contentWidth);
      const panel = this.buildActionPanel(panelWidth, short);
      panel.position.set(centerX - panelWidth / 2, cursor);
      root.addChild(panel);
    } else {
      const panelWidth = short ? 372 : 420;
      const panel = this.buildActionPanel(panelWidth, short);
      const panelX = margin + contentWidth - panelWidth;
      const panelY = Math.max(30, (height - panel.height) / 2);
      panel.position.set(panelX, panelY);
      root.addChild(panel);

      const titleSize = short ? 54 : 78;
      const emblemRadius = short ? 36 : 50;
      const leftX = margin;
      const titleX = leftX + emblemRadius * 2 + 28;

      const emblem = this.buildEmblem(
        leftX + emblemRadius,
        panelY + emblemRadius + 4,
        emblemRadius,
      );
      root.addChild(emblem);

      const first = lobbyDisplay(t("lobby.titleTop"), {
        fontSize: titleSize,
        fill: INK,
        letterSpacing: 2,
      });
      first.position.set(titleX, panelY);
      const second = lobbyDisplay(t("lobby.titleBottom"), {
        fontSize: titleSize,
        fill: RED_DEEP,
        letterSpacing: 2,
      });
      second.position.set(titleX, panelY + first.height + 2);
      root.addChild(first, second);

      const subtitle = lobbyText(t("lobby.subtitle"), {
        fontSize: short ? 13 : 16,
        fontWeight: "700",
        fill: 0x5c4a36,
      });
      subtitle.position.set(
        titleX,
        panelY + first.height * 2 + (short ? 10 : 18),
      );
      root.addChild(subtitle);

      const fact = lobbyText(t("lobby.fact"), {
        fontSize: 12,
        fill: 0x6b5a44,
      });
      fact.position.set(titleX, subtitle.y + subtitle.height + 8);
      root.addChild(fact);

      const tagline = lobbyText(t("lobby.tagline"), {
        fontSize: 15,
        fontWeight: "800",
        fill: RED_DEEP,
      });
      tagline.position.set(titleX, fact.y + fact.height + 22);
      root.addChild(tagline);

      const slash = new Graphics();
      slash
        .rect(leftX, panelY + first.height * 2 + (short ? 46 : 72), 86, 7)
        .fill({ color: RED, alpha: 1 });
      root.addChild(slash);
    }

    if (!isTouchDevice()) {
      const hint = lobbyText(t("lobby.hint"), {
        fontSize: 11,
        fill: 0x6b5a44,
      });
      hint.anchor.set(1, 1);
      hint.position.set(width - 28, height - 26);
      root.addChild(hint);
    }

    const fullscreenOffset = document.documentElement.classList.contains(
      "bf-has-fullscreen",
    )
      ? 52
      : 0;
    this.addLanguageSwitch(
      root,
      narrow ? 12 : width - 28 - fullscreenOffset - LANGUAGE_SWITCH_WIDTH,
      12,
    );
  }

  /**
   * The ink action card. One instance, two layouts: it owns the name ticket,
   * the primary action, the two room actions and the small print.
   */
  private buildActionPanel(width: number, compact: boolean): Container {
    const panel = new Container();
    const background = new Graphics();
    const pad = 24;

    const nameY = 18;
    const nameHeight = compact ? 58 : 64;
    const dividerY = nameY + nameHeight + 12;
    const primaryY = dividerY + 16;
    const primaryHeight = compact ? 46 : 58;
    const secondaryY = primaryY + primaryHeight + 12;
    const secondaryHeight = compact ? 42 : 50;
    const noteY = secondaryY + secondaryHeight + (compact ? 14 : 22);
    const panelHeight = noteY + (compact ? 54 : 88);

    drawSurface(background, width, panelHeight, {
      fill: INK,
      border: INK,
      radius: 4,
      shadow: true,
      shadowOffset: 7,
    });
    panel.addChild(background);

    const nameRow = this.buildNameRow(width / 2, nameY, width - pad * 2);
    panel.addChild(nameRow);

    const divider = new Graphics();
    divider
      .rect(pad, dividerY, width - pad * 2, 2)
      .fill({ color: PAPER, alpha: 0.22 });
    panel.addChild(divider);

    const primary = new LobbyButton({
      text: t("lobby.quickMatch"),
      width: width - pad * 2,
      height: primaryHeight,
      variant: "primary",
      fontSize: 19,
      onClick: () => this.startQuickMatch(),
    });
    primary.position.set(pad, primaryY);
    panel.addChild(primary);

    const halfWidth = (width - pad * 2 - 12) / 2;
    const createButton = new LobbyButton({
      text: t("lobby.createRoom"),
      width: halfWidth,
      height: secondaryHeight,
      variant: "secondary",
      fontSize: 15,
      onClick: () => void this.openCreateRoom(),
    });
    createButton.position.set(pad, secondaryY);

    const listButton = new LobbyButton({
      text: t("lobby.findRoom"),
      width: halfWidth,
      height: secondaryHeight,
      variant: "secondary",
      fontSize: 15,
      onClick: () => this.openRoomList(),
    });
    listButton.position.set(pad + halfWidth + 12, secondaryY);
    panel.addChild(createButton, listButton);

    const note = lobbyText(t("lobby.aiNote"), {
      fontSize: 11,
      fill: PAPER_MUTED,
    });
    note.position.set(pad, noteY);
    panel.addChild(note);

    const helpLink = lobbyText(t("lobby.help"), {
      fontSize: 13,
      fontWeight: "700",
      fill: PAPER_DIM,
    });
    helpLink.position.set(pad, panelHeight - (compact ? 34 : 50));
    helpLink.eventMode = "static";
    helpLink.cursor = "pointer";
    helpLink.on("pointerover", () => {
      helpLink.style.fill = YELLOW;
    });
    helpLink.on("pointerout", () => {
      helpLink.style.fill = PAPER_DIM;
    });
    helpLink.on("pointertap", () => void openHelpDialog());

    const settingsLink = lobbyText(t("lobby.settings"), {
      fontSize: 13,
      fontWeight: "700",
      fill: PAPER_DIM,
    });
    settingsLink.position.set(
      pad + helpLink.width + 18,
      panelHeight - (compact ? 34 : 50),
    );
    settingsLink.eventMode = "static";
    settingsLink.cursor = "pointer";
    settingsLink.on("pointerover", () => {
      settingsLink.style.fill = YELLOW;
    });
    settingsLink.on("pointerout", () => {
      settingsLink.style.fill = PAPER_DIM;
    });
    settingsLink.on("pointertap", () => void openSettingsDialog());

    panel.addChild(helpLink, settingsLink);

    return panel;
  }

  /** Drawn mascot: a ball with fists and a chip on its shoulder. */
  private buildEmblem(
    centerX: number,
    centerY: number,
    radius: number,
  ): Container {
    const node = new Container();
    const graphics = new Graphics();

    graphics.circle(0, 0, radius).fill({ color: RED });
    graphics.circle(0, 0, radius).stroke({ width: 4, color: INK });
    graphics
      .arc(0, 0, radius - 6, Math.PI * 1.08, Math.PI * 1.55)
      .stroke({ width: radius * 0.16, color: PAPER, alpha: 0.35 });

    const eyeRadius = radius * 0.19;
    const eyeY = -radius * 0.08;
    graphics.circle(-radius * 0.23, eyeY, eyeRadius).fill({ color: PAPER });
    graphics.circle(radius * 0.23, eyeY, eyeRadius).fill({ color: PAPER });
    graphics
      .circle(-radius * 0.2, eyeY + radius * 0.02, eyeRadius * 0.46)
      .fill({ color: INK });
    graphics
      .circle(radius * 0.26, eyeY + radius * 0.02, eyeRadius * 0.46)
      .fill({ color: INK });

    graphics
      .moveTo(-radius * 0.38, -radius * 0.3)
      .lineTo(-radius * 0.12, -radius * 0.2)
      .moveTo(radius * 0.38, -radius * 0.3)
      .lineTo(radius * 0.12, -radius * 0.2)
      .stroke({ width: radius * 0.07, color: INK, alpha: 0.9 });

    graphics
      .moveTo(-radius * 0.26, radius * 0.34)
      .lineTo(radius * 0.26, radius * 0.34)
      .stroke({ width: radius * 0.06, color: INK, alpha: 0.9 });

    const fistRadius = radius * 0.26;
    for (const side of [-1, 1]) {
      graphics
        .circle(side * radius * 0.98, radius * 0.28, fistRadius)
        .fill({ color: RED })
        .stroke({ width: 3, color: INK });
      graphics
        .moveTo(
          side * radius * 0.98 - fistRadius * 0.5,
          radius * 0.28 - fistRadius * 0.2,
        )
        .lineTo(
          side * radius * 0.98 + fistRadius * 0.5,
          radius * 0.28 - fistRadius * 0.2,
        )
        .stroke({ width: 2, color: PAPER, alpha: 0.6 });
    }

    node.addChild(graphics);
    node.position.set(centerX, centerY);
    return node;
  }

  private buildNameRow(centerX: number, y: number, width: number): Container {
    const row = new Container();
    const background = new Graphics();
    const height = 64;
    drawSurface(background, width, height, {
      fill: PAPER,
      border: INK,
      radius: 3,
      shadow: true,
      shadowOffset: 3,
    });
    row.addChild(background);

    const avatar = new Graphics();
    avatar.circle(0, 0, 14).fill({ color: this.playerColor });
    avatar.circle(0, 0, 14).stroke({ width: 2, color: INK });
    avatar.circle(4, -3, 2.8).fill({ color: PAPER });
    avatar.circle(9, -3, 2.8).fill({ color: PAPER });
    avatar.position.set(28, 32);

    const label = lobbyText(t("lobby.nameLabel"), {
      fontSize: 10,
      fontWeight: "700",
      fill: 0x6b5a44,
      letterSpacing: 1,
    });
    label.position.set(52, 12);

    const name = lobbyText(this.playerName, {
      fontSize: 20,
      fontWeight: "800",
      fill: INK,
    });
    name.position.set(52, 28);

    const edit = lobbyText(t("lobby.rename"), {
      fontSize: 12,
      fontWeight: "700",
      fill: RED_DEEP,
    });
    edit.anchor.set(1, 0.5);
    edit.position.set(width - 18, 32);

    row.addChild(avatar, label, name, edit);
    row.position.set(centerX - width / 2, y);
    row.eventMode = "static";
    row.cursor = "pointer";

    row.on("pointerover", () => {
      drawSurface(background, width, height, {
        fill: PAPER_DIM,
        border: INK,
        radius: 3,
        shadow: true,
        shadowOffset: 3,
      });
      edit.style.fill = RED;
    });
    row.on("pointerout", () => {
      drawSurface(background, width, height, {
        fill: PAPER,
        border: INK,
        radius: 3,
        shadow: true,
        shadowOffset: 3,
      });
      edit.style.fill = RED_DEEP;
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
    const root = new Container();
    this.viewLayer.addChild(root);

    const margin = width < 640 ? 18 : Math.max(40, (width - 1120) / 2);
    const narrow = width < 640;

    const backButton = new LobbyButton({
      text: t("common.back"),
      width: 80,
      height: 36,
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
      text: t("roomList.refresh"),
      width: 84,
      height: 36,
      variant: "secondary",
      fontSize: 13,
      onClick: () => this.requestRooms(true, true),
    });
    const fullscreenOffset = document.documentElement.classList.contains(
      "bf-has-fullscreen",
    )
      ? 52
      : 0;
    const languageX = width - margin - fullscreenOffset - LANGUAGE_SWITCH_WIDTH;
    refreshButton.position.set(languageX - 10 - 84, 24);

    const title = lobbyDisplay(t("roomList.title"), {
      fontSize: narrow ? 30 : 36,
      fill: INK,
      letterSpacing: 1,
    });
    title.position.set(narrow ? margin : margin + 98, narrow ? 70 : 20);

    const meta = lobbyText(
      this.roomsLoaded
        ? t("roomList.meta", { count: this.rooms.length })
        : t("roomList.loading"),
      {
        fontSize: 12,
        fill: 0x6b5a44,
      },
    );
    meta.position.set(narrow ? margin : margin + 100, narrow ? 108 : 72);

    root.addChild(backButton, refreshButton, title, meta);
    this.addLanguageSwitch(root, languageX, 29);

    if (!isTouchDevice()) {
      const hint = lobbyText(t("roomList.escBack"), {
        fontSize: 11,
        fill: 0x6b5a44,
      });
      hint.anchor.set(1, 1);
      hint.position.set(width - 28, height - 26);
      root.addChild(hint);
    }

    const listWidth = Math.min(980, width - margin * 2);
    const listLeft = (width - listWidth) / 2;
    const listTop = narrow ? 138 : 96;
    const rowHeight = 64;
    const listBottom = height - 30;
    const maxRows = Math.max(1, Math.floor((listBottom - listTop) / rowHeight));
    const visibleRows = Math.min(this.rooms.length, maxRows);

    if (this.rooms.length === 0) {
      const emptyWidth = Math.min(560, listWidth);
      const emptyHeight = 214;
      const empty = new Container();
      const emptyBg = new Graphics();
      const dash = 9;
      for (let x = 0; x < emptyWidth; x += dash * 2) {
        emptyBg
          .rect(x, 0, dash, 2)
          .fill({ color: INK, alpha: 0.4 })
          .rect(x, emptyHeight - 2, dash, 2)
          .fill({ color: INK, alpha: 0.4 });
      }
      for (let y = 0; y < emptyHeight; y += dash * 2) {
        emptyBg
          .rect(0, y, 2, dash)
          .fill({ color: INK, alpha: 0.4 })
          .rect(emptyWidth - 2, y, 2, dash)
          .fill({ color: INK, alpha: 0.4 });
      }
      empty.addChild(emptyBg);

      const emptyTitle = lobbyText(
        this.roomsLoaded ? t("roomList.emptyTitle") : t("roomList.loading"),
        {
          fontSize: 22,
          fontWeight: "800",
          fill: INK,
        },
      );
      emptyTitle.anchor.set(0.5);
      emptyTitle.position.set(emptyWidth / 2, 58);

      const emptyHint = lobbyText(
        this.roomsLoaded ? t("roomList.emptyHint") : t("roomList.pleaseWait"),
        {
          fontSize: 13,
          fill: 0x5c4a36,
        },
      );
      emptyHint.anchor.set(0.5);
      emptyHint.position.set(emptyWidth / 2, 90);

      const quick = new LobbyButton({
        text: t("lobby.quickMatch"),
        width: 160,
        height: 46,
        variant: "primary",
        fontSize: 15,
        onClick: () => this.startQuickMatch(),
      });
      quick.position.set(emptyWidth / 2 - 170, 124);

      const create = new LobbyButton({
        text: t("lobby.createRoom"),
        width: 160,
        height: 46,
        variant: "secondary",
        fontSize: 15,
        onClick: () => void this.openCreateRoom(),
      });
      create.position.set(emptyWidth / 2 + 10, 124);

      empty.addChild(emptyTitle, emptyHint, quick, create);
      empty.position.set(
        (width - emptyWidth) / 2,
        Math.max(listTop, (height - emptyHeight) / 2 - 16),
      );
      root.addChild(empty);
      return;
    }

    const ledger = new Container();
    const ledgerBg = new Graphics();
    drawSurface(ledgerBg, listWidth, visibleRows * rowHeight, {
      fill: PAPER,
      border: INK,
      radius: 3,
      shadow: true,
      shadowOffset: 5,
    });
    ledger.addChild(ledgerBg);

    this.rooms.slice(0, visibleRows).forEach((room, index) => {
      const joinable = this.isJoinable(room);
      const row = new Container();
      const background = new Graphics();
      background
        .rect(0, 0, listWidth - 4, rowHeight)
        .fill({ color: PAPER, alpha: joinable ? 0 : 0 });

      const statusColor = formatStatusColor(room.status);
      const statusTag = new Graphics();
      drawPill(statusTag, 62, 22, statusColor, 0.12);
      const statusText = lobbyText(formatRoomStatus(room.status), {
        fontSize: 11,
        fontWeight: "800",
        fill: statusColor,
      });
      statusText.anchor.set(0.5);
      statusText.position.set(31, 11);
      const tag = new Container();
      tag.addChild(statusTag, statusText);
      tag.position.set(listWidth - 200, rowHeight / 2 - 11);
      tag.visible = !narrow;

      const name = lobbyText(truncateText(room.name, narrow ? 12 : 32), {
        fontSize: 18,
        fontWeight: "800",
        fill: INK,
      });
      name.position.set(22, 12);

      const parts = [
        t("roomList.players", {
          current: room.playerCount,
          max: room.maxPlayers,
        }),
        room.status === "waiting"
          ? t("roomList.open")
          : t("roomList.inProgress"),
      ];
      if (room.hasPassword) parts.push(t("roomList.password"));
      const detail = lobbyText(parts.join(" · "), {
        fontSize: 12,
        fill: room.hasPassword ? RED_DEEP : 0x6b5a44,
      });
      detail.position.set(22, 38);

      const action = joinable
        ? t("roomList.join")
        : room.status === "waiting"
          ? t("roomList.full")
          : formatRoomStatus(room.status);
      const hint = lobbyText(action, {
        fontSize: joinable ? 15 : 12,
        fontWeight: joinable ? "800" : "600",
        fill: joinable ? RED_DEEP : 0x6b5a44,
      });
      hint.anchor.set(1, 0.5);
      hint.position.set(listWidth - 22, rowHeight / 2);

      row.addChild(background, name, detail, tag, hint);
      row.position.set(2, index * rowHeight);

      if (index > 0) {
        const rule = new Graphics();
        rule.rect(20, 0, listWidth - 44, 2).fill({ color: INK, alpha: 0.18 });
        row.addChildAt(rule, 1);
      }

      if (joinable) {
        row.eventMode = "static";
        row.cursor = "pointer";
        row.on("pointerover", () => {
          background.clear();
          background
            .rect(2, 0, listWidth - 8, rowHeight)
            .fill({ color: PAPER_DIM });
          name.style.fill = RED_DEEP;
        });
        row.on("pointerout", () => {
          background.clear();
          background
            .rect(2, 0, listWidth - 8, rowHeight)
            .fill({ color: PAPER, alpha: 0 });
          name.style.fill = INK;
        });
        row.on("pointerdown", () => {
          void this.joinRoom(room);
        });
      } else {
        row.alpha = 0.62;
      }

      ledger.addChild(row);
    });

    ledger.position.set(listLeft, listTop);
    root.addChild(ledger);

    if (this.rooms.length > visibleRows) {
      const more = lobbyText(
        t("roomList.showing", {
          visible: visibleRows,
          total: this.rooms.length,
        }),
        {
          fontSize: 11,
          fill: 0x6b5a44,
        },
      );
      more.anchor.set(0.5, 0);
      more.position.set(width / 2, listTop + visibleRows * rowHeight + 12);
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
    const titleSize = short ? 24 : narrow ? 26 : 34;
    const roomName = truncateText(
      this.net.roomName || t("roomList.untitled"),
      narrow ? 8 : 22,
    );

    const title = lobbyDisplay(roomName, {
      fontSize: titleSize,
      fill: INK,
      letterSpacing: 1,
    });
    title.position.set(margin, headerTop);
    root.addChild(title);

    const statusColor = formatStatusColor(this.net.status);
    if (!narrow) {
      const statusTag = new Graphics();
      drawPill(statusTag, 74, 24, statusColor, 0.14);
      const statusText = lobbyText(formatRoomStatus(this.net.status), {
        fontSize: 11,
        fontWeight: "800",
        fill: statusColor,
      });
      statusText.anchor.set(0.5);
      statusText.position.set(37, 12);
      const tag = new Container();
      tag.addChild(statusTag, statusText);
      tag.position.set(
        Math.min(margin + title.width + 16, width - margin - 190),
        headerTop + titleSize / 2 - 12,
      );
      root.addChild(tag);
    }

    const humans = this.waitingPlayers.filter((player) => !player.isAI).length;
    const aiLabel = formatAiDifficulty(this.net.aiDifficulty);
    const meta = lobbyText(
      narrow
        ? t("waiting.metaNarrow", {
            status: formatRoomStatus(this.net.status),
            ai: aiLabel,
          })
        : t("waiting.metaWide", { ai: aiLabel }),
      {
        fontSize: 12,
        fill: narrow ? statusColor : 0x6b5a44,
        fontWeight: narrow ? "700" : "400",
      },
    );
    meta.position.set(margin, headerTop + titleSize + 12);
    root.addChild(meta);

    const fullscreenOffset = document.documentElement.classList.contains(
      "bf-has-fullscreen",
    )
      ? 52
      : 0;
    const leaveButton = new LobbyButton({
      text: t("common.leave"),
      width: 82,
      height: 36,
      variant: "danger",
      fontSize: 13,
      onClick: () => void this.requestLeaveRoom(),
    });
    leaveButton.position.set(
      width - margin - 82 - fullscreenOffset,
      narrow ? headerTop : headerTop - 2,
    );
    root.addChild(leaveButton);

    const contentTop = headerTop + titleSize + (short ? 40 : 48);
    const contentBottom = height - (narrow ? 18 : 26);
    const gap = 18;
    const split = !narrow || (short && width >= 600);

    let rosterWidth: number;
    let rosterHeight: number;
    let chatX = 0;
    let chatY = 0;
    let chatWidth = 0;
    let chatHeight = 0;
    let showChat = false;

    if (split) {
      if (short) {
        rosterWidth = Math.min(360, (width - margin * 2 - gap) * 0.52);
        rosterHeight = contentBottom - contentTop;
        chatX = margin + rosterWidth + gap;
        chatY = contentTop;
        chatWidth = width - margin - chatX;
        chatHeight = rosterHeight;
        showChat = chatWidth >= 220;
      } else {
        rosterWidth = Math.min(
          500,
          Math.max(380, (width - margin * 2 - gap) * 0.42),
        );
        rosterHeight = contentBottom - contentTop;
        chatX = margin + rosterWidth + gap;
        chatY = contentTop;
        chatWidth = width - margin - chatX;
        chatHeight = rosterHeight;
        showChat = chatWidth >= 280;
      }
    } else {
      const available = contentBottom - contentTop;
      rosterWidth = width - margin * 2;
      rosterHeight = short
        ? available
        : Math.min(
            available,
            Math.max(270, 96 + this.waitingPlayers.length * 44),
          );
      if (!short) {
        chatX = margin;
        chatY = contentTop + rosterHeight + 12;
        chatWidth = rosterWidth;
        chatHeight = contentBottom - chatY;
        showChat = chatHeight >= 130;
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
    roster.position.set(margin, contentTop);
    root.addChild(roster);

    if (!showChat) return;

    const chatPanel = new Container();
    chatPanel.position.set(chatX, chatY);
    const chatBg = new Graphics();
    drawSurface(chatBg, chatWidth, chatHeight, {
      fill: PAPER,
      border: INK,
      shadow: true,
      shadowOffset: 5,
    });
    chatPanel.addChild(chatBg);

    const chatTitle = lobbyText(t("chat.title"), {
      fontSize: 15,
      fontWeight: "800",
      fill: INK,
    });
    chatTitle.position.set(20, 16);

    const chatRule = new Graphics();
    chatRule.rect(20, 46, chatWidth - 40, 2).fill({ color: INK, alpha: 0.2 });
    chatPanel.addChild(chatTitle, chatRule);

    const logTop = 58;
    const logBottom = chatHeight - 68;
    const lineHeight = 24;
    const maxLines = Math.max(1, Math.floor((logBottom - logTop) / lineHeight));
    const messages = this.chatMessages.slice(-Math.min(CHAT_LINES, maxLines));

    if (messages.length === 0) {
      const emptyTitle = lobbyText(t("chat.emptyTitle"), {
        fontSize: 15,
        fontWeight: "800",
        fill: INK,
      });
      emptyTitle.anchor.set(0.5);
      const emptyHint = lobbyText(t("chat.emptyHint"), {
        fontSize: 12,
        fill: 0x6b5a44,
      });
      emptyHint.anchor.set(0.5);
      const midY = Math.max(logTop + 44, (logTop + logBottom) / 2);
      emptyTitle.position.set(chatWidth / 2, midY - 8);
      emptyHint.position.set(chatWidth / 2, midY + 18);
      chatPanel.addChild(emptyTitle, emptyHint);
    } else {
      const maxChars = Math.max(10, Math.floor((chatWidth - 120) / 12));
      messages.forEach((message, index) => {
        const y = logTop + index * lineHeight;
        const dot = new Graphics();
        dot.rect(0, 0, 7, 7).fill({
          color: colorForName(message.playerName || message.playerId),
        });
        dot.position.set(20, y + 6);

        const name = lobbyText(`${truncateText(message.playerName, 7)}: `, {
          fontSize: 13,
          fontWeight: "800",
          fill: INK,
        });
        name.position.set(34, y);

        const body = lobbyText(truncateText(message.message, maxChars), {
          fontSize: 13,
          fill: INK,
        });
        body.position.set(34 + name.width, y);
        chatPanel.addChild(dot, name, body);
      });
    }

    if (chatHeight > 100) {
      const divider = new Graphics();
      divider
        .rect(14, chatHeight - 62, chatWidth - 28, 2)
        .fill({ color: INK, alpha: 0.16 });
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
    drawSurface(background, width, height, {
      fill: PAPER,
      border: INK,
      shadow: true,
      shadowOffset: 5,
    });
    panel.addChild(background);

    const title = lobbyText(t("waiting.lineup"), {
      fontSize: 15,
      fontWeight: "800",
      fill: INK,
    });
    title.position.set(20, 16);

    const count = lobbyText(
      `${this.waitingPlayers.length} / ${this.net.maxPlayers}`,
      {
        fontSize: 12,
        fontWeight: "800",
        fill: 0x6b5a44,
      },
    );
    count.anchor.set(1, 0);
    count.position.set(width - 20, 18);

    const headerRule = new Graphics();
    headerRule.rect(20, 46, width - 40, 2).fill({ color: INK, alpha: 0.85 });
    panel.addChild(title, count, headerRule);
    const language = new LanguageSwitch();
    language.position.set(20 + title.width + 14, 13);
    panel.addChild(language);

    const rowHeight = compact ? 40 : 46;
    const rowsTop = 58;
    const controlsHeight = this.net.isHost ? 118 : 92;
    const availableRows = Math.max(
      1,
      Math.floor((height - rowsTop - controlsHeight - 34) / rowHeight),
    );

    const visiblePlayers = this.waitingPlayers.slice(0, availableRows);
    visiblePlayers.forEach((player, index) => {
      panel.addChild(
        this.buildPlayerRow(player, width - 32, rowHeight, index, rowsTop),
      );
    });

    const remaining = Math.min(
      Math.max(0, this.net.maxPlayers - this.waitingPlayers.length),
      Math.max(0, availableRows - visiblePlayers.length),
    );
    for (let i = 0; i < remaining; i += 1) {
      const y = rowsTop + (visiblePlayers.length + i) * rowHeight;
      const dashed = new Graphics();
      const rowWidth = width - 32;
      const dash = 7;
      for (let x = 0; x < rowWidth; x += dash * 2) {
        dashed
          .rect(16 + x, y + 4, dash, 1.5)
          .fill({ color: INK, alpha: 0.22 })
          .rect(16 + x, y + rowHeight - 5, dash, 1.5)
          .fill({ color: INK, alpha: 0.22 });
      }
      const emptyLabel = lobbyText(t("waiting.openSeat"), {
        fontSize: 12,
        fontWeight: "700",
        fill: 0x6b5a44,
      });
      emptyLabel.position.set(44, y + rowHeight / 2);
      emptyLabel.anchor.set(0, 0.5);
      const autoLabel = lobbyText(t("waiting.aiFills"), {
        fontSize: 11,
        fill: 0x6b5a44,
      });
      autoLabel.anchor.set(1, 0.5);
      autoLabel.position.set(width - 22, y + rowHeight / 2);
      panel.addChild(dashed, emptyLabel, autoLabel);
    }

    const hidden = this.waitingPlayers.length - visiblePlayers.length;
    const hiddenY = rowsTop + availableRows * rowHeight + 2;
    if (hidden > 0) {
      const more = lobbyText(t("waiting.notShown", { count: hidden }), {
        fontSize: 11,
        fill: 0x6b5a44,
      });
      more.position.set(20, hiddenY);
      panel.addChild(more);
    }

    const bottomPad = 18;
    const inviteHeight = 34;
    const startY = height - bottomPad - 48;
    const secondaryY = startY - 8 - 32;
    const guestInviteY = height - bottomPad - inviteHeight;

    if (height > 330) {
      const baseRulesY = this.net.isHost ? secondaryY - 20 : guestInviteY - 42;
      const rulesY =
        hidden > 0 ? Math.max(baseRulesY, hiddenY + 20) : baseRulesY;
      const rules = lobbyText(t("waiting.rules"), {
        fontSize: 11,
        fill: 0x6b5a44,
      });
      rules.position.set(20, rulesY);
      panel.addChild(rules);
    }

    if (this.net.isHost) {
      const startButton = new LobbyButton({
        text:
          this.net.status === "finished"
            ? t("waiting.playAgain")
            : t("waiting.start"),
        width: width - 36,
        height: 48,
        variant: "primary",
        fontSize: 17,
        disabled: humans === 0,
        onClick: () => this.startGame(),
      });
      startButton.position.set(18, startY);

      const gap = 8;
      const halfWidth = Math.floor((width - 36 - gap) / 2);
      const inviteButton = new LobbyButton({
        text: t("waiting.invite"),
        width: halfWidth,
        height: 32,
        variant: "secondary",
        fontSize: 13,
        onClick: () => void this.shareInvite(),
      });
      inviteButton.position.set(18, secondaryY);
      const settingsButton = new LobbyButton({
        text: this.net.allowAiTakeover
          ? t("waiting.takeoverOn")
          : t("waiting.takeoverOff"),
        width: width - 36 - gap - halfWidth,
        height: 32,
        variant: "secondary",
        fontSize: 12,
        onClick: () => void this.openRoomSettings(),
      });
      settingsButton.position.set(18 + halfWidth + gap, secondaryY);
      panel.addChild(startButton, inviteButton, settingsButton);
    } else {
      const inviteButton = new LobbyButton({
        text: t("waiting.invite"),
        width: width - 36,
        height: inviteHeight,
        variant: "secondary",
        fontSize: 14,
        onClick: () => void this.shareInvite(),
      });
      inviteButton.position.set(18, guestInviteY);
      const waitHint = lobbyText(
        this.net.status === "finished"
          ? t("waiting.waitingNext")
          : t("waiting.waitingHost"),
        {
          fontSize: 12,
          fill: 0x6b5a44,
        },
      );
      waitHint.anchor.set(0.5, 1);
      waitHint.position.set(width / 2, guestInviteY - 8);
      panel.addChild(inviteButton, waitHint);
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

    if (isSelf) {
      background
        .rect(0, 2, rowWidth, rowHeight - 4)
        .fill({ color: INK })
        .stroke({ width: 1, color: INK });
    } else if (index > 0) {
      background.rect(0, 0, rowWidth, 1.5).fill({ color: INK, alpha: 0.16 });
    }

    const rank = lobbyText(String(index + 1).padStart(2, "0"), {
      fontSize: 13,
      fontWeight: "900",
      fill: isSelf ? PALETTE.textDim : 0x6b5a44,
    });
    rank.position.set(8, rowHeight / 2);
    rank.anchor.set(0, 0.5);

    const avatar = new Graphics();
    avatar.circle(0, 0, 12).fill({
      color: player.color,
      alpha: player.connected ? 1 : 0.45,
    });
    avatar.circle(0, 0, 12).stroke({
      width: 2,
      color: isSelf ? PAPER : INK,
    });
    avatar.circle(4, -3, 2.6).fill({ color: PAPER, alpha: 0.9 });
    avatar.circle(9, -3, 2.6).fill({ color: PAPER, alpha: 0.9 });
    avatar.position.set(42, rowHeight / 2);

    const nameLimit = Math.min(
      12,
      Math.max(4, Math.floor((rowWidth - 170) / 14)),
    );
    const name = lobbyText(
      truncateText(localizedPlayerName(player.name), nameLimit),
      {
        fontSize: 13,
        fontWeight: isSelf ? "800" : "700",
        fill: isSelf ? PAPER : player.connected ? INK : 0x6b5a44,
      },
    );
    name.position.set(62, rowHeight / 2);
    name.anchor.set(0, 0.5);

    row.addChild(background, rank, avatar, name);

    let rightX = rowWidth - 10;
    const centerY = rowHeight / 2;

    if (player.isHost) {
      rightX = this.addPlayerBadge(
        row,
        rightX,
        centerY,
        t("badge.host"),
        isSelf ? PALETTE.gold : RED_DEEP,
        isSelf,
      );
    }
    if (!player.connected) {
      rightX = this.addPlayerBadge(
        row,
        rightX,
        centerY,
        t("badge.offline"),
        isSelf ? PALETTE.danger : RED_DEEP,
        isSelf,
      );
    }
    if (player.isAI) {
      rightX = this.addPlayerBadge(
        row,
        rightX,
        centerY,
        "AI",
        isSelf ? PALETTE.success : 0x3f632e,
        isSelf,
      );
    }
    if (isSelf) {
      this.addPlayerBadge(
        row,
        rightX,
        centerY,
        t("badge.you"),
        PALETTE.gold,
        true,
      );
    }

    row.position.set(16, rowsTop + index * rowHeight);
    row.alpha = player.connected ? 1 : 0.72;
    return row;
  }

  private addPlayerBadge(
    row: Container,
    rightX: number,
    centerY: number,
    text: string,
    color: number,
    onInk = false,
  ): number {
    const label = lobbyText(text, {
      fontSize: 9,
      fontWeight: "800",
      fill: color,
    });
    label.anchor.set(0, 0.5);
    const badgeWidth = Math.ceil(label.width) + 12;
    const background = new Graphics();
    drawPill(background, badgeWidth, 18, color, onInk ? 0.2 : 0.1);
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
    this.toast(t("toast.lookingForRoom"));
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
    this.toast(t("toast.joiningRoom", { name: truncateText(target.name, 12) }));
  }

  private createFallbackRoom(): void {
    if (this.actionPending) return;

    this.actionPending = "create";
    this.pendingQuickJoin = false;
    this.net.createRoom(this.buildCreatePayload(this.defaultRoomName(), 6));
    this.toast(t("toast.noRoomsCreating"));
  }

  private async openCreateRoom(): Promise<void> {
    if (this.actionPending || this.dialogOpen) return;

    this.quickStart = null;
    this.dialogOpen = true;
    let result: CreateRoomDialogResult | null = null;
    try {
      result = await createRoomDialog(this.defaultRoomName(), 6);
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
        result.allowAiTakeover,
      ),
    );
    this.toast(t("toast.creatingRoom"));
  }

  private async joinRoom(room: RoomListEntry): Promise<void> {
    if (this.actionPending || this.dialogOpen || !this.isJoinable(room)) {
      return;
    }

    this.quickStart = null;
    const password = await this.askRoomPassword(room);
    if (password === null) return;
    this.attemptJoin(room, password);
  }

  /**
   * 邀请链接触发的加入：不要求房间处于等待状态，
   * 让服务端按“AI 顶替”设置决定能否中途加入。
   */
  private async joinInvitedRoom(room: RoomListEntry): Promise<void> {
    if (this.actionPending || this.dialogOpen) return;

    const password = await this.askRoomPassword(room);
    if (password === null) return;
    this.attemptJoin(room, password);
  }

  private attemptJoin(room: RoomListEntry, password: string): void {
    if (this.actionPending) return;
    this.actionPending = "join";
    this.net.joinRoom(this.buildJoinPayload(room, password || undefined));
    this.toast(t("toast.joiningRoom", { name: truncateText(room.name, 12) }));
  }

  /** Resolves to "" when the room has no password, null when cancelled. */
  private async askRoomPassword(room: RoomListEntry): Promise<string | null> {
    if (!room.hasPassword) return "";

    this.dialogOpen = true;
    try {
      return await promptText({
        title: t("password.title"),
        label: t("password.label", {
          name: truncateText(room.name, 14),
        }),
        password: true,
        maxLength: 32,
        confirmText: t("common.join"),
      });
    } finally {
      this.dialogOpen = false;
    }
  }

  private resolvePendingInvite(rooms: RoomListEntry[]): void {
    const inviteId = this.pendingInviteId;
    if (!inviteId) return;

    if (this.net.roomId) {
      this.pendingInviteId = null;
      return;
    }

    const room = rooms.find((entry) => entry.id === inviteId);
    if (!room) {
      if (performance.now() - this.pendingInviteSince > INVITE_LOOKUP_MS) {
        this.pendingInviteId = null;
        this.toast(t("toast.inviteMissing"), "error");
      }
      return;
    }

    this.pendingInviteId = null;
    void this.joinInvitedRoom(room);
  }

  private buildInviteLink(roomId: string): string {
    const url = new URL(window.location.href);
    url.searchParams.set(INVITE_PARAM, roomId);
    url.hash = "";
    return url.toString();
  }

  private readInviteParam(): string | null {
    try {
      const url = new URL(window.location.href);
      const room = url.searchParams.get(INVITE_PARAM);
      if (!room) return null;
      url.searchParams.delete(INVITE_PARAM);
      window.history.replaceState(window.history.state, "", url.toString());
      return /^room_[A-Za-z0-9_-]{1,32}$/.test(room) ? room : null;
    } catch (error) {
      console.warn("[LobbyScreen] 无法读取邀请链接", error);
      return null;
    }
  }

  private async shareInvite(): Promise<void> {
    const roomId = this.net.roomId;
    if (!roomId) return;

    const url = this.buildInviteLink(roomId);
    const roomName = truncateText(
      this.net.roomName || t("roomList.untitled"),
      12,
    );
    const text = t("toast.shareText", { name: roomName });

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t("toast.shareTitle"), text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        console.warn("[LobbyScreen] 系统分享失败，改用复制链接", error);
      }
    }

    if (await copyText(url)) {
      this.toast(t("toast.inviteCopied"));
      return;
    }

    await inviteDialog(url);
  }

  private async openRoomSettings(): Promise<void> {
    if (this.dialogOpen || !this.net.isHost) return;

    this.dialogOpen = true;
    let value: boolean | null = null;
    try {
      value = await roomSettingsDialog(this.net.allowAiTakeover);
    } finally {
      this.dialogOpen = false;
    }

    if (value === null || value === this.net.allowAiTakeover) return;

    this.net.updateRoomSettings({ allowAiTakeover: value });
    this.toast(value ? t("toast.takeoverOn") : t("toast.takeoverOff"));
  }

  private startGame(): void {
    if (this.actionPending === "start") return;

    if (!this.net.connected) {
      this.toast(t("toast.notConnectedRetry"), "error");
      return;
    }
    if (!this.net.isHost) {
      this.toast(t("toast.hostOnlyStart"), "error");
      return;
    }

    const humans = this.waitingPlayers.filter((player) => !player.isAI).length;
    if (humans === 0) {
      this.toast(t("toast.needOnePlayer"), "error");
      return;
    }

    this.actionPending = "start";
    this.net.startGame();
    this.toast(t("toast.startingGame"));
  }

  private async requestLeaveRoom(): Promise<void> {
    if (this.dialogOpen) return;

    this.dialogOpen = true;
    let confirmed = false;
    try {
      confirmed = await confirmDialog(
        t("leave.title"),
        t("leave.message"),
        t("common.leave"),
        t("leave.stay"),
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
    this.toast(t("toast.leftRoom"));
  }

  private async editPlayerName(): Promise<void> {
    if (this.dialogOpen) return;

    this.dialogOpen = true;
    let value: string | null = null;
    try {
      value = await promptText({
        title: t("rename.title"),
        label: t("rename.label"),
        defaultValue: this.playerName,
        maxLength: PLAYER_NAME_MAX,
        confirmText: t("common.save"),
      });
    } finally {
      this.dialogOpen = false;
    }

    if (value === null) return;

    const nextName = value.trim().slice(0, PLAYER_NAME_MAX);
    if (nextName.length === 0) {
      this.toast(t("toast.nameRequired"), "error");
      return;
    }

    this.playerName = nextName;
    this.playerColor = colorForName(nextName);
    this.persistPlayerName(nextName);
    this.renderView();
    this.toast(t("toast.nameUpdated"));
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
      this.toast(t("toast.roomsRefreshing"));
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
    allowAiTakeover = true,
  ): CreateRoomPayload {
    const payload: CreateRoomPayload = {
      roomName: roomName.trim().slice(0, 24) || t("roomList.newRoom"),
      maxPlayers: Math.min(10, Math.max(2, Math.round(maxPlayers))),
      aiDifficulty,
      allowAiTakeover,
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
      this.toast(t("toast.matchLoadFailed"), "error");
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
      rect.height > 0;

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
    input.placeholder = this.net.connected
      ? t("chat.placeholder")
      : t("chat.waitingConnection");
    input.setAttribute("aria-label", t("chat.aria"));

    const send = (): void => {
      const value = input.value.trim();
      if (value.length === 0) return;
      if (!this.net.connected) {
        this.toast(t("toast.notConnected"), "error");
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
    button.textContent = t("chat.send");
    button.addEventListener("click", send);

    bar.append(input, button);
    document.body.appendChild(bar);
    this.chatInput = bar;
    this.layoutChatBar();

    const connected = this.net.connected;
    input.disabled = !connected;
    if (!connected) {
      input.placeholder = t("chat.waitingConnection");
    }
  }

  private syncChatBarLanguage(): void {
    const bar = this.chatInput;
    if (!bar) return;
    const input = bar.querySelector<HTMLInputElement>("input");
    if (input) {
      input.placeholder = this.net.connected
        ? t("chat.placeholder")
        : t("chat.waitingConnection");
    }
    const button = bar.querySelector<HTMLButtonElement>("button");
    if (button) button.textContent = t("chat.send");
  }

  private clearToasts(): void {
    for (const entry of this.toasts) {
      entry.node.destroy({ children: true });
    }
    this.toasts = [];
  }

  private removeChatBar(): void {
    if (!this.chatInput) return;
    this.chatInput.remove();
    this.chatInput = null;
  }

  private toast(message: string, tone: ToastTone = "info"): void {
    if (!this.active) return;

    const error = tone === "error";
    const border = error ? RED_DEEP : INK;
    const textColor = error ? RED_DEEP : INK;

    while (this.toasts.length >= MAX_TOASTS) {
      const oldest = this.toasts.shift();
      if (oldest) {
        oldest.node.destroy({ children: true });
      }
    }

    const toastWidth = Math.min(TOAST_WIDTH, this.screenWidth - 24);
    const node = new Container();
    const background = new Graphics();
    drawSurface(background, toastWidth, TOAST_HEIGHT, {
      fill: PAPER,
      border,
      radius: 3,
      shadow: true,
      shadowOffset: 4,
    });

    const label = lobbyText(
      truncateText(message, Math.max(8, Math.floor((toastWidth - 32) / 14))),
      {
        fontSize: 14,
        fontWeight: "700",
        fill: textColor,
      },
    );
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

    const toastWidth = Math.min(TOAST_WIDTH, this.screenWidth - 24);
    const x = (this.screenWidth - toastWidth) / 2;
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
    const shadowLabel = lobbyDisplay(String(value), {
      fontSize: 150,
      fill: RED,
    });
    shadowLabel.anchor.set(0.5);
    const label = lobbyDisplay(String(value), {
      fontSize: 150,
      fill: INK,
    });
    label.anchor.set(0.5);
    const hint = lobbyText(t("hud.ready"), {
      fontSize: 14,
      fontWeight: "800",
      fill: INK,
      letterSpacing: 2,
    });
    hint.anchor.set(0.5);

    node.addChild(dim, ring, shadowLabel, label, hint);
    this.countdownLayer.addChild(node);

    this.countdown = {
      node,
      dim,
      ring,
      label,
      shadowLabel,
      hint,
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
      const text = state.value > 0 ? String(state.value) : t("countdown.start");
      state.label.text = text;
      state.shadowLabel.text = text;
    }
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
      .fill({ color: PAPER, alpha: 0.82 });
    state.ring.clear();
    state.ring
      .rect(centerX - 118, centerY - 124, 236, 7)
      .fill({ color: RED, alpha: 1 });
    state.ring
      .rect(centerX - 118, centerY + 116, 236, 7)
      .fill({ color: RED, alpha: 1 });
    state.label.position.set(centerX, centerY);
    state.shadowLabel.position.set(centerX + 8, centerY + 7);
    state.hint.position.set(centerX, centerY + 100);
  }

  private clearCountdown(): void {
    clearContainer(this.countdownLayer);
    this.countdown = null;
    this.syncChatBar();
  }

  private layoutStatus(): void {
    this.status.visible = this.view !== "waiting";
    this.status.position.set(28, this.screenHeight - 54);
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

    const name = `Player${Math.floor(1000 + Math.random() * 9000)}`;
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
    allowAiTakeover: data.allowAiTakeover !== false,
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
      return aiDifficultyLabel("easy");
    case "hard":
      return aiDifficultyLabel("hard");
    default:
      return aiDifficultyLabel("normal");
  }
}

function isRoomErrorCode(value: unknown): value is RoomErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ROOM_ERROR_KEYS, value)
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
