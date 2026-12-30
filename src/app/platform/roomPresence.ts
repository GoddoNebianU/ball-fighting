import type { GameStatus } from "@shared/sim/types";

export interface PlatformRoomSnapshot {
  roomId: string | null;
  hasPassword: boolean;
  status: GameStatus;
  maxPlayers: number;
  allowAiTakeover: boolean;
  players: readonly { isAI: boolean }[];
}

export interface PlatformRoomUpdate {
  roomId: string;
  isJoinable: boolean;
  inviteParams: Record<string, string>;
}

export function isRoomJoinable(room: PlatformRoomSnapshot): boolean {
  if (!room.roomId || room.hasPassword) return false;
  if (room.status === "countdown" || room.status === "playing") {
    return room.allowAiTakeover && room.players.some((player) => player.isAI);
  }
  return room.players.filter((player) => !player.isAI).length < room.maxPlayers;
}

export function platformRoomUpdate(
  room: PlatformRoomSnapshot,
): PlatformRoomUpdate | null {
  if (!room.roomId) return null;
  return {
    roomId: room.roomId,
    isJoinable: isRoomJoinable(room),
    inviteParams: { roomId: room.roomId },
  };
}
