import type { RoomListEntry } from "@shared/net/protocol";
export function isJoinable(room: RoomListEntry): boolean {
  return (
    room.canTakeOverAi ||
    (room.status === "waiting" && room.playerCount < room.maxPlayers)
  );
}

export function quickMatchRoom(
  rooms: readonly RoomListEntry[],
): RoomListEntry | undefined {
  let takeover: RoomListEntry | undefined;
  for (const room of rooms) {
    if (room.hasPassword || !isJoinable(room)) continue;
    if (room.status === "waiting") return room;
    takeover ??= room;
  }
  return takeover;
}
