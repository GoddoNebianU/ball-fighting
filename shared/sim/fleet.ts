import catalog from "./rigCatalog.json";
export type RigId = keyof typeof catalog;

// Binary order matches Rig in sim/types/vehicles.rs.
const wireOrder: RigId[] = [
  "rigHammer",
  "rigMortar",
  "rigRail",
  "rigFlame",
  "rigSaw",
  "rigShield",
];
export const FLEET = wireOrder.map((id) => ({
  id,
  vehicle: "buggy" as const,
  ...catalog[id],
}));
