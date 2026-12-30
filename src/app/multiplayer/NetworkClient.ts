import { RoomSession } from "./RoomSession";
import {
  isRoomEvent,
  decodeRoomEvent,
  type RoomMessages,
} from "@shared/net/roomMessages";
import { applyBuildingDamage, applyFieldChange } from "@shared/sim/terrain";
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type AiDifficulty,
  type ChatMessagePayload,
  type CreateRoomPayload,
  type GameEventsPayload,
  type GameOverPayload,
  type GameStartedPayload,
  type GameStartingPayload,
  type TransportOffer,
  type JoinRoomPayload,
  type PingPayload,
  type RoomCreatedPayload,
  type RoomJoinedPayload,
  type RoomPlayerInfo,
  type RoomResumedPayload,
  type RoomSettingsPayload,
  type RoomStatePayload,
  type SessionResumePayload,
  type ShopBuyPayload,
} from "@shared/net/protocol";
import { decodeSnapshot } from "@shared/net/snapshotCodec";
import type { ShopOrderId } from "@shared/sim/shop";
import type {
  GameMap,
  GameSnapshot,
  GameStatus,
  MoveInput,
} from "@shared/sim/types";

import { MatchTransport, type EventRecord } from "./MatchTransport";
import { platformRoomUpdate } from "../platform/roomPresence";
import { platform } from "../platform";

type ClientEvents = RoomMessages & {
  "room:created": RoomCreatedPayload;
  "room:joined": RoomJoinedPayload;
  "room:resumed": RoomResumedPayload;
  "game:snapshot": GameSnapshot;
  "game:events": GameEventsPayload;
  "game:started": GameStartedPayload;
  "game:starting": GameStartingPayload;
  "game:over": GameOverPayload;
  connectionState: ConnectionState;
  connected: undefined;
  disconnected: undefined;
  protocolError: undefined;
  connectionError: undefined;
};
type EventHandler = (data: unknown) => void;
type ConnectionState = "connecting" | "connected" | "disconnected";

function defaultServerUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL;
  if (configured) return configured;
  // 默认同源：开发时 Vite 把 /ws 代理到后端，生产时后端同一端口托管前端与 WebSocket。
  return location.origin;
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

  private match?: MatchTransport;
  private ws: WebSocket | null = null;
  private readonly handlers = new Map<string, Set<EventHandler>>();
  private queue: string[] = [];
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;

  public connectionState: ConnectionState = "disconnected";
  public roomId: string | null = null;
  public roomName = "";
  public mode: RoomStatePayload["mode"] = "ffa";
  public mapId: RoomStatePayload["mapId"] = "delta";
  public maxPlayers = 6;
  public hasPassword = false;
  public aiDifficulty: AiDifficulty = "normal";
  public aiDifficulties: AiDifficulty[] = [];
  public allowAiTakeover = true;
  public hostId: string | null = null;
  public playerId: string | null = null;
  public isHost = false;
  public status: GameStatus = "waiting";
  public players: RoomPlayerInfo[] = [];

  public snapshot: GameSnapshot | null = null;
  public map: GameMap | null = null;
  public gameOver: GameOverPayload | null = null;
  public chatHistory: ChatMessagePayload[] = [];
  public tickHz: number | null = null;
  public latencyMs: number | null = null;
  public transport: "websocket" | "webtransport" = "websocket";
  public transportReason: string | null = null;

  private platformPresence = "";

  private constructor() {}
  private readonly session = new RoomSession();
  get canResume() {
    return !!this.session.token;
  }
  get resumeRoom() {
    return this.session.roomId;
  }
  private readonly serverUrl = toWsUrl(defaultServerUrl());

  public connect(): void {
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
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connectionState = "connected";
      this.reconnectAttempts = 0;
      this.dispatch("connected", undefined);
      this.dispatch("connectionState", this.connectionState);

      // Re-authenticate before replaying anything else: the server keeps the
      // player identity (and the input ack) for a 30s grace window.
      if (this.session.token) {
        ws.send(
          JSON.stringify({
            event: CLIENT_EVENTS.sessionResume,
            data: { token: this.session.token } satisfies SessionResumePayload,
          }),
        );
      }
      this.flushQueue();
    };

    ws.onmessage = (event: MessageEvent) => {
      if (this.ws !== ws) return;
      const data: unknown = event.data;
      if (typeof data !== "string") {
        if (data instanceof ArrayBuffer) {
          this.acceptSnapshotBytes(new Uint8Array(data));
          return;
        }
        if (ArrayBuffer.isView(data)) {
          this.acceptSnapshotBytes(
            new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
          );
          return;
        }
        if (data instanceof Blob) {
          void data
            .arrayBuffer()
            .then((buffer) => {
              if (this.ws === ws)
                this.acceptSnapshotBytes(new Uint8Array(buffer));
            })
            .catch(() => this.dispatch("protocolError", undefined));
          return;
        }
        return;
      }
      try {
        const message = JSON.parse(data) as {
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
      if (this.ws !== ws) return;
      this.dispatch("connectionError", undefined);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.match?.close();
      this.ws = null;
      this.tickHz = this.latencyMs = null;
      this.connectionState = "disconnected";
      this.dispatch("disconnected", undefined);
      this.dispatch("connectionState", this.connectionState);
      this.scheduleReconnect();
    };
  }

  public on<K extends keyof ClientEvents>(
    event: K,
    handler: (data: ClientEvents[K]) => void,
  ): () => void;
  public on(event: string, handler: EventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set<EventHandler>();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  private off(event: string, handler: EventHandler): void {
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

  public updateRoomSettings(payload: RoomSettingsPayload): void {
    this.send(CLIENT_EVENTS.roomSettings, payload);
  }

  public sendChat(message: string): void {
    const text = message.trim().slice(0, 120);
    if (text.length === 0) return;
    this.send(CLIENT_EVENTS.roomChat, { message: text });
  }

  public buyShopItem(item: ShopOrderId): void {
    if (!this.connected) return;
    this.send(CLIENT_EVENTS.shopBuy, { item } satisfies ShopBuyPayload);
  }

  public sendInput(seq: number, input: MoveInput): void {
    // Inputs are ephemeral: queueing them while offline would replay stale
    // movement later. The next frame sends the latest intent instead.
    if (!this.connected) return;
    const data = { seq, input };
    if (this.match?.input(data)) return;
    this.sendRaw(
      JSON.stringify({
        event: CLIENT_EVENTS.playerInput,
        data,
      }),
      false,
    );
  }

  public get connected(): boolean {
    return this.connectionState === "connected";
  }

  private acceptSnapshotBytes(bytes: Uint8Array): void {
    try {
      this.acceptSnapshot(decodeSnapshot(bytes));
    } catch {
      this.dispatch("protocolError", undefined);
    }
  }

  private acceptSnapshot(payload: GameSnapshot): void {
    if (
      payload.status === "playing" &&
      (this.status !== "playing" ||
        (this.snapshot && payload.tick <= this.snapshot.tick))
    )
      return;
    this.snapshot = payload;
    this.status = payload.status;
    this.dispatch(SERVER_EVENTS.gameSnapshot, payload);
  }

  private send(event: string, data?: unknown): void {
    this.sendRaw(JSON.stringify({ event, data }));
  }

  private sendRaw(payload: string, allowQueue = true): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
      return;
    }
    if (!allowQueue) return;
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

  private handleRoomMessage(name: keyof RoomMessages, data: unknown) {
    const message = decodeRoomEvent(name, data);
    if (!message) return this.dispatch("protocolError", undefined);
    const { event, payload } = message;
    switch (event) {
      case SERVER_EVENTS.roomState: {
        this.mode = payload.mode;
        this.mapId = payload.mapId;
        this.roomId = payload.roomId;
        this.roomName = payload.roomName;
        this.maxPlayers = payload.maxPlayers;
        this.hasPassword = payload.hasPassword;
        this.aiDifficulty = payload.aiDifficulty;
        this.aiDifficulties = payload.aiDifficulties;
        this.allowAiTakeover = payload.allowAiTakeover;
        this.hostId = payload.hostId;
        this.status = payload.status;
        this.players = payload.players;
        this.isHost =
          this.playerId !== null && payload.hostId === this.playerId;
        this.syncPlatformRoom();
        break;
      }

      case SERVER_EVENTS.roomError: {
        if (
          payload.error === "room_not_found" ||
          payload.error === "not_in_room"
        ) {
          this.clearSession();
        }

        break;
      }
      case SERVER_EVENTS.roomClosed: {
        this.clearSession();

        break;
      }
      case SERVER_EVENTS.chatMessage: {
        if (payload.roomId !== this.roomId) return;
        this.chatHistory.push(payload);
        if (this.chatHistory.length > 50) this.chatHistory.shift();

        break;
      }
    }
    this.dispatch(event, payload);
  }

  private handleMessage(event: string, data: unknown): void {
    if (isRoomEvent(event)) return this.handleRoomMessage(event, data);
    switch (event) {
      case SERVER_EVENTS.gameTransport: {
        this.match?.close();
        this.transport = "websocket";
        this.transportReason = null;
        if (!this.roomId || this.status !== "playing") return;
        if (!globalThis.WebTransport) {
          this.transportReason = "WebTransport unsupported";
          console.warn(
            "[net] WebTransport unsupported; using WebSocket snapshots",
          );
          return;
        }
        this.match = new MatchTransport(
          (name, payload) => this.handleMessage(name, payload),
          (reason) => {
            this.transport = "websocket";
            this.transportReason = reason;
            console.warn(
              `[net] WebTransport unavailable (${reason}); using WebSocket snapshots`,
            );
            this.sendRaw(
              JSON.stringify({ event: CLIENT_EVENTS.gameFallback }),
              false,
            );
          },
          () => {
            this.transport = "webtransport";
            this.transportReason = null;
            console.info("[net] WebTransport active (UDP snapshots)");
          },
        );
        void this.match.open(
          import.meta.env.VITE_UDP_HOST || new URL(this.serverUrl).hostname,
          data as TransportOffer,
        );
        break;
      }
      case SERVER_EVENTS.gameReplay:
        this.match?.event(data as EventRecord);
        break;
      case SERVER_EVENTS.session: {
        // The session id is not used by the client; identity is the token.
        break;
      }
      case SERVER_EVENTS.roomCreated:
      case SERVER_EVENTS.roomJoined:
      case SERVER_EVENTS.roomResumed: {
        const payload = data as
          RoomCreatedPayload | RoomJoinedPayload | RoomResumedPayload;
        this.applyRoom(payload);
        if ("snapshot" in payload && payload.snapshot)
          this.snapshot = payload.snapshot;
        if ("map" in payload && payload.map) this.map = payload.map;
        if ("sessionToken" in payload)
          this.session.save(payload.sessionToken, payload.roomId);
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.gameStarting: {
        const payload = data as GameStartingPayload;
        this.status = "countdown";
        if (payload.map) this.map = payload.map;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.gameStarted: {
        const payload = data as GameStartedPayload;
        this.status = payload.status;
        if (payload.snapshot) this.snapshot = payload.snapshot;
        if (payload.map) this.map = payload.map;
        this.gameOver = null;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.gameSnapshot: {
        this.acceptSnapshot(data as GameSnapshot);
        break;
      }
      case SERVER_EVENTS.gameEvents: {
        const payload = data as GameEventsPayload;
        for (const e of payload.events) {
          if (e.type === "field_changed" && this.map)
            this.map = applyFieldChange(this.map, e.state);
          if (e.type === "building_damaged" && this.map)
            this.map = applyBuildingDamage(this.map, e.house);
          if (e.type === "cover_destroyed" && this.map) {
            this.map = {
              ...this.map,
              obstacles: this.map.obstacles.filter(
                (o) => o.kind !== e.kind || o.x !== e.x || o.y !== e.y,
              ),
            };
          }
        }
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.gameOver: {
        const payload = data as GameOverPayload;
        this.match?.close();
        this.status = "finished";
        this.gameOver = payload;
        this.dispatch(event, payload);
        break;
      }
      case SERVER_EVENTS.ping: {
        const payload = data as PingPayload;
        if (typeof payload.rttMs === "number" && payload.rttMs > 0) {
          this.latencyMs = Math.round(payload.rttMs);
        }
        this.tickHz = payload.tickHz ?? null;
        this.send(CLIENT_EVENTS.pong, { t: payload.t });
        break;
      }
      default:
        break;
    }
  }

  private applyRoom(
    payload: RoomCreatedPayload | RoomJoinedPayload | RoomResumedPayload,
  ): void {
    const {
      roomId,
      roomName,
      maxPlayers,
      hasPassword,
      players,
      yourPlayerId: playerId,
      isHost,
      status,
      allowAiTakeover,
    } = payload;
    this.mode = payload.mode ?? "ffa";
    this.mapId = payload.mapId;
    if (this.roomId !== roomId) {
      this.tickHz = null;
      this.chatHistory = [];
      this.map = null;
      this.snapshot = null;
    }
    this.roomId = roomId;
    this.roomName = roomName;
    this.maxPlayers = maxPlayers;
    this.hasPassword = hasPassword;
    this.players = players;
    this.playerId = playerId;
    this.isHost = isHost;
    this.allowAiTakeover = allowAiTakeover;
    this.hostId = players.find((p) => p.isHost)?.id ?? null;
    this.status = status;
    this.syncPlatformRoom();
  }

  private clearSession(): void {
    this.match?.close();
    this.match = undefined;
    this.session.clear();
    this.tickHz = null;
    this.roomId = null;
    this.roomName = "";
    this.hasPassword = false;
    this.aiDifficulty = "normal";
    this.aiDifficulties = [];
    this.allowAiTakeover = true;
    this.playerId = null;
    this.isHost = false;
    this.hostId = null;
    this.players = [];
    this.status = "waiting";
    this.snapshot = null;
    this.map = null;
    this.gameOver = null;
    this.chatHistory = [];
    this.syncPlatformRoom();
  }

  private syncPlatformRoom(): void {
    const update = platformRoomUpdate({
      roomId: this.roomId,
      hasPassword: this.hasPassword,
      status: this.status,
      maxPlayers: this.maxPlayers,
      allowAiTakeover: this.allowAiTakeover,
      players: this.players,
    });
    const signature = update ? `${update.roomId}:${update.isJoinable}` : "";
    if (signature === this.platformPresence) return;
    const hadPresence = this.platformPresence !== "";
    this.platformPresence = signature;
    if (update) platform().updateRoom(update);
    else if (hadPresence) platform().leftRoom();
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

  private dispatch<K extends keyof ClientEvents>(
    event: K,
    data: ClientEvents[K],
  ): void {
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
