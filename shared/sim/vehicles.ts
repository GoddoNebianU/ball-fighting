import type { VehicleKind } from "./types";
import catalog from "./vehicleCatalog.json";

export const VEHICLE_SPECS = catalog;

/** Snapshot wire order. Keep in sync with the Rust encoder. */
export const VEHICLE_KINDS: readonly VehicleKind[] = [
  "buggy",
  "tank",
  "horse",
  "heli",
];

/** Vehicle-mounted cannon fired by the tank driver. */
export const VEHICLE_WEAPON_INDEX = 7;
