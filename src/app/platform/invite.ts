const ROOM_ID_PATTERN = /^room_[A-Za-z0-9_-]{1,32}$/;

let pendingRoomId: string | null = null;

export function platformInviteRoomId(
  params: Record<string, string> | null | undefined,
): string | null {
  const roomId = params?.roomId?.trim();
  return roomId && ROOM_ID_PATTERN.test(roomId) ? roomId : null;
}

export function setPendingPlatformInvite(roomId: string): void {
  pendingRoomId = ROOM_ID_PATTERN.test(roomId) ? roomId : null;
}

export function takePendingPlatformInvite(): string | null {
  const roomId = pendingRoomId;
  pendingRoomId = null;
  return roomId;
}
