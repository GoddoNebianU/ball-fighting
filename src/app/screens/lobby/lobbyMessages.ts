import type {
  AiDifficulty,
  ChatMessagePayload,
  RoomErrorCode,
  RoomErrorPayload,
  RoomListEntry,
  RoomPlayerInfo,
  RoomStatePayload,
} from "@shared/net/protocol";
import type { GameStatus } from "@shared/sim/types";
import type { TranslationKey } from "../../i18n";
export const ROOM_ERROR_KEYS: Record<RoomErrorCode, TranslationKey> = {
  room_full: "roomError.room_full",
  wrong_password: "roomError.wrong_password",
  room_not_found: "roomError.room_not_found",
  already_in_room: "roomError.already_in_room",
  game_already_started: "roomError.game_already_started",
  not_in_room: "roomError.not_in_room",
  not_host: "roomError.not_host",
  invalid_request: "roomError.invalid_request",
};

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

export function readStringField(data: unknown, key: string): string | null {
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
    team: value.team === 1 || value.team === 2 ? value.team : 0,
    skin: typeof value.skin === "number" ? value.skin : 0,
    color: typeof value.color === "number" ? value.color : 0xffffff,
    isAI: value.isAI === true,
    isHost: value.isHost === true,
    connected: value.connected !== false,
    kills: typeof value.kills === "number" ? value.kills : 0,
    deaths: typeof value.deaths === "number" ? value.deaths : 0,
  };
}

export function readPlayerPayload(data: unknown): RoomPlayerInfo | null {
  if (!isRecord(data)) return null;
  return toRoomPlayer(data.player) ?? toRoomPlayer(data.playerInfo);
}

export function readRoomList(data: unknown): RoomListEntry[] | null {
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
      canTakeOverAi: value.canTakeOverAi === true,
      playerCount:
        typeof value.playerCount === "number" ? value.playerCount : 0,
      mapId: value.mapId === "winter" ? "winter" : "summer",
      mode: value.mode === "team" || value.mode === "bomb" ? value.mode : "ffa",
      maxPlayers: typeof value.maxPlayers === "number" ? value.maxPlayers : 6,
      status: value.status,
    });
  }

  return rooms;
}

export function readRoomState(data: unknown): RoomStatePayload | null {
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
    mapId: data.mapId === "winter" ? "winter" : "summer",
    mode: data.mode === "team" || data.mode === "bomb" ? data.mode : "ffa",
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

function isRoomErrorCode(value: unknown): value is RoomErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ROOM_ERROR_KEYS, value)
  );
}

export function readRoomError(data: unknown): RoomErrorPayload | null {
  if (!isRecord(data) || !isRoomErrorCode(data.error)) return null;
  return { error: data.error };
}

export function readChatMessage(data: unknown): ChatMessagePayload | null {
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

export function readCountdown(data: unknown): number {
  if (!isRecord(data)) return 3;
  return typeof data.countdown === "number" ? data.countdown : 3;
}
