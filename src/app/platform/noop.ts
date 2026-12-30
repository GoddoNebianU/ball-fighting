import type { PlatformAdapter, PlatformSettings } from "./types";

const settings: PlatformSettings = { disableChat: false, muteAudio: false };

export function createNoopPlatform(): PlatformAdapter {
  return {
    isActive: false,
    async init() {},
    username: null,
    settings,
    isInstantMultiplayer: () => false,
    consumeStartupInvite: () => null,
    onJoinRequest: () => () => undefined,
    updateRoom: () => undefined,
    leftRoom: () => undefined,
    inviteLink: () => null,
    onSettingsChange: () => () => undefined,
    gameplayStart: () => undefined,
    gameplayStop: () => undefined,
  };
}
