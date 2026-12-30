// Discriminants are one-based on the wire. Keep in sync with types/environment.rs.
export const MONSTER_KINDS = [
  "pallmoth",
  "splitjaw",
  "knell",
  "widow",
  "dredger",
  "bonecrab",
  "lantern",
  "lamprey",
  "puffcap",
  "hydra",
  "zombie",
  "grove",
] as const;
export type MonsterKind = (typeof MONSTER_KINDS)[number];
export type WildKind = Exclude<MonsterKind, "zombie" | "grove">;
export const WILD_MOVES = [
  "volley",
  "charge",
  "rush",
  "weave",
  "wire",
  "gaze",
  "siphon",
  "drain",
  "hook",
  "cleave",
  "sow",
  "cloud",
  "toll",
  "echo",
  "maul",
  "exposed",
] as const;
export const CAMPS = [
  ["pallmoth", "widow", "lantern", "puffcap"],
  ["splitjaw", "dredger", "bonecrab", "lamprey"],
  ["knell", "hydra"],
] as const satisfies readonly (readonly WildKind[])[];
export function campType(kind: MonsterKind) {
  return CAMPS.findIndex((camp) => camp.some((k) => k === kind));
}
export function wildRadius(kind: MonsterKind) {
  switch (kind) {
    case "knell":
    case "hydra":
      return 76;
    case "bonecrab":
    case "splitjaw":
      return 38;
    case "grove":
    case "zombie":
      return 25;
    default:
      return 31;
  }
}
export const CAMP_RESPAWN = 22,
  ELITE_RESPAWN = 23;
