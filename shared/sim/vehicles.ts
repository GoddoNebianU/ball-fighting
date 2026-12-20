import type { VehicleKind } from "./types";

export interface VehicleSpec {
  /** Movement multiplier over walking speed. */
  readonly speed: number;
  /** Incoming damage multiplier while mounted. */
  readonly damageTaken: number;
  /** Incoming knockback multiplier while mounted. */
  readonly knockback: number;
  readonly seats: 1 | 2;
  readonly flying: boolean;
  /** Seconds of flight before a forced landing (0 for ground vehicles). */
  readonly flightSeconds: number;
  /** Seconds to refuel while unoccupied (0 for ground vehicles). */
  readonly refuelSeconds: number;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  buggy: {
    speed: 1.85,
    damageTaken: 1,
    knockback: 1,
    seats: 2,
    flying: false,
    flightSeconds: 0,
    refuelSeconds: 0,
  },
  tank: {
    speed: 1.25,
    damageTaken: 0.55,
    knockback: 0.25,
    seats: 1,
    flying: false,
    flightSeconds: 0,
    refuelSeconds: 0,
  },
  horse: {
    speed: 2.25,
    damageTaken: 1.15,
    knockback: 1.1,
    seats: 1,
    flying: false,
    flightSeconds: 0,
    refuelSeconds: 0,
  },
  heli: {
    speed: 2,
    damageTaken: 1.1,
    knockback: 0.9,
    seats: 2,
    flying: true,
    flightSeconds: 12,
    refuelSeconds: 4,
  },
};

export const VEHICLE_KINDS: readonly VehicleKind[] = [
  "buggy",
  "tank",
  "horse",
  "heli",
];

/** Vehicle-mounted cannon fired by the tank driver. */
export const VEHICLE_WEAPON_INDEX = 7;
