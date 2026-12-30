import { FIRE_MAGE, TEMPEST } from "@shared/sim/weapons";
import { storage } from "../../engine/utils/storage";
import { gameAudio } from "../audio/gameAudio";

const KEY_VOLUME_SFX = "volume-sfx";

/** Persistent user settings. */
class UserSettings {
  public showMinimap = true;
  public setMinimap(visible: boolean): void {
    this.showMinimap = visible;
    storage.setNumber("bf_minimap", Number(visible));
  }
  public init(): void {
    this.showMinimap = storage.getNumber("bf_minimap") !== 0;
    gameAudio.setVolume(this.getSfxVolume());
    gameAudio.setMusicVolume(this.getMusicVolume());
  }

  public setPlatformMuted(muted: boolean): void {
    gameAudio.setMuted(muted);
  }

  public getSkin(): number {
    const skin = storage.getNumber("bf_skin") ?? 0;
    return Number.isInteger(skin) && skin >= FIRE_MAGE && skin <= TEMPEST
      ? skin
      : 0;
  }
  public setSkin(value: number): void {
    storage.setNumber("bf_skin", value);
  }
  public getMusicVolume(): number {
    return storage.getNumber("volume-music") ?? 0.56;
  }
  public setMusicVolume(value: number): void {
    const level = Math.max(0, Math.min(1, value));
    gameAudio.setMusicVolume(level);
    storage.setNumber("volume-music", level);
  }
  public getSfxVolume(): number {
    return storage.getNumber(KEY_VOLUME_SFX) ?? 0.7;
  }

  public setSfxVolume(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    gameAudio.setVolume(clamped);
    storage.setNumber(KEY_VOLUME_SFX, clamped);
  }
}

export const userSettings = new UserSettings();
