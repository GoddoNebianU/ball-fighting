import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type ChatMessagePayload,
  type CreateRoomPayload,
  type GameEventsPayload,
  type GameOverPayload,
  type GameStartedPayload,
  type GameStartingPayload,
  type InputPayload,
  type JoinRoomPayload,
  type PingPayload,
  type RoomClosedPayload,
  type RoomCreatedPayload,
  type RoomErrorPayload,
  type RoomJoinedPayload,
  type RoomListEntry,
  type RoomListPayload,
  type RoomPlayerInfo,
  type RoomResumedPayload,
  type RoomStatePayload,
  type SessionPayload,
  type SessionResumePayload,
} from "@shared/net/protocol";
import type { GameSnapshot, GameStatus, MoveInput } from "@shared/sim/types";

type EventHandler = (data: unknown) => void;
type ConnectionState = "connecting" | "connected" | "disconnected";

const SESSION_TOKEN_KEY = "bf_session_token";
const SESSION_ROOM_KEY = "bf_session_room";

function defaultServerUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL;
  if (configured) return configured;
  const protocol = location.protocol === "https:" ? "https:" : "http:";
  return `${protocol}//${location.hostname}:3000`;
}

function toWsUrl(base: string): string {
  const url = new URL(base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  if (!url.pathname.endsWith("/ws")) url.pathname = "/ws";
  return url.toString();
}

export class NetworkClient {
  private static instance: NetworkClient | null = null;

  public static getInstance(): NetworkClient {
    if (!NetworkClient.instance) {
      NetworkClient.instance = new NetworkClient();
    }
    return NetworkClient.instance;
  }

  private ws: WebSocket | null = null;
  private readonly handlers = new Map<string, Set<EventHandler>>();
  private queue: string[] = [];
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private intentionalClose = false;

  public connectionState: ConnectionState = "disconnected";
  public socketId = "";
  public roomId: string | null = null;
  public roomName = "";
  public maxPlayers = 6;
  public hostId: string | null = null;
  public playerId: string | null = null;
  public isHost = false;
  public status: GameStatus = "waiting";
  public players: RoomPlayerInfo[] = [];
  public rooms: RoomListEntry[] = [];
  public snapshot: GameSnapshot | null = null;
  public gameOver: GameOverPayload | null = null;
  public lastError: string | null = null;

  private constructor() {
    const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (token) this.pendingResumeToken = token;
  }

  private pendingResumeToken: string | null = null;
  private readonly serverUrl = toWsUrl(defaultServerUrl());

  public connect(): void {
    this.intentionalClose = false;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.connectionState = "connecting";
    this.dispatch("connectionState", this.connectionState);

    const ws = new WebSocket(this.serverUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.connectionState = "connected";
      this.reconnectAttempts = 0;
      this.dispatch("connected", undefined);
      this.dispatch("connectionState", this.connectionState);
      this.flushQueue();

      if (this.pendingResumeToken) {
        this.sendRaw(
          JSON.stringify({
            event: CLIENT_EVENTS.sessionResume,
            data: {
              token: this.pendingResumeToken,
            } satisfies SessionResumePayload,
          }),
        );
      }
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(String(event.data)) as {
          event?: string;
          data?: unknown;
        };
        if (!message || typeof message.event !== "string") return;
        this.handleMessage(message.event, message.data);
      } catch {
        this.dispatch("protocolError", undefined);
      }
    };

    ws.onerror = () => {
      this.dispatch("connectionError", undefined);
    };

    ws.onclose = () => {
      this.ws = null;
      this.connectionState = "disconnected";
      this.socketId = "";
      this.dispatch("disconnected", undefined);
      this.dispatch("connectionState", this.connectionState);
      if (!this.intentionalClose) this.scheduleReconnect();
    };
  }

  public disconnect(): void {
    this.intentionalClose = true;
    this.clearReconnectTimer();
    this.ws?.close();
    this.ws = null;
    this.connectionState = "disconnected";
  }

  public on(event: string, handler: EventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set<EventHandler>();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  public off(event: string, handler: EventHandler): void {
    this.handlers.get(event)?.delete(handler);
  }

  public createRoom(payload: CreateRoomPayload): void {
    this.send(CLIENT_EVENTS.roomCreate, payload);
  }

  public joinRoom(payload: JoinRoomPayload): void {
    this.send(CLIENT_EVENTS.roomJoin, payload);
  }

  public leaveRoom(): void {
    if (this.roomId) this.send(CLIENT_EVENTS.roomLeave, {});
    this.clearSession();
  }

  public listRooms(): void {
    this.send(CLIENT_EVENTS.roomList, {});
  }

  public startGame(): void {
    this.send(CLIENT_EVENTS.gameStart, {});
  }

  public restartGame(): void {
    this.send(CLIENT_EVENTS.gameRestart, {});
  }

  public sendChat(message: string): void {
    const text = message.trim().slice(0, 120);
    if (text.length === 0) return;
    this.send(CLIENT_EVENTS.roomChat, { message: text });
  }

  public sendInput(seq: number, input: MoveInput): void {
    this.send(CLIENT_EVENTS.playerInput, { seq, input } satisfies InputPayload);
  }

  public get connected(): boolean {
    return this.connectionState === "connected";
  }

  private send(event: string, data?: unknown): void {
    this.sendRaw(JSON.stringify({ event, data }));
  }

  private sendRaw(payload: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
      return;
    }
    this.queue.push(payload);
    if (this.queue.length > 50) this.queue.shift();
    this.connect();
  }

  private flushQueue(): void {
    const pending = this.queue;
    this.queue = [];
    for (const payload of pending) {
      this.ws?.send(payload);
    }
  }

  private handleMessage(event: string, data: unknown): void {
    switch (event) {
      case SERVER_EVENTS.session: {
        const payload = data as SessionPayload;
        this.socketId = payload.id;
        break;
      }
      case SERVER_EVENTS.roomCreated: {
        const payload = data as RoomCreatedPayload;
        this.applyRoom(
          payload.roomId,
          payload.roomName,
          payload.maxPlayers,
          payload.players,
          payload.yourPlayerId,
          payload.isHost,
          payload.status,
        );
        this.saveSession(payload.sessionToken, payload.roomId);
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomJoined: {
        const payload = data as RoomJoinedPayload;
        this.applyRoom(
          payload.roomId,
          payload.roomName,
          payload.maxPlayers,
          payload.players,
          payload.yourPlayerId,
          payload.isHost,
          payload.status,
        );
        this.saveSession(payload.sessionToken, payload.roomId);
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomResumed: {
        const payload = data as RoomResumedPayload;
        this.applyRoom(
          payload.roomId,
          payload.roomName,
          payload.maxPlayers,
          payload.players,
          payload.yourPlayerId,
          payload.isHost,
          payload.status,
        );
        if (payload.snapshot) this.snapshot = payload.snapshot;
        this.pendingResumeToken = null;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomState: {
        const payload = data as RoomStatePayload;
        this.roomId = payload.roomId;
        this.roomName = payload.roomName;
        this.maxPlayers = payload.maxPlayers;
        this.hostId = payload.hostId;
        this.status = payload.status;
        this.players = payload.players;
        this.isHost =
          this.playerId !== null && payload.hostId === this.playerId;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomList: {
        const payload = data as RoomListPayload;
        this.rooms = payload.rooms;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomError: {
        const payload = data as RoomErrorPayload;
        this.lastError = payload.error;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomClosed: {
        const payload = data as RoomClosedPayload;
        this.clearSession();
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.roomPlayerJoined:
      case SERVER_EVENTS.roomPlayerLeft:
      case SERVER_EVENTS.chatMessage: {
        this.dispatch(event, data as ChatMessagePayload);
        break;
      }
      case SERVER_EVENTS.gameStarting: {
        this.status = "countdown";
        this.dispatch(event, data as GameStartingPayload);
        break;
      }
      case SERVER_EVENTS.gameStarted: {
        const payload = data as GameStartedPayload;
        this.status = payload.status;
        if (payload.snapshot) this.snapshot = payload.snapshot;
        this.gameOver = null;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.gameSnapshot: {
        const payload = data as GameSnapshot;
        this.snapshot = payload;
        this.status = payload.status;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.gameEvents: {
        this.dispatch(event, data as GameEventsPayload);
        break;
      }
      case SERVER_EVENTS.gameOver: {
        const payload = data as GameOverPayload;
        this.status = "finished";
        this.gameOver = payload;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.ping: {
        const payload = data as PingPayload;
        this.send(CLIENT_EVENTS.pong, payload);
        break;
      }
      default:
        break;
    }
  }

  private applyRoom(
    roomId: string,
    roomName: string,
    maxPlayers: number,
    players: RoomPlayerInfo[],
    playerId: string,
    isHost: boolean,
    status: GameStatus,
  ): void {
    this.roomId = roomId;
    this.roomName = roomName;
    this.maxPlayers = maxPlayers;
    this.players = players;
    this.playerId = playerId;
    this.isHost = isHost;
    this.hostId = players.find((p) => p.isHost)?.id ?? null;
    this.status = status;
    this.lastError = null;
  }

  private saveSession(token: string, roomId: string): void {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    sessionStorage.setItem(SESSION_ROOM_KEY, roomId);
  }

  private clearSession(): void {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_ROOM_KEY);
    this.pendingResumeToken = null;
    this.roomId = null;
    this.roomName = "";
    this.playerId = null;
    this.isHost = false;
    this.hostId = null;
    this.players = [];
    this.status = "waiting";
    this.snapshot = null;
    this.gameOver = null;
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(
      8000,
      600 * 2 ** Math.min(this.reconnectAttempts, 4),
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private dispatch(event: string, data: unknown): void {
    const handlers = this.handlers.get(event);
    if (!handlers) return;
    for (const handler of [...handlers]) {
      try {
        handler(data);
      } catch (error) {
        console.error(`[NetworkClient] handler failed for ${event}`, error);
      }
    }
  }
}
