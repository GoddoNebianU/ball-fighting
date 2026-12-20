import type {
  GameSnapshot,
  PlayerSnapshot,
  VehicleSnapshot,
} from "@shared/sim/types";

/** Reuse lookup tables across snapshots. Never carry occupants across ticks. */
export class SnapshotIndex {
  private readonly players = new Map<string, PlayerSnapshot>();
  private readonly vehicles = new Map<string, VehicleSnapshot>();
  private current: GameSnapshot | null = null;

  get snapshot() {
    return this.current;
  }

  replace(snapshot: GameSnapshot | null): void {
    this.current = snapshot;
    this.players.clear();
    this.vehicles.clear();
    if (!snapshot) return;
    for (const player of snapshot.players) this.players.set(player.id, player);
    for (const vehicle of snapshot.vehicles) {
      if (vehicle.driverId !== null)
        this.vehicles.set(vehicle.driverId, vehicle);
      if (vehicle.passengerId !== null)
        this.vehicles.set(vehicle.passengerId, vehicle);
    }
  }

  player(id: string | null) {
    return id === null ? undefined : this.players.get(id);
  }

  vehicleFor(id: string) {
    return this.vehicles.get(id) ?? null;
  }
}
