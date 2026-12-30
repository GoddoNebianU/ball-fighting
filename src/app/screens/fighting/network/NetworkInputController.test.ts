import { expect, spyOn, test } from "bun:test";
import { NetworkInputController } from "./NetworkInputController";
const frame = (input: NetworkInputController) =>
  input.update(1 / 60, { x: 0, y: 0 }, { x: 0, y: 0, scale: 1 }, "playing");

test("grenade release holds the chosen landing vector across input packets", () => {
  const input = new NetworkInputController(() => {});
  input.setWeaponIndex(6);
  input.setTouchAim(1.2);
  input.setThrow(0.5, false);
  expect(frame(input).attack).toBe(false);
  expect(input.throwPreview).toBe(400);
  input.setThrow(0.5, true);
  input.setTouchAim(2);
  expect(frame(input)).toMatchObject({
    aim: 1.2,
    throwRange: 400,
    attack: true,
  });
  input.setSuspended(true);
  input.setSuspended(false);
  expect(frame(input).attack).toBe(false);
});
test("cancel and switching to the tank do not fire a pending throw", () => {
  const input = new NetworkInputController(() => {});
  input.setWeaponIndex(6);
  input.setTouchAim(0);
  input.setThrow(0.9, false);
  input.setThrow(0, false);
  expect(frame(input).attack).toBe(false);
  input.setThrow(0.9, true);
  input.setMountedWeapon(true);
  expect(frame(input).attack).toBe(false);
  input.setThrow(0.7, false);
  expect(frame(input).attack).toBe(false);
  input.setThrow(0.7, true);
  expect(frame(input).attack).toBe(true);
});
test("touch sniper holds fire until release and preserves the resolved pitch", () => {
  const input = new NetworkInputController(() => {});
  input.setWeaponIndex(4);
  input.setTouchAim(0.1);
  input.resolveAim = (angle) => ({
    aim: angle + 0.02,
    slope: 0.35,
    distance: 500,
    locked: true,
  });
  input.setThrow(0.7, false);
  expect(frame(input).attack).toBe(false);
  input.setThrow(0.7, true);
  const shot = frame(input);
  expect(shot.attack).toBe(true);
  expect(shot.aim).toBeCloseTo(0.12);
  expect(shot.slope).toBe(0.35);
  input.setTouchAim(0.5);
  expect(frame(input).aim).toBe(shot.aim);
  input.setWeaponIndex(2);
  expect(frame(input).attack).toBe(false);
});

test("staff slots select spells, release fireball and ignore gun keys", () => {
  const input = new NetworkInputController(() => {});
  input.setCharacter(4);
  input.setTouchAim(0.4);
  input.setThrow(0.5, false);
  expect(frame(input)).toMatchObject({ weaponIndex: 9, attack: false });
  input.setThrow(0.5, true);
  expect(frame(input)).toMatchObject({
    weaponIndex: 9,
    attack: true,
    throwRange: 380,
  });
  input.setWeaponIndex(2);
  expect(frame(input)).toMatchObject({ weaponIndex: 10, attack: false });
  input.setTouchAttack(true);
  expect(frame(input)).toMatchObject({ weaponIndex: 10, attack: true });
  input.setWeaponIndex(3);
  input.setWeaponIndex(5);
  expect(frame(input).weaponIndex).toBe(31);
  input.setCharacter(0);
  expect(frame(input).weaponIndex).toBe(2);
});

test("a slow render frame delivers a staff release once and respects cancellation", () => {
  const clock = spyOn(performance, "now").mockReturnValue(1000);
  try {
    const input = new NetworkInputController(() => {});
    input.setCharacter(4);
    input.setTouchAim(0);
    input.setThrow(0.5, true);
    clock.mockReturnValue(1200);
    expect(frame(input).attack).toBe(true);
    expect(frame(input).attack).toBe(false);
    input.setThrow(0.5, true);
    input.setWeaponIndex(3);
    expect(frame(input).attack).toBe(false);
    input.setTouchAttack(true);
    input.setTouchAttack(false);
    clock.mockReturnValue(1400);
    expect(frame(input).attack).toBe(true);
    expect(frame(input).attack).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

test("ninja uses five unique slots and restores the selected weapon", () => {
  const input = new NetworkInputController(() => {});
  input.setCharacter(5, 14);
  expect(frame(input).weaponIndex).toBe(14);
  for (const slot of [1, 2, 3, 6]) {
    input.setWeaponIndex(slot);
    expect(frame(input).weaponIndex).toBe(slot === 6 ? 14 : slot + 11);
  }
  input.setCharacter(4);
  expect(frame(input).weaponIndex).toBe(9);
  input.setCharacter(0);
  expect(frame(input).weaponIndex).toBe(2);
});

test("respawn selection is sent before the next frame, without firing", () => {
  const choices: (number | undefined)[] = [];
  const input = new NetworkInputController((_, packet) => {
    expect(packet.attack).toBe(false);
    choices.push(packet.respawnSkin);
  });
  input.chooseRespawnCharacter(5);
  expect(choices).toEqual([]);
  input.setRespawning(true);
  input.chooseRespawnCharacter(0);
  input.chooseRespawnCharacter(8);
  expect(choices).toEqual([0, 8]);
  input.setCharacter(8, 21);
  input.setRespawning(false);
  expect(frame(input)).toMatchObject({ weaponIndex: 21, attack: false });
  expect(choices.at(-1)).toBeUndefined();
});

test("touch placements carry the intended distance and charging is cancellable", () => {
  const input = new NetworkInputController(() => {});
  input.setTouchAim(0.6);
  for (const [skin, weapon, range] of [
    [4, 45, 540],
    [9, 40, 460],
    [4, 30, 420],
    [6, 35, 235],
    [10, 29, 182],
  ]) {
    input.setCharacter(skin, weapon);
    input.setThrow(0.5, false);
    expect(frame(input).attack).toBe(false);
    input.setThrow(0.5, true);
    expect(frame(input)).toMatchObject({
      attack: true,
      throwRange: range / 2,
      weaponIndex: weapon,
    });
  }
  for (const [skin, weapon] of [
    [6, 34],
    [7, 18],
    [8, 39],
  ]) {
    input.setCharacter(skin, weapon);
    input.setThrow(0.7, false);
    expect(frame(input)).toMatchObject({ attack: false, touchDraw: true });
    input.setThrow(0, false);
    expect(frame(input)).toMatchObject({ attack: false, touchDraw: false });
  }
});
