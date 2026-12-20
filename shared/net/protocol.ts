/**
 * 前后端共享的网络协议。
 *
 * 客户端 → 服务端只发送“意图”，不发送权威坐标。
 * 服务端 → 客户端发送完整快照 + 一次性事件。
 */

import type { ShopItemId } from "../sim/shop";
import type {
  GameMap,
  GameMode,
  GameSnapshot,
  GameStatus,
  MoveInput,
  SimEvent,
} from "../sim/types";

export const CLIENT_EVENTS = {
  roomCreate: "room:create",
  roomJoin: "room:join",
  roomLeave: "room:leave",
  roomList: "room:list",
  roomChat: "room:chat",
  roomSettings: "room:settings",
  shopBuy: "shop:buy",
  gameStart: "game:start",
  gameRestart: "game:restart",
  playerInput: "player:input",
  sessionResume: "session:resume",
  gameFallback: "game:fallback",
  pong: "pong",
} as const;

export const SERVER_EVENTS = {
  gameTransport: "game:transport",
  gameReplay: "game:replay",
  session: "session",
  roomCreated: "room:created",
  roomJoined: "room:joined",
  roomResumed: "room:resumed",
  roomList: "room:list",
  roomError: "room:error",
  roomClosed: "room:closed",
  roomState: "room:state",
  roomPlayerJoined: "room:player_joined",
  roomPlayerLeft: "room:player_left",
  chatMessage: "chat:message",
  gameStarting: "game:starting",
  gameStarted: "game:started",
  gameSnapshot: "game:snapshot",
  gameEvents: "game:events",
  gameOver: "game:over",
  ping: "ping",
} as const;

export type { GameMode } from "../sim/types";
export type MapId = "summer" | "winter";
export type AiDifficulty = "easy" | "normal" | "hard";

export type RoomErrorCode =
  | "room_full"
  | "wrong_password"
  | "room_not_found"
  | "already_in_room"
  | "game_already_started"
  | "not_in_room"
  | "not_host"
  | "invalid_request";

export interface CreateRoomPayload {
  mode?: GameMode;
  mapId?: MapId;
  skin?: number;
  roomName: string;
  password?: string;
  maxPlayers: number;
  aiDifficulty?: AiDifficulty;
  allowAiTakeover?: boolean;
  playerName: string;
  color: number;
}

export interface RoomSettingsPayload {
  allowAiTakeover?: boolean;
  aiDifficulty?: AiDifficulty;
  teams?: Record<string, 1 | 2>;
}

export interface JoinRoomPayload {
  skin?: number;
  roomId: string;
  password?: string;
  playerName: string;
  color: number;
}

export interface RoomPlayerInfo {
  team: number;
  skin: number;
  id: string;
  name: string;
  color: number;
  isAI: boolean;
  isHost: boolean;
  connected: boolean;
  kills: number;
  deaths: number;
}

export interface RoomListEntry {
  mode: GameMode;
  mapId: MapId;
  id: string;
  name: string;
  hasPassword: boolean;
  playerCount: number;
  canTakeOverAi: boolean;
  maxPlayers: number;
  status: GameStatus;
}

export interface RoomCreatedPayload {
  mode: GameMode;
  mapId: MapId;
  roomId: string;
  roomName: string;
  hasPassword: boolean;
  maxPlayers: number;
  players: RoomPlayerInfo[];
  yourPlayerId: string;
  isHost: boolean;
  sessionToken: string;
  status: GameStatus;
  allowAiTakeover: boolean;
}

export interface RoomJoinedPayload {
  mode: GameMode;
  mapId: MapId;
  roomId: string;
  roomName: string;
  hasPassword: boolean;
  maxPlayers: number;
  players: RoomPlayerInfo[];
  yourPlayerId: string;
  isHost: boolean;
  sessionToken: string;
  status: GameStatus;
  allowAiTakeover: boolean;
  snapshot?: GameSnapshot;
  map?: GameMap;
}

export interface RoomResumedPayload {
  mode: GameMode;
  mapId: MapId;
  roomId: string;
  roomName: string;
  maxPlayers: number;
  players: RoomPlayerInfo[];
  yourPlayerId: string;
  isHost: boolean;
  status: GameStatus;
  allowAiTakeover: boolean;
  snapshot?: GameSnapshot;
  map?: GameMap;
}

export interface RoomStatePayload {
  mode: GameMode;
  mapId: MapId;
  roomId: string;
  roomName: string;
  maxPlayers: number;
  aiDifficulty: AiDifficulty;
  allowAiTakeover: boolean;
  hostId: string | null;
  status: GameStatus;
  players: RoomPlayerInfo[];
}

export interface RoomListPayload {
  rooms: RoomListEntry[];
}

export interface RoomErrorPayload {
  error: RoomErrorCode;
}

export interface RoomClosedPayload {
  roomId: string;
  reason: "server_shutdown" | "empty";
}

export interface RoomPlayerJoinedPayload {
  playerId: string;
  player: RoomPlayerInfo;
}

export interface RoomPlayerLeftPayload {
  playerId: string;
  playerName: string;
}

export interface ShopBuyPayload {
  item: ShopItemId;
}

export interface ChatMessagePayload {
  roomId: string;
  playerId: string;
  playerName: string;
  message: string;
  timestamp: number;
}

export interface RoomChatPayload {
  message: string;
}

export interface GameStartingPayload {
  countdown: number;
  map?: GameMap;
}

export interface GameStartedPayload {
  roomId: string;
  status: GameStatus;
  snapshot?: GameSnapshot;
  map?: GameMap;
}

export interface GameEventsPayload {
  events: SimEvent[];
}

export interface GameOverPayload {
  winnerId: string;
  winnerName: string;
  scores: Array<{
    id: string;
    name: string;
    kills: number;
    deaths: number;
  }>;
}

export interface InputPayload {
  seq: number;
  input: MoveInput;
}

export interface SessionResumePayload {
  token: string;
}

export interface PingPayload {
  t: number;
  /** Round-trip measured by the server from the previous pong. */
  rttMs?: number;
}

export interface PongPayload {
  t: number;
}

export interface TransportOffer {
  port: number;
  hash: number[];
  path: string;
}
