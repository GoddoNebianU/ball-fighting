import { expect, test } from "bun:test";
import { analyticsPath, invitedRoom, roomPathFor } from "./routes";
test("room and live links share a room identity", () => {
  const id = "room_012abc";
  for (const path of [roomPathFor(id), roomPathFor(id, true), "/?room=" + id]) {
    expect(invitedRoom(new URL(path, "https://example.org"))).toBe(id);
  }
});
test("non-room and malformed paths cannot initiate a join", () => {
  for (const path of [
    "/",
    "/rooms",
    "/rooms/room_abc/extra",
    "/rooms/room_a%2Fb",
    "/?room=invalid",
  ]) {
    expect(invitedRoom(new URL(path, "https://example.org"))).toBeNull();
  }
});

test("analytics groups room URLs without invitation IDs or query data", () => {
  const path = (value: string) =>
    analyticsPath(new URL(value, "https://bf.lernu.cc"));
  expect(path("/?name=Alice#secret")).toBe("/");
  expect(path("/rooms/?sort=new")).toBe("/rooms");
  expect(path("/?room=room_012abc")).toBe("/rooms/[id]");
  expect(path("/rooms/room_012abc?password=x")).toBe("/rooms/[id]");
  expect(path("/rooms/room_012abc/play/#test")).toBe("/rooms/[id]/play");
  expect(path("/rooms/unknown")).toBeNull();
  expect(path("/admin/")).toBeNull();
});
