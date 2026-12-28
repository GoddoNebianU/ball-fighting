import { test, expect } from "bun:test";
import { RoomSession } from "./RoomSession";

test("a session survives reload until explicitly cleared", () => {
  const data = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  new RoomSession(storage).save("token", "room");
  const restored = new RoomSession(storage);
  expect([restored.token, restored.roomId]).toEqual(["token", "room"]);
  restored.clear();
  expect(data.size).toBe(0);
});
test("denied storage still allows in-memory reconnect and logout", () => {
  const session = new RoomSession(() => {
    throw new Error("denied");
  });
  session.save("token", "room");
  expect([session.token, session.roomId]).toEqual(["token", "room"]);
  session.clear();
  expect([session.token, session.roomId]).toEqual([null, null]);
});
