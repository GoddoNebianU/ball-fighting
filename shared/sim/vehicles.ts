import type { VehicleKind } from "./types";

export interface VehicleSpec {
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

  /** Collision radius used for obstacles, arena bounds and body contact. */
  readonly bodyRadius: number;
  /** Maximum forward speed in world units per second. */
  readonly maxForwardSpeed: number;
  /** Maximum reverse speed magnitude in world units per second. */
  readonly maxReverseSpeed: number;
  /** Forward acceleration in units per second squared. */
  readonly forwardAccel: number;
  /** Reverse acceleration in units per second squared. */
  readonly reverseAccel: number;
  /** Deceleration when braking against the current direction of travel. */
  readonly brakeDecel: number;
  /** Deceleration when coasting without throttle. */
  readonly coastDecel: number;
  /** Maximum yaw rate in radians per second. */
  readonly maxTurnRate: number;
  /** Angular acceleration/deceleration in radians per second squared. */
  readonly turnAccel: number;
  /** Speed at which full steering authority is reached (0 = always full). */
  readonly minTurnSpeed: number;
  /** Steering authority at a standstill as a fraction of maxTurnRate. */
  readonly minSteerFactor: number;
  /** Minimum absolute speed for ramming enemies. */
  readonly ramMinSpeed: number;
  /** Knockback impulse applied to a rammed target. */
  readonly ramKnockback: number;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  buggy: {
    damageTaken: 1,
    knockback: 1,
    seats: 2,
    flying: false,
    flightSeconds: 0,
    refuelSeconds: 0,
    bodyRadius: 28,
    maxForwardSpeed: 490.0,
    maxReverseSpeed: 190,
    forwardAccel: 680,
    reverseAccel: 460,
    brakeDecel: 980,
    coastDecel: 240,
    maxTurnRate: 3,
    turnAccel: 16,
    minTurnSpeed: 100,
    minSteerFactor: 0.35,
    ramMinSpeed: 110,
    ramKnockback: 2400,
  },
  tank: {
    damageTaken: 0.55,
    knockback: 0.25,
    seats: 1,
    flying: false,
    flightSeconds: 0,
    refuelSeconds: 0,
    bodyRadius: 38,
    maxForwardSpeed: 285.0,
    maxReverseSpeed: 150,
    forwardAccel: 300,
    reverseAccel: 220,
    brakeDecel: 480,
    coastDecel: 110,
    maxTurnRate: 1.15,
    turnAccel: 2.6,
    minTurnSpeed: 140,
    minSteerFactor: 0.45,
    ramMinSpeed: 80,
    ramKnockback: 3000,
  },
  horse: {
    damageTaken: 1.15,
    knockback: 1.1,
    seats: 1,
    flying: false,
    flightSeconds: 0,
    refuelSeconds: 0,
    bodyRadius: 26,
    maxForwardSpeed: 450.0,
    maxReverseSpeed: 220,
    forwardAccel: 920,
    reverseAccel: 620,
    brakeDecel: 1150,
    coastDecel: 320,
    maxTurnRate: 3.6,
    turnAccel: 22,
    minTurnSpeed: 80,
    minSteerFactor: 0.55,
    ramMinSpeed: 130,
    ramKnockback: 2200,
  },
  heli: {
    damageTaken: 1.1,
    knockback: 0.9,
    seats: 2,
    flying: true,
    flightSeconds: 12,
    refuelSeconds: 4,
    bodyRadius: 32,
    maxForwardSpeed: 540,
    maxReverseSpeed: 240,
    forwardAccel: 820,
    reverseAccel: 640,
    brakeDecel: 900,
    coastDecel: 180,
    maxTurnRate: 2.6,
    turnAccel: 11,
    minTurnSpeed: 0,
    minSteerFactor: 1,
    ramMinSpeed: 100,
    ramKnockback: 1800,
  },
};

/** Snapshot wire order. Keep in sync with the Rust encoder. */
export const VEHICLE_KINDS: readonly VehicleKind[] = [
  "buggy",
  "tank",
  "horse",
  "heli",
];

/** Vehicle-mounted cannon fired by the tank driver. */
export const VEHICLE_WEAPON_INDEX = 7;
