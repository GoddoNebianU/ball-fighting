import { test, expect } from "bun:test";
import { RoomPresence } from "./RoomPresence";

test("presence announces remote human transitions once and forgets departed players", () => {
  const tones: string[] = [];
  const presence = new RoomPresence(
    (_, tone) => tones.push(tone),
    () => undefined,
  );
  const players = (connected: boolean) =>
    ["me", "bot", "friend"].map((id) => ({
      id,
      name: id,
      team: 1,
      skin: 0,
      color: 0,
      isAI: id === "bot",
      isHost: false,
      connected,
      kills: 0,
      deaths: 0,
    }));
  presence.reset("me", players(true));
  presence.sync(players(false));
  presence.sync(players(false));
  presence.sync(players(true));
  presence.sync([]);
  presence.sync(players(false));
  expect(tones).toEqual(["warning", "info"]);
});
