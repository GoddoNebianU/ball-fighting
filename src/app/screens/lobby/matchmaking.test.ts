import { expect, test } from "bun:test";
import type { RoomListEntry } from "@shared/net/protocol";
import { parseRoomMessage } from "@shared/net/roomMessages";
import { quickMatchRoom, isJoinable } from "./matchmaking";

const waiting: RoomListEntry = {
  id: "open",
  name: "Open",
  mode: "ffa",
  mapId: "strait",
  playerCount: 1,
  maxPlayers: 2,
  status: "waiting",
  hasPassword: false,
  canTakeOverAi: false,
};
const takeover: RoomListEntry = {
  ...waiting,
  id: "bot",
  playerCount: 2,
  status: "playing",
  canTakeOverAi: true,
};

test("quick match prefers the first public waiting room over a takeover", () => {
  expect(quickMatchRoom([takeover, waiting, { ...waiting, id: "later" }])).toBe(
    waiting,
  );
  expect(quickMatchRoom([{ ...waiting, hasPassword: true }, takeover])).toBe(
    takeover,
  );
});
test("full and private rooms leave quick match without a target", () => {
  const full = { ...waiting, playerCount: 2 };
  expect(isJoinable(full)).toBe(false);
  expect(
    quickMatchRoom([full, { ...takeover, hasPassword: true }]),
  ).toBeUndefined();
  expect(quickMatchRoom([])).toBeUndefined();
});
test("lobby rejects malformed events and preserves compatible room defaults", () => {
  expect(
    parseRoomMessage("room:list", {
      rooms: [null, {}, { id: "open", name: "Open", status: "waiting" }],
    })?.rooms,
  ).toEqual([{ ...waiting, maxPlayers: 6, playerCount: 0 }]);
  expect(
    parseRoomMessage("room:state", { roomId: "bad", players: [] }),
  ).toBeNull();
  expect(parseRoomMessage("room:error", { error: "constructor" })).toBeNull();
  expect(parseRoomMessage("room:error", { error: "not_host" })).toEqual({
    error: "not_host",
  });
});
