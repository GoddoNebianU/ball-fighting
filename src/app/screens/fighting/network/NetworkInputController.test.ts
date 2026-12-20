import { expect, test } from "bun:test";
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
