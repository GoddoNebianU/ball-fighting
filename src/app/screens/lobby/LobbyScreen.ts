import { invitedRoom, roomPathFor, showPath } from "../../routes";
import { renderRoomList, roomRoster } from "./RoomViews";
import { isJoinable, quickMatchRoom } from "./matchmaking";
import {
  ROOM_ERROR_KEYS,
  readStringField,
  readPlayerPayload,
  readRoomList,
  readRoomState,
  readRoomError,
  readChatMessage,
  readCountdown,
} from "./lobbyMessages";
import { button, element } from "../../ui/dom";
import { truncateText } from "../../ui/text";
import type { Ticker } from "pixi.js";
import { Container } from "pixi.js";

import type {
  AiDifficulty,
  ChatMessagePayload,
  CreateRoomPayload,
  JoinRoomPayload,
  RoomListEntry,
  RoomPlayerInfo,
} from "@shared/net/protocol";
import { ARENA } from "@shared/sim/config";

import { engine } from "../../getEngine";
import {
  aiDifficultyLabel,
  i18n,
  localizedPlayerName,
  t,
  type TranslationKey,
} from "../../i18n";
import { userSettings } from "../../utils/userSettings";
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

import { avatar, icon, skins, character } from "./LobbyUI";
import "./lobby.css";

