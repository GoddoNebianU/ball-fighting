import { storage } from "../../engine/utils/storage";
import { gameAudio } from "../audio/gameAudio";

const KEY_VOLUME_SFX = "volume-sfx";

/** Persistent user settings. */
class UserSettings {
  public init(): void {
    gameAudio.setVolume(this.getSfxVolume());
  }

  public getSkin(): number {
    const skin = storage.getNumber("bf_skin") ?? 0;
    return Number.isInteger(skin) && skin >= 0 && skin <= 3 ? skin : 0;
  }
  public setSkin(value: number): void {
    storage.setNumber("bf_skin", value);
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
