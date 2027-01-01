import * as weapon from "@shared/sim/weapons";

// Integrated LUFS of the bundled MP3s, measured with FFmpeg ebur128.
export const TRACK_LUFS: Record<string, number> = {
  game1: -20.5,
  game2: -20.8,
  game3: -21.6,
  game4: -19.3,
  game5: -21.0,
  game6: -23.1,
  game7: -22.3,
  game8: -22.3,
  game9: -18.1,
};

type Cue = readonly [sample: string, gain: number, rate?: number];

export const EFFECTS = {
  hover: ["ui/press", 0.14],
  click: ["buttonClick", 0.26],
  countdown: ["respawning", 0.42, 1.25],
  fight: ["release", 0.56],
  wave: ["wave", 0.72],
  win: ["ui/unlock", 0.65],
  lose: ["ui/back", 0.6, 0.8],
  parry: ["spark", 0.68],
  wood: ["plantBreak", 0.85],
  thunder: ["shockBlast", 0.66],
  crash: ["boom", 0.72],
  hit: ["rockBreak", 0.66, 1.25],
  hurt: ["dullExplosion", 0.48, 1.3],
  kill: ["ui/message", 0.65],
  death: ["explosion", 0.7, 0.8],
  respawn: ["respawn", 0.7],
  pickup: ["ui/chatMessage", 0.48],
  reload: ["mineDeploy", 0.35, 0.8],
  reloadDone: ["noammo", 0.46, 1.2],
  shot: ["shootAlt", 0.52],
  melee: ["swish", 0.48],
} satisfies Record<string, Cue>;

export type SfxName = keyof typeof EFFECTS;

const WEAPON_EFFECTS: Record<number, Cue | undefined> = {
  0: ["swish", 0.32, 0.8],
  1: ["shotgun", 0.72],
  2: EFFECTS.shot,
  3: ["shootSnap", 0.44, 1.13],
  4: ["railgun", 0.74],
  5: EFFECTS.melee,
  6: ["artillery", 0.68],
  7: ["cannon", 0.75],
  8: EFFECTS.crash,
  [weapon.FIREBALL]: ["flame", 0.62, 0.8],
  [weapon.MAGIC_MISSILE]: ["blaster", 0.52],
  [weapon.FIRE_BOLT]: ["bolt", 0.46],
  [weapon.SHURIKEN]: ["swish", 0.43, 1.45],
  [weapon.SHADOW_THRUST]: ["swish", 0.54, 1.2],
  [weapon.WHIRLWIND]: ["swish", 0.56, 0.65],
  [weapon.LONG_BOW]: ["sap", 0.54],
  [weapon.FAN_BOW]: ["sap", 0.58, 0.85],
  [weapon.VAULT_BOW]: ["sap", 0.5, 1.2],
  [weapon.HEW]: ["swish", 0.62, 0.72],
  [weapon.HURL_AXE]: ["swish", 0.54, 0.86],
  [weapon.BLOOD_RITE]: ["flux", 0.52, 0.78],
  [weapon.MAUL]: ["place", 0.58, 0.72],
  [weapon.SEAL]: ["lasercharge2", 0.48],
  [weapon.OATH]: ["flux", 0.54],
  [weapon.THORN]: ["sap", 0.46, 1.4],
  [weapon.VINE]: ["swish", 0.54, 0.92],
  [weapon.BLOOM]: ["flux", 0.55, 1.24],
  [weapon.SPARK]: ["spark", 0.43, 1.3],
  [weapon.STORM_LINE]: ["bolt", 0.53, 0.88],
  [weapon.STORM_RING]: ["lasercharge2", 0.56, 0.8],
  [weapon.FIRE_WALL]: ["flame", 0.56, 0.7],
  [weapon.BURNOUT]: ["plasmaboom", 0.57],
  [weapon.BLINK]: ["swish", 0.52, 1.4],
  [weapon.RECALL]: ["swish", 0.45, 1.1],
  [weapon.DRAW]: ["sap", 0.66, 0.7],
  [weapon.SNARE]: ["mineDeploy", 0.52],
  [weapon.EXECUTE]: ["swish", 0.7, 0.58],
  [weapon.BREACH]: ["place", 0.62, 0.85],
  [weapon.PIN]: ["place", 0.56],
  [weapon.AEGIS]: ["spark", 0.56, 0.8],
  [weapon.COMMAND]: ["place", 0.57, 0.65],
  [weapon.DRAIN]: ["sap", 0.53, 0.65],
  [weapon.CHAIN]: ["spark", 0.5],
  [weapon.DISCHARGE]: ["bolt", 0.5, 0.72],
  [weapon.WINGMEN]: ["blaster", 0.36, 1.3],
  [weapon.METEOR]: ["plasmaboom", 0.72, 0.75],
};

export function cueFor(name: SfxName, weaponIndex?: number): Cue {
  if ((name === "shot" || name === "melee") && weaponIndex !== undefined)
    return WEAPON_EFFECTS[weaponIndex] ?? EFFECTS[name];
  return EFFECTS[name];
}

export const SAMPLE_NAMES = new Set(
  [...Object.values(EFFECTS), ...Object.values(WEAPON_EFFECTS)].flatMap(
    (cue) => (cue ? [cue[0]] : []),
  ),
);
