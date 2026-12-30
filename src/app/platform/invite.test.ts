import { expect, test } from "bun:test";
import {
  platformInviteRoomId,
  takePendingPlatformInvite,
  setPendingPlatformInvite,
} from "./invite";

test("extracts valid room ids from invite params and rejects malformed payloads", () => {
  expect(platformInviteRoomId({ roomId: "room_abc123" })).toBe("room_abc123");
  expect(platformInviteRoomId({ roomId: "bad room" })).toBeNull();
  expect(platformInviteRoomId({})).toBeNull();
  expect(platformInviteRoomId(null)).toBeNull();
});

test("pending platform invite is consumed once", () => {
  expect(takePendingPlatformInvite()).toBeNull();
  setPendingPlatformInvite("room_xyz");
  expect(takePendingPlatformInvite()).toBe("room_xyz");
  expect(takePendingPlatformInvite()).toBeNull();
});
