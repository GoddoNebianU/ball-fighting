import { expect, test } from "bun:test";
import { decodeRoomEvent, isRoomEvent, parseRoomMessage } from "./roomMessages";

test("room events must be own keys, separate from binary match traffic", () => {
  expect(isRoomEvent("constructor")).toBe(false);
  expect(isRoomEvent("game:snapshot")).toBe(false);
  expect(isRoomEvent("room:state")).toBe(true);
});
test("invalid roster updates cannot replace an existing room", () => {
  const state = {
    roomId: "r",
    roomName: "R",
    hostId: null,
    status: "waiting",
    aiDifficulty: "normal",
    allowAiTakeover: true,
    players: [],
  };
  expect(parseRoomMessage("room:state", state)?.mode).toBe("ffa");
  expect(parseRoomMessage("room:state", state)?.aiDifficulties).toEqual([]);
  expect(parseRoomMessage("room:state", state)?.mapId).toBe("delta");
  for (const mapId of ["strait", "bastion", "delta"] as const) {
    expect(parseRoomMessage("room:state", { ...state, mapId })?.mapId).toBe(
      mapId,
    );
  }
  expect(
    parseRoomMessage("room:state", { ...state, mapId: "unknown" }),
  ).toBeNull();
  const mixed = {
    ...state,
    maxPlayers: 4,
    aiDifficulties: ["easy", "normal", "hard"],
  };
  expect(parseRoomMessage("room:state", mixed)?.aiDifficulties).toEqual([
    "easy",
    "normal",
    "hard",
  ]);
  for (const bad of [["easy"], ["easy", "nightmare", "hard"], "hard", null]) {
    expect(
      parseRoomMessage("room:state", { ...mixed, aiDifficulties: bad }),
    ).toBeNull();
  }
  expect(
    parseRoomMessage("room:state", { ...state, players: [{}] }),
  ).toBeNull();
});
test("chat requires sender identity and a server timestamp", () => {
  const payload = {
    playerId: "p",
    playerName: "P",
    roomId: "r",
    message: "hello",
    timestamp: 42,
  };
  expect(decodeRoomEvent("chat:message", payload)).toEqual({
    event: "chat:message",
    payload,
  });
  expect(
    decodeRoomEvent("chat:message", { ...payload, timestamp: "42" }),
  ).toBeNull();
});
