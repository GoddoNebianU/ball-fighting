import { expect, test } from "bun:test";
import { decodeSnapshot } from "@shared/net/snapshotCodec";
import { fixtureBytes } from "@shared/net/snapshotFixture";
import { SnapshotIndex } from "./SnapshotIndex";

test("replaces players and both vehicle seats on promotion and round reset", () => {
  const index = new SnapshotIndex();
  const snapshot = decodeSnapshot(fixtureBytes());
  const driver = snapshot.players[0];
  const passenger = { ...driver, id: "p2" };
  const vehicle = {
    ...snapshot.vehicles[0],
    driverId: driver.id,
    passengerId: passenger.id,
  };
  index.replace({
    ...snapshot,
    players: [driver, passenger],
    vehicles: [vehicle],
  });
  expect(index.vehicleFor(driver.id)).toBe(vehicle);
  expect(index.vehicleFor(passenger.id)).toBe(vehicle);
  const promoted = { ...vehicle, driverId: passenger.id, passengerId: null };
  index.replace({ ...snapshot, players: [passenger], vehicles: [promoted] });
  expect(index.player(driver.id)).toBeUndefined();
  expect(index.vehicleFor(driver.id)).toBeNull();
  expect(index.vehicleFor(passenger.id)).toBe(promoted);
  index.replace(null);
  expect(index.player(passenger.id)).toBeUndefined();
  expect(index.vehicleFor(passenger.id)).toBeNull();
});
