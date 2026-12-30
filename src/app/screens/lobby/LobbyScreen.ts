import equal from "fast-deep-equal";
import { WaitingRoom } from "./WaitingRoom";
import {
  loadPlayerName,
  persistPlayerName,
  PLAYER_NAME_MAX,
} from "./playerName";
import { openHelpDialog, openSettingsDialog } from "../../ui/SettingsDialogs";
import { roomSettingsDialog, createRoomDialog } from "../../ui/RoomDialogs";
import { invitedRoom, roomPathFor, showPath } from "../../routes";
import { renderRoomList } from "./RoomViews";
import { isJoinable, quickMatchRoom } from "./matchmaking";
import type {
  RoomStatePayload,
  RoomErrorPayload,
  RoomClosedPayload,
  RoomPlayerLeftPayload,
  RoomPlayerJoinedPayload,
  RoomListPayload,
  GameStartingPayload,
  JoinRoomPayload,
  RoomListEntry,
} from "@shared/net/protocol";
import { button, element } from "../../ui/dom";
import { truncateText } from "../../ui/text";
import type { Ticker } from "pixi.js";
import { Container } from "pixi.js";

import { engine } from "../../getEngine";
import { i18n, localizedPlayerName, t, type TranslationKey } from "../../i18n";
import { userSettings } from "../../utils/userSettings";
import { NetworkClient } from "../../multiplayer/NetworkClient";
import {
  closeAllModals,
  confirmDialog,
  copyText,
  inviteDialog,
  promptText,
} from "../../ui/DomModal";

import { iconButton, lobbyMenu } from "./LobbyUI";
import { platform } from "../../platform";
import {
  platformInviteRoomId,
  takePendingPlatformInvite,
} from "../../platform/invite";
import { character } from "../../ui/Characters";
import "./lobby.css";
import "./menu.css";

const ROOM_LIST_REFRESH_MS = 2000;
const QUICK_START_TIMEOUT_MS = 2000;
const TOAST_DURATION_MS = 2600;
// A URL is an entry request only on document load, never on return from a match.
let initialUrl: URL | null = new URL(location.href);
const INVITE_LOOKUP_MS = 5000;

const CLOSED_REASON_KEYS: Record<string, TranslationKey> = {
  server_shutdown: "closeReason.server_shutdown",
  empty: "closeReason.empty",
};

type LobbyView = "menu" | "roomList" | "waiting";
type PendingAction = "join" | "create" | "start" | null;
type ToastTone = "info" | "error";

interface QuickStartState {
  deadline: number;
}

export class LobbyScreen extends Container {
  private readonly net = NetworkClient.getInstance();
  private readonly root = element("div", "bf-lobby");
  private readonly status = button("", () => this.net.connect(), "status");
  private readonly notice = element("output");
  private readonly countdown = element("div", "countdown");
  private readonly waiting = new WaitingRoom({
    leave: () => this.requestLeaveRoom(),
    settings: () => this.openRoomSettings(),
    invite: () => this.shareInvite(),
    start: () => this.startGame(),
    send: (message) => {
      if (this.platformChatDisabled()) return false;
      if (!this.net.connected) {
        this.toast(t("toast.notConnected"), "error");
        return false;
      }
      this.net.sendChat(message);
      return true;
    },
  });
  private toastTimer = 0;
  private countdownEnd = 0;
  private playerName = platform().username ?? loadPlayerName();
  private skin = userSettings.getSkin();

