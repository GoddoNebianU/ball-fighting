import type { PlayerSnapshot, Vec2 } from "@shared/sim/types";
import { ARENA } from "@shared/sim/config";
import { VEHICLE_WEAPON_INDEX } from "@shared/sim/vehicles";
import { FIRE_WALL, SEAL, getWeapon } from "@shared/sim/weapons";
import { gameAudio } from "../../../audio/gameAudio";
import { effectPoint } from "./combatFeedback";
import type { NetworkEffects } from "./NetworkEffects";
export class LocalFeedback {
  lastLocalShotPreviewAt = 0;
  lastAttackInput = false;
  private wasReloading = false;
  constructor(
    private readonly effectLayer: Pick<NetworkEffects, "spawnMuzzleFlash">,
    private readonly applyShake: (intensity: number, duration: number) => void,
  ) {}
  reset() {
    this.lastLocalShotPreviewAt = 0;
    this.lastAttackInput = false;
    this.wasReloading = false;
  }
  reload(localSnapshot: PlayerSnapshot) {
    const reloading = localSnapshot.reloading && !localSnapshot.isDead;
    if (reloading && !this.wasReloading) gameAudio.play("reload");
    if (!reloading && this.wasReloading) gameAudio.play("reloadDone");
    this.wasReloading = reloading;
  }
  preview(
    position: Vec2,
    yaw: number,
    hasEquipment: boolean,
    input: { attack: boolean; block: boolean; aim: number },
    localSnapshot: PlayerSnapshot,
    now: number,
  ): void {
    const driver = localSnapshot.vehicleSeat === "driver";
    if (driver && hasEquipment) return;
    const kind = localSnapshot.vehicleKind;
    const tankDriver = driver && kind === "tank";
    const weapon = getWeapon(
      tankDriver ? VEHICLE_WEAPON_INDEX : localSnapshot.weaponIndex,
    );
    if (weapon.index >= FIRE_WALL || weapon.index === SEAL) return;
    const hasAmmo =
      weapon.vehicleOnly ||
      localSnapshot.ammo === -1 ||
      (!weapon.manaCost && !Number.isFinite(weapon.maxAmmo)) ||
      localSnapshot.ammo >= (weapon.manaCost ?? 1);
    const canFire =
      input.attack &&
      !input.block &&
      (tankDriver || !localSnapshot.reloading) &&
      hasAmmo;
    const rising = input.attack && !this.lastAttackInput;
    const cooldown =
      weapon.cooldownMs *
      (tankDriver
        ? 1
        : (localSnapshot.buff === "haste" ? 0.75 : 1) *
          (localSnapshot.frenzy ? 0.6 : 1));
    const repeat = now - this.lastLocalShotPreviewAt >= cooldown;
    const ready = now - this.lastLocalShotPreviewAt >= cooldown * 0.9;

    if (canFire && ready && (rising || repeat)) {
      const offset =
        weapon.kind === "melee"
          ? 0
          : tankDriver
            ? ARENA.playerRadius + 43
            : ARENA.playerRadius + 8;
      const muzzleX = position.x + Math.cos(input.aim) * offset;
      const muzzleY = position.y + Math.sin(input.aim) * offset;
      this.effectLayer.spawnMuzzleFlash(
        ...effectPoint(yaw, muzzleX, muzzleY, localSnapshot.z + 32),
        input.aim,
        weapon.index,
      );
      gameAudio.play(weapon.kind === "melee" ? "melee" : "shot", {
        weaponIndex: weapon.index,
        volume: 0.7,
      });
      if (weapon.index === 4 || weapon.index === 7) this.applyShake(4, 0.2);
      else if (weapon.index === 1) this.applyShake(2, 0.12);
      this.lastLocalShotPreviewAt = now;
    }
    this.lastAttackInput = input.attack;
  }
}
