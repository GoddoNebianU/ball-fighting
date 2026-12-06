import { storage } from "../../engine/utils/storage";
import { gameAudio } from "../audio/gameAudio";

const KEY_VOLUME_SFX = "volume-sfx";

/** Persistent user settings. */
class UserSettings {
  public init(): void {
    gameAudio.setVolume(this.getSfxVolume());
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