  private active = false;
  private view: LobbyView = "menu";
  private unsubscribers: Array<() => void> = [];
  private rooms: RoomListEntry[] = [];
  private roomsLoaded = false;
  private quickStart: QuickStartState | null = null;
  private pendingInviteId: string | null = null;
  private pendingPlatformInviteId: string | null = null;
  private instantRoomPending = false;
  private invitedTarget: RoomListEntry | null = null;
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
  }
  public async show(): Promise<void> {
    this.active = false;
    this.cleanupSession();
    this.clearCountdown();
    this.active = true;
    platform().gameplayStop();

    document.body.append(this.root);
    this.view = "menu";
    this.rooms = [];
    this.roomsLoaded = false;
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.navigating = false;
    this.enteredRoomId = null;
    this.lastRoomListRequest = Number.NEGATIVE_INFINITY;
    this.lastConnectionState = "";
    this.pendingInviteId = null;
    this.pendingPlatformInviteId = null;
    this.instantRoomPending = false;
    this.invitedTarget = null;
    const entry = initialUrl;
    initialUrl = null;
    const platformInviteId =
      takePendingPlatformInvite() ??
      platformInviteRoomId(platform().consumeStartupInvite());
    if (platformInviteId && this.net.roomId !== platformInviteId) {
      this.net.leaveRoom();
      this.pendingPlatformInviteId = platformInviteId;
    }
    const inviteId =
      platformInviteId || this.pendingPlatformInviteId
        ? null
        : entry && invitedRoom(entry);
    if (inviteId && !this.net.roomId && this.net.resumeRoom !== inviteId)
      this.net.leaveRoom();
    this.resumePending = !this.net.roomId && this.net.canResume;
    this.pendingInviteId = inviteId;
    this.instantRoomPending =
      !platformInviteId &&
      !this.pendingPlatformInviteId &&
      !inviteId &&
      !this.net.roomId &&
      !this.resumePending &&
      platform().isInstantMultiplayer();

    this.subscribe();
    this.bindLobbyKeyboard();
    this.net.connect();
    this.updateChrome();

    if (this.pendingPlatformInviteId) this.joinPendingPlatformInvite();
    this.createInstantRoom();

    if (this.net.roomId) {
      this.enteredRoomId = this.net.roomId;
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

    this.view = entry?.pathname === "/rooms" ? "roomList" : "menu";
    this.renderView();
    if (this.view === "roomList") this.requestRooms(true);

    if (inviteId) {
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
    this.clearCountdown();

    this.rooms = [];
    this.roomsLoaded = false;
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.pendingInviteId = null;
    this.pendingPlatformInviteId = null;
    this.instantRoomPending = false;
    this.resumePending = false;
    this.enteredRoomId = null;
    this.lastConnectionState = "";
    this.view = "menu";

    this.updateChrome();
  }

  private handleLanguageChange(): void {
    if (!this.active) return;

    this.lastConnectionState = "";
    this.updateChrome();
    this.renderView();
  }
  public update(_time: Ticker): void {
    if (!this.active) return;

    const now = performance.now();
    if (this.view === "roomList" || this.pendingInviteId) this.requestRooms();
    this.updateCountdown(now);
    this.updateChrome();

    if (this.quickStart && now >= this.quickStart.deadline) {
      this.quickStart = null;
      if (!this.actionPending && !this.dialogOpen) {
        this.toast(t("toast.noRoomsCreating"));
        void this.openCreateRoom();
      }
    }
  }

  private readonly handleLobbyKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || this.countdownEnd) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest(
        "input, textarea, select, button, [contenteditable='true']",
      )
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
      net.on("chat:message", () => {
        if (this.view === "waiting" && !platform().settings.disableChat)
          this.waiting.renderMessages(net.chatHistory);
      }),
      net.on("game:starting", (data) => this.handleGameStarting(data)),
      net.on("game:started", () => this.handleGameStarted()),
      net.on("connectionState", () => this.updateChrome()),
      net.on("connected", () => {
        this.updateChrome();
        if (this.pendingPlatformInviteId) this.joinPendingPlatformInvite();
        if (this.instantRoomPending) this.createInstantRoom();
        if (this.view === "roomList") {
          this.requestRooms(true);
        }
      }),
      net.on("disconnected", () => this.updateChrome()),
      platform().onJoinRequest((params) => this.handlePlatformJoin(params)),
      platform().onSettingsChange(() => {
        if (this.active) this.renderView();
      }),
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
    this.root.remove();
    window.clearTimeout(this.toastTimer);
    this.notice.textContent = "";
    this.waiting.clear();
    closeAllModals();

    if (this.gameNavTimer !== null) {
      window.clearTimeout(this.gameNavTimer);
      this.gameNavTimer = null;
    }
  }

  private handleEnteredRoom(kind: "created" | "joined" | "resumed"): void {
    if (
      this.pendingPlatformInviteId &&
      this.pendingPlatformInviteId !== this.net.roomId
    ) {
      const target = this.pendingPlatformInviteId;
      this.net.leaveRoom();
      this.pendingPlatformInviteId = target;
      this.actionPending = null;
      this.pendingQuickJoin = false;
      this.view = "menu";
      this.renderView();
      this.joinPendingPlatformInvite();
      return;
    }
    this.pendingPlatformInviteId = null;
    this.pendingInviteId = null;
    this.invitedTarget = null;
    const roomId = this.net.roomId;
    const roomChanged = roomId !== this.enteredRoomId;
    this.enteredRoomId = roomId;

    if (roomChanged) {
      this.waiting.clear();
    }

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

  private handleRoomList({ rooms }: RoomListPayload): void {
    const changed = !this.roomsLoaded || !equal(rooms, this.rooms);
    this.rooms = rooms;
    this.roomsLoaded = true;
    this.lastRoomListRequest = performance.now();

    if (changed && this.view === "roomList") {
      this.renderView();
    }

    if (this.quickStart) {
      this.resolveQuickStart(rooms);
    }

    this.resolvePendingInvite(rooms);
  }

  private handleRoomState(state: RoomStatePayload): void {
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

  private handlePlayerJoined({ player }: RoomPlayerJoinedPayload): void {
    if (player.id !== this.net.playerId) {
      this.toast(
        t("toast.playerJoined", {
          name: truncateText(localizedPlayerName(player.name), 10),
        }),
      );
    }
  }

  private handlePlayerLeft({ playerName: name }: RoomPlayerLeftPayload): void {
    if (this.view === "waiting" && name)
      this.toast(
        t("toast.playerLeft", {
          name: truncateText(localizedPlayerName(name), 10),
        }),
      );
  }
  private handleRoomClosed({ reason }: RoomClosedPayload): void {
    this.cancelGameNavigation();
    const message = t(CLOSED_REASON_KEYS[reason] ?? "closeReason.default");

    this.enteredRoomId = null;
    this.waiting.clear();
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

  private handleRoomError(payload: RoomErrorPayload): void {
    const wasQuickJoin = this.pendingQuickJoin;
    this.pendingQuickJoin = false;
    this.actionPending = null;
    this.quickStart = null;

    this.toast(t(`roomError.${payload.error}`), "error");
    if (this.invitedTarget) {
      if (payload.error === "wrong_password") {
        void this.joinInvitedRoom(this.invitedTarget);
        return;
      }
      this.invitedTarget = null;
      showPath("/");
    }

    if (payload.error === "room_not_found" && this.resumePending) {
      this.resumePending = false;
      this.net.leaveRoom();
      if (this.pendingInviteId) this.requestRooms(true);
      this.view = "menu";
      this.renderView();
      return;
    }

    if (payload.error === "room_not_found" && this.view === "roomList") {
      this.requestRooms(true);
      return;
    }

    if (wasQuickJoin && this.view !== "waiting") {
      void this.openCreateRoom();
    }

    if (this.pendingPlatformInviteId && this.net.connected) {
      this.joinPendingPlatformInvite();
      return;
    }
    if (!this.net.roomId && this.view === "waiting") {
      this.view = "menu";
      this.renderView();
    }
  }

  private handleGameStarting(data: GameStartingPayload): void {
    this.actionPending = null;
    this.showCountdown(data.countdown);
  }

  private handleGameStarted(): void {
    this.actionPending = null;
    this.clearCountdown();
    this.scheduleNavigateToGame(0);
  }

  private updateChrome(): void {
    const state = this.net.connectionState;
    if (state === this.lastConnectionState) return;
    this.lastConnectionState = state;
    this.status.dataset.state = state;
    this.status.textContent = t(
      state === "connected"
        ? "status.online"
        : state === "connecting"
          ? "status.connecting"
          : "status.offline",
    );
    this.status.disabled = state === "connected";
  }

  private renderView(): void {
    const id =
      this.net.roomId ?? this.pendingInviteId ?? this.invitedTarget?.id;
    showPath(id ? roomPathFor(id) : this.view === "roomList" ? "/rooms" : "/");
    const header = element("header");
    header.append(
      this.status,
      iconButton("help", t("lobby.help"), openHelpDialog),
      iconButton("settings", t("lobby.settings"), openSettingsDialog),
    );
    const content = element("section", this.view);
    this.root.replaceChildren(header, content, this.notice, this.countdown);
    if (this.view === "menu") this.renderMenu(content);
    else if (this.view === "roomList")
      renderRoomList(content, this.rooms, this.roomsLoaded, {
        back: () => {
          this.view = "menu";
          this.renderView();
        },
        create: () => this.openCreateRoom(),
        quickMatch: () => this.startQuickMatch(),
        join: (room) => this.joinRoom(room),
      });
    else
      this.waiting.render(content, this.net, !platform().settings.disableChat);
  }

  private renderMenu(content: HTMLElement): void {
    content.append(
      lobbyMenu(this.playerName, this.skin, {
        select: (id) => {
          this.skin = id;
          userSettings.setSkin(id);
        },
        rename: platform().username ? undefined : () => this.editPlayerName(),
        quick: () => this.startQuickMatch(),
        rooms: () => this.openRoomList(),
        create: () => this.openCreateRoom(),
      }),
    );
  }

  private toast(message: string, tone: ToastTone = "info"): void {
    if (!this.active) return;
    this.notice.className = tone;
    this.notice.textContent = message;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(
      () => (this.notice.textContent = ""),
      TOAST_DURATION_MS,
    );
  }

  private showCountdown(seconds: number): void {
    closeAllModals();
    this.waiting.blur();
    this.countdownEnd = performance.now() + seconds * 1000;
    this.updateCountdown(performance.now());
  }
  private updateCountdown(now: number): void {
    if (!this.countdownEnd) return;
    const value = Math.ceil((this.countdownEnd - now) / 1000);
    const label = value > 0 ? String(value) : t("countdown.start");
    if (this.countdown.textContent !== label)
      this.countdown.textContent = label;
  }
  private clearCountdown(): void {
    this.countdownEnd = 0;
    this.countdown.textContent = "";
  }
  private defaultRoomName(): string {
    return t("roomList.defaultName", { name: this.playerName });
  }

  private openRoomList(): void {
    this.quickStart = null;
    this.view = "roomList";
    this.renderView();
    this.requestRooms(true);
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
    const target = quickMatchRoom(rooms);
    this.quickStart = null;
    if (!target) {
      this.toast(t("toast.noRoomsCreating"));
      void this.openCreateRoom();
      return;
    }

    this.actionPending = "join";
    this.pendingQuickJoin = true;
    this.net.joinRoom(this.buildJoinPayload(target));
    this.toast(t("toast.joiningRoom", { name: truncateText(target.name, 12) }));
  }

  private async runDialog<T>(open: () => Promise<T>): Promise<T> {
    this.dialogOpen = true;
    try {
      return await open();
    } finally {
      this.dialogOpen = false;
    }
  }

  private async openCreateRoom(): Promise<void> {
    if (this.actionPending || this.dialogOpen) return;

    this.quickStart = null;
    const result = await this.runDialog(() =>
      createRoomDialog(this.defaultRoomName(), 6),
    );

    if (!result || this.actionPending) return;

    this.actionPending = "create";
    this.net.createRoom({ ...result, ...this.playerProfile() });
    this.toast(t("toast.creatingRoom"));
  }

  private async joinRoom(room: RoomListEntry): Promise<void> {
    if (this.actionPending || this.dialogOpen || !isJoinable(room)) {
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
    if (!this.active) return;
    if (password === null) {
      this.invitedTarget = null;
      this.renderView();
      return;
    }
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

    return await this.runDialog(() =>
      promptText({
        title: t("password.title"),
        label: t("password.label", {
          name: truncateText(room.name, 14),
        }),
        password: true,
        maxLength: 32,
        confirmText: t("common.join"),
      }),
    );
  }

  private resolvePendingInvite(rooms: RoomListEntry[]): void {
    const inviteId = this.pendingInviteId;
    if (!inviteId || this.resumePending) return;

    if (this.net.roomId) {
      this.pendingInviteId = null;
      return;
    }

    const room = rooms.find((entry) => entry.id === inviteId);
    if (!room) {
      if (performance.now() - this.pendingInviteSince > INVITE_LOOKUP_MS) {
        this.pendingInviteId = null;
        showPath("/");
        this.toast(t("toast.inviteMissing"), "error");
      }
      return;
    }

    this.pendingInviteId = null;
    this.invitedTarget = room;
    void this.joinInvitedRoom(room);
  }

  private platformChatDisabled(): boolean {
    return platform().settings.disableChat;
  }

  private buildInviteLink(roomId: string): string {
    return (
      platform().inviteLink({ roomId }) ??
      new URL(roomPathFor(roomId), location.origin).href
    );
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

    await this.runDialog(() => roomSettingsDialog(this.net));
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

    const humans = this.net.players.filter((player) => !player.isAI).length;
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

    const confirmed = await this.runDialog(() =>
      confirmDialog(
        t("leave.title"),
        t("leave.message"),
        t("common.leave"),
        t("leave.stay"),
      ),
    );

    if (!confirmed) return;

    this.cancelGameNavigation();
    this.net.leaveRoom();
    this.enteredRoomId = null;
    this.waiting.clear();
    this.quickStart = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    this.clearCountdown();
    this.view = "menu";
    this.renderView();
    this.toast(t("toast.leftRoom"));
  }

  private async editPlayerName(): Promise<void> {
    if (this.dialogOpen || platform().username) return;

    const value = await this.runDialog(() =>
      promptText({
        title: t("rename.title"),
        label: t("rename.label"),
        defaultValue: this.playerName,
        maxLength: PLAYER_NAME_MAX,
        confirmText: t("common.save"),
      }),
    );

    if (value === null) return;

    const nextName = value.trim().slice(0, PLAYER_NAME_MAX);
    if (nextName.length === 0) {
      this.toast(t("toast.nameRequired"), "error");
      return;
    }

    this.playerName = nextName;

    persistPlayerName(nextName);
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

  private playerProfile() {
    return {
      playerName: this.playerName,
      skin: this.skin,
      color: character(this.skin).color,
    };
  }

  private buildJoinPayload(
    room: RoomListEntry,
    password?: string,
  ): JoinRoomPayload {
    return { roomId: room.id, ...this.playerProfile(), password };
  }

  private handlePlatformJoin(params: Record<string, string>): void {
    const roomId = platformInviteRoomId(params);
    if (!roomId || roomId === this.net.roomId) return;
    if (this.dialogOpen) closeAllModals();
    this.cancelGameNavigation();
    this.quickStart = null;
    this.pendingInviteId = null;
    this.invitedTarget = null;
    this.actionPending = null;
    this.pendingQuickJoin = false;
    if (this.net.roomId) this.net.leaveRoom();
    this.pendingPlatformInviteId = roomId;
    if (this.net.connected) this.joinPendingPlatformInvite();
  }

  private joinPendingPlatformInvite(): void {
    const roomId = this.pendingPlatformInviteId;
    if (!roomId || !this.net.connected || this.actionPending) return;
    this.pendingPlatformInviteId = null;
    if (this.net.roomId === roomId) return;
    if (this.net.roomId) this.net.leaveRoom();
    this.actionPending = "join";
    this.net.joinRoom({ roomId, ...this.playerProfile() });
    this.toast(t("toast.joiningInvited"));
  }

  private createInstantRoom(): void {
    if (
      !this.instantRoomPending ||
      this.actionPending ||
      this.net.roomId ||
      !this.net.connected
    ) {
      return;
    }
    this.instantRoomPending = false;
    this.actionPending = "create";
    this.net.createRoom({
      mode: "ffa",
      roomName: this.defaultRoomName().slice(0, 24),
      maxPlayers: 6,
      aiDifficulty: "normal",
      allowAiTakeover: true,
      isPrivate: true,
      ...this.playerProfile(),
    });
    this.toast(t("toast.creatingRoom"));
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
}