const STORAGE_NAME_KEY = "bf_player_name";
const STORAGE_SESSION_KEY = "bf_session_token";
const PLAYER_NAME_MAX = 16;
const ROOM_LIST_REFRESH_MS = 2000;
const QUICK_START_TIMEOUT_MS = 2000;
const CHAT_HISTORY_LIMIT = 50;
const TOAST_DURATION_MS = 2600;
const MAX_MESSAGE_LENGTH = 120;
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
  private readonly messages = element("div", "messages");
  private readonly chat = element("input");
  private toastTimer = 0;
  private countdownEnd = 0;
  private playerName = this.loadPlayerName();
  private skin = userSettings.getSkin();

  private active = false;
  private view: LobbyView = "menu";
  private unsubscribers: Array<() => void> = [];
  private rooms: RoomListEntry[] = [];
  private roomsLoaded = false;
  private waitingPlayers: RoomPlayerInfo[] = [];
  private chatMessages: ChatMessagePayload[] = [];
  private quickStart: QuickStartState | null = null;
  private pendingInviteId: string | null = null;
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

    document.body.append(this.root);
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
    this.invitedTarget = null;
    const entry = initialUrl;
    initialUrl = null;
    const inviteId = entry && invitedRoom(entry);
    if (
      inviteId &&
      !this.net.roomId &&
      sessionStorage.getItem("bf_session_room") !== inviteId
    )
      this.net.leaveRoom();
    this.resumePending = !this.net.roomId && this.hasStoredSession();
    this.pendingInviteId = inviteId;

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
    this.root.remove();
    window.clearTimeout(this.toastTimer);
    this.notice.textContent = "";
    this.chat.value = "";
    closeAllModals();

    if (this.gameNavTimer !== null) {
      window.clearTimeout(this.gameNavTimer);
      this.gameNavTimer = null;
    }
  }

  private handleEnteredRoom(kind: "created" | "joined" | "resumed"): void {
    this.pendingInviteId = null;
    this.invitedTarget = null;
    const roomId = this.net.roomId;
    const roomChanged = roomId !== this.enteredRoomId;
    this.enteredRoomId = roomId;

    if (roomChanged) {
      this.chatMessages = [];
      this.chat.value = "";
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

    const changed =
      !this.roomsLoaded || JSON.stringify(rooms) !== JSON.stringify(this.rooms);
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
    const announcedName = readStringField(data, "playerName");
    const removed = this.waitingPlayers.find(
      (player) => player.id === playerId,
    );

    this.waitingPlayers = this.waitingPlayers.filter(
      (player) => player.id !== playerId,
    );

    if (this.view === "waiting") {
      this.renderView();
      const name = announcedName || removed?.name || "";
      if (name) {
        this.toast(
          t("toast.playerLeft", {
            name: truncateText(localizedPlayerName(name), 10),
          }),
        );
      }
    }
  }

  private handleRoomClosed(data: unknown): void {
    this.cancelGameNavigation();
    const reason = readStringField(data, "reason") ?? "empty";
    const message = t(CLOSED_REASON_KEYS[reason] ?? "closeReason.default");

    this.enteredRoomId = null;
    this.chatMessages = [];
    this.chat.value = "";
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
    this.renderMessages();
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
      button(t("lobby.help"), openHelpDialog),
      button(t("lobby.settings"), openSettingsDialog),
    );
    header.children[1].prepend(icon("help"));
    header.children[2].prepend(icon("settings"));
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
    else this.renderWaitingRoom(content);
  }

  private renderMenu(content: HTMLElement): void {
    const hero = element("div", "hero");
    const scene = element("div", "scene");
    scene.append(avatar(this.skin));
    const hint = character(this.skin).hint;
    if (hint) scene.append(element("span", "mage-hint", t(hint)));
    const choices = element("div", "skins");
    choices.setAttribute("role", "group");
    choices.setAttribute("aria-label", t("lobby.skin"));
    skins.forEach(({ name, id: i }) => {
      const choice = button("", () => {
        this.skin = i;
        userSettings.setSkin(i);
        this.renderView();
        this.root
          .querySelector<HTMLButtonElement>('[aria-pressed="true"]')
          ?.focus({ preventScroll: true });
      });
      choice.title = t(name);
      choice.setAttribute("aria-pressed", String(this.skin === i));
      choice.append(avatar(i));
      choices.append(choice);
    });
    hero.append(scene, choices);
    const actions = element("div", "play");
    const title = element("h1", "", t("lobby.titleTop"));
    title.append(element("span", "", t("lobby.titleBottom")));
    const player = button(
      this.playerName,
      () => this.editPlayerName(),
      "rename",
    );
    player.title = t("lobby.rename");
    player.append(icon("edit"));
    const quick = button(
      t("lobby.quickMatch"),
      () => this.startQuickMatch(),
      "primary",
    );
    quick.append(element("span", "", "→"));
    const links = element("div", "links");
    links.append(
      button(t("lobby.findRoom"), () => this.openRoomList()),
      button(t("lobby.createRoom"), () => this.openCreateRoom()),
    );
    links.children[0].prepend(icon("rooms"));
    links.children[1].prepend(icon("create"));
    actions.append(title, player, quick, links);
    content.append(hero, actions);
  }

  private renderWaitingRoom(content: HTMLElement): void {
    const net = this.net;
    const bar = element("div", "actions");
    bar.append(
      button("← " + t("common.leave"), () => this.requestLeaveRoom()),
      element("h2", "", net.roomName),
    );
    if (net.isHost)
      bar.append(
        button(t("roomSettings.title"), () => this.openRoomSettings()),
      );
    const info = element(
      "p",
      "info",
      [
        t(`mode.${net.mode}`),
        t(`map.${net.mapId}`),
        "AI " + aiDifficultyLabel(net.aiDifficulty),
        t(net.allowAiTakeover ? "waiting.takeoverOn" : "waiting.takeoverOff"),
      ].join(" · "),
    );
    const panel = element("div", "panel");
    const roster = roomRoster(
      this.waitingPlayers,
      net.playerId,
      net.maxPlayers,
      net.mode === "zombie",
    );
    const chat = element("div", "room-chat");
    this.renderMessages();
    this.chat.placeholder = t("chat.placeholder");
    this.chat.setAttribute("aria-label", t("chat.aria"));
    this.chat.maxLength = MAX_MESSAGE_LENGTH;
    const form = element("form");
    const send = element("button", "", t("chat.send"));
    form.append(this.chat, send);
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!this.chat.value.trim()) return;
      if (!this.net.connected)
        return this.toast(t("toast.notConnected"), "error");
      this.net.sendChat(this.chat.value.trim());
      this.chat.value = "";
      this.chat.focus();
    };
    chat.append(element("h3", "", t("chat.title")), this.messages, form);
    panel.append(roster, chat);
    const actions = element("div", "actions");
    actions.append(button(t("waiting.invite"), () => this.shareInvite()));
    const finished = net.status === "finished";
    actions.append(
      net.isHost
        ? button(
            t(finished ? "waiting.playAgain" : "waiting.start"),
            () => this.startGame(),
            "primary",
          )
        : element(
            "small",
            "",
            t(finished ? "waiting.waitingNext" : "waiting.waitingHost"),
          ),
    );
    content.append(
      bar,
      info,
      element("p", "info", t(`rules.${net.mode}`, { kills: ARENA.scoreLimit })),
      actions,
      panel,
    );
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  private renderMessages(): void {
    this.messages.replaceChildren();
    if (!this.chatMessages.length)
      this.messages.append(element("small", "", t("chat.emptyTitle")));
    for (const msg of this.chatMessages) {
      const line = element("p");
      line.append(
        element("b", "", localizedPlayerName(msg.playerName) + "  "),
        msg.message,
      );
      this.messages.append(line);
    }
    this.messages.scrollTop = this.messages.scrollHeight;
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
    this.chat.blur();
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
        result.mode,
        result.mapId,
      ),
    );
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

  private buildInviteLink(roomId: string): string {
    return new URL(roomPathFor(roomId), location.origin).href;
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
    try {
      await roomSettingsDialog(this.net);
    } finally {
      this.dialogOpen = false;
    }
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
    this.chat.value = "";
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

  private buildCreatePayload(
    roomName: string,
    maxPlayers: number,
    password?: string,
    aiDifficulty: AiDifficulty = "normal",
    allowAiTakeover = true,
    mode: RoomListEntry["mode"] = "ffa",
    mapId: RoomListEntry["mapId"] = "strait",
  ): CreateRoomPayload {
    const payload: CreateRoomPayload = {
      roomName: roomName.trim().slice(0, 24) || t("roomList.newRoom"),
      maxPlayers: Math.min(10, Math.max(2, Math.round(maxPlayers))),
      aiDifficulty,
      allowAiTakeover,
      mode,
      mapId,
      playerName: this.playerName,
      skin: this.skin,
      color: character(this.skin).color,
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
      skin: this.skin,
      color: character(this.skin).color,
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
