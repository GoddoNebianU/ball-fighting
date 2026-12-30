import * as v from "valibot";
import { MODE_MAP, type GameMode } from "../sim/types";
function withMap<
  T extends { mode: GameMode; mapId?: (typeof MODE_MAP)[GameMode] },
>(room: T) {
  return { ...room, mapId: room.mapId ?? MODE_MAP[room.mode] };
}

const tier = v.picklist(["easy", "normal", "hard"]);
const player = v.object({
  aiSlot: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8)),
  ),
  id: v.string(),
  name: v.string(),
  team: v.number(),
  skin: v.number(),
  color: v.number(),
  isAI: v.boolean(),
  isHost: v.boolean(),
  connected: v.boolean(),
  kills: v.number(),
  deaths: v.number(),
});
const room = {
  mode: v.fallback(v.picklist(["ffa", "team", "zombie"]), "ffa"),
  mapId: v.optional(v.picklist(Object.values(MODE_MAP))),
  maxPlayers: v.fallback(v.number(), 6),
  status: v.picklist(["waiting", "countdown", "playing", "finished"]),
};
const entry = v.pipe(
  v.object({
    ...room,
    id: v.string(),
    name: v.string(),
    hasPassword: v.fallback(v.boolean(), false),
    playerCount: v.fallback(v.number(), 0),
    canTakeOverAi: v.fallback(v.boolean(), false),
  }),
  v.transform(withMap),
);
const roomMessages = {
  "room:list": v.object({
    rooms: v.pipe(
      v.array(v.fallback(v.nullable(entry), null)),
      v.transform((items) => items.filter((item) => item !== null)),
    ),
  }),
  "room:state": v.pipe(
    v.object({
      ...room,
      roomId: v.string(),
      roomName: v.string(),
      hasPassword: v.fallback(v.boolean(), false),
      players: v.array(player),
      aiDifficulty: tier,
      aiDifficulties: v.optional(
        v.pipe(v.array(tier), v.maxLength(9)),
        () => [],
      ),
      allowAiTakeover: v.boolean(),
      hostId: v.nullable(v.string()),
    }),
    v.transform(withMap),
    v.check(
      (s) =>
        (s.aiDifficulties.length === 0 ||
          s.aiDifficulties.length === s.maxPlayers - 1) &&
        s.players.every(
          (p) =>
            p.aiSlot === undefined || (p.isAI && p.aiSlot < s.maxPlayers - 1),
        ),
    ),
  ),
  "room:player_joined": v.object({ playerId: v.string(), player }),
  "room:player_left": v.object({
    playerId: v.string(),
    playerName: v.string(),
  }),
  "room:closed": v.object({
    roomId: v.string(),
    reason: v.picklist(["server_shutdown", "empty"]),
  }),
  "room:error": v.object({
    error: v.picklist([
      "room_full",
      "wrong_password",
      "room_not_found",
      "already_in_room",
      "game_already_started",
      "not_in_room",
      "not_host",
      "invalid_request",
    ]),
  }),
  "chat:message": v.object({
    roomId: v.string(),
    playerId: v.string(),
    playerName: v.string(),
    message: v.string(),
    timestamp: v.number(),
  }),
};
export type RoomMessages = {
  [K in keyof typeof roomMessages]: v.InferOutput<(typeof roomMessages)[K]>;
};
export function parseRoomMessage<K extends keyof RoomMessages>(
  event: K,
  data: unknown,
): RoomMessages[K] | null {
  const parsed = v.safeParse(roomMessages[event], data);
  return parsed.success ? (parsed.output as RoomMessages[K]) : null;
}

export function isRoomEvent(event: string): event is keyof RoomMessages {
  return Object.hasOwn(roomMessages, event);
}
type RoomEvent = {
  [K in keyof RoomMessages]: { event: K; payload: RoomMessages[K] };
}[keyof RoomMessages];
export function decodeRoomEvent(
  event: keyof RoomMessages,
  data: unknown,
): RoomEvent | null {
  const payload = parseRoomMessage(event, data);
  return payload ? ({ event, payload } as RoomEvent) : null;
}
