import { isCrazyGamesBuild } from "./config";
import { createCrazyGamesPlatform } from "./crazygames";
import { createNoopPlatform } from "./noop";
import type { PlatformAdapter } from "./types";

let instance: PlatformAdapter = createNoopPlatform();

export function platform(): PlatformAdapter {
  return instance;
}

export async function initPlatform(): Promise<PlatformAdapter> {
  if (
    isCrazyGamesBuild() &&
    typeof window !== "undefined" &&
    window.CrazyGames?.SDK
  ) {
    try {
      const crazyGames = createCrazyGamesPlatform(window.CrazyGames.SDK);
      await crazyGames.init();
      if (crazyGames.isActive) instance = crazyGames;
    } catch (error) {
      console.warn("[platform] CrazyGames init failed", error);
    }
  }
  return instance;
}
