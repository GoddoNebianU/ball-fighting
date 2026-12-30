import { expect, test } from "bun:test";
import { isRoomJoinable, platformRoomUpdate } from "./roomPresence";
import type { PlatformRoomSnapshot } from "./roomPresence";

const base: PlatformRoomSnapshot = {
  roomId: "room_abc",
  hasPassword: false,
  status: "waiting",
  maxPlayers: 4,
  allowAiTakeover: true,
  players: [{ isAI: false }],
};

test("open public waiting room is joinable and reports invite params", () => {
  expect(isRoomJoinable(base)).toBe(true);
  expect(platformRoomUpdate(base)).toEqual({
    roomId: "room_abc",
    isJoinable: true,
    inviteParams: { roomId: "room_abc" },
  });
});

test("full or password waiting room is not joinable but still reports the room", () => {
  expect(
    isRoomJoinable({
      ...base,
      players: [
        { isAI: false },
        { isAI: false },
        { isAI: false },
        { isAI: false },
      ],
    }),
  ).toBe(false);
  expect(isRoomJoinable({ ...base, hasPassword: true })).toBe(false);
  expect(platformRoomUpdate({ ...base, hasPassword: true })?.isJoinable).toBe(
    false,
  );
});

test("live room is joinable only when AI takeover can replace a bot", () => {
  expect(
    isRoomJoinable({
      ...base,
      status: "playing",
      players: [{ isAI: false }, { isAI: true }],
    }),
  ).toBe(true);
  expect(
    isRoomJoinable({
      ...base,
      status: "playing",
      players: [{ isAI: false }, { isAI: true }],
      allowAiTakeover: false,
    }),
  ).toBe(false);
  expect(
    isRoomJoinable({
      ...base,
      status: "playing",
      players: [{ isAI: false }, { isAI: false }],
    }),
  ).toBe(false);
  expect(
    isRoomJoinable({
      ...base,
      status: "countdown",
      players: [{ isAI: false }, { isAI: true }],
    }),
  ).toBe(true);
});

test("finished room follows waiting capacity and missing room clears presence", () => {
  expect(
    isRoomJoinable({
      ...base,
      status: "finished",
      players: [{ isAI: false }, { isAI: false }],
    }),
  ).toBe(true);
  expect(
    isRoomJoinable({
      ...base,
      status: "finished",
      players: Array.from({ length: 4 }, () => ({ isAI: false })),
    }),
  ).toBe(false);
  expect(platformRoomUpdate({ ...base, roomId: null })).toBeNull();
});
