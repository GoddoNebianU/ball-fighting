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
  input.setTankDriver(true);
  expect(frame(input).attack).toBe(false);
  input.setTouchAttack(true);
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
  input.setMage(true);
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
  expect(frame(input).weaponIndex).toBe(11);
  input.setMage(false);
  expect(frame(input).weaponIndex).toBe(2);
});

test("a slow render frame delivers a staff release once and respects cancellation", () => {
  const clock = spyOn(performance, "now").mockReturnValue(1000);
  try {
    const input = new NetworkInputController(() => {});
    input.setMage(true);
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
