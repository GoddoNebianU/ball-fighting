import { expect, test } from "bun:test";
import { MatchTransport, SnapshotFrames } from "./MatchTransport";

function fragment(id: number, index: number, ...bytes: number[]) {
  return new Uint8Array([0, 0, 0, id, index, 2, ...bytes]);
}

test("reorders and deduplicates fragments before returning bytes", () => {
  const frames = new SnapshotFrames();
  const tail = fragment(1, 1, 0x90, 0x83);
  expect(frames.add(tail)).toBeNull();
  expect(frames.add(tail)).toBeNull();
  const complete = frames.add(fragment(1, 0, 0xe7));
  expect(complete).not.toBeNull();
  expect(Array.from(complete!)).toEqual([0xe7, 0x90, 0x83]);
  expect(frames.add(tail)).toBeNull();
});

test("loss never blocks a newer snapshot or rolls it back", () => {
  const frames = new SnapshotFrames();
  expect(frames.add(fragment(2, 0, 65))).toBeNull();
  expect(frames.add(fragment(3, 0, 66))).toBeNull();
  expect(frames.add(fragment(3, 1, 67))).not.toBeNull();
  expect(frames.add(fragment(2, 1, 68))).toBeNull();
  expect(frames.add(fragment(4, 2, 68))).toBeNull();
});

test("QUIC delivery racing WebSocket replay dispatches each event batch once", () => {
  const seen: unknown[] = [];
  const match = new MatchTransport(
    (_, payload) => seen.push(payload),
    () => {},
    () => {},
  );
  const message = { event: "game:events", data: 1 };
  match.event([1, message]);
  match.event([1, message]);
  match.event([2, { ...message, data: 2 }]);
  expect(seen).toEqual([1, 2]);
});
