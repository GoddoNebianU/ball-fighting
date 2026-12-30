import type { CrazyGamesSdk, CrazyGamesSettings } from "./crazygamesSdk";
import type { PlatformAdapter, PlatformSettings } from "./types";

function readSettings(settings?: CrazyGamesSettings): PlatformSettings {
  return {
    disableChat: !!settings?.disableChat,
    muteAudio: !!settings?.muteAudio,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("CrazyGames SDK init timeout")),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function createCrazyGamesPlatform(
  sdk: CrazyGamesSdk,
  timeoutMs = 5000,
): PlatformAdapter {
  const game = sdk.game;
  const joinListeners = new Set<(params: Record<string, string>) => void>();
  const settingsListeners = new Set<(settings: PlatformSettings) => void>();
  let active = false;
  let initialized = false;
  let username: string | null = null;
  let settings: PlatformSettings = readSettings();
  let instantMultiplayer = false;
  let startupInvite: Record<string, string> | null = null;

  const handleJoin = (params: Record<string, string>) => {
    const copy = { ...(params ?? {}) };
    for (const listener of [...joinListeners]) {
      try {
        listener(copy);
      } catch (error) {
        console.warn("[platform] join room listener failed", error);
      }
    }
  };

  return {
    get isActive() {
      return active;
    },
    get username() {
      return username;
    },
    get settings() {
      return settings;
    },
    async init() {
      if (initialized) return;
      initialized = true;
      try {
        await withTimeout(sdk.init(), timeoutMs);
      } catch (error) {
        console.warn("[platform] CrazyGames SDK unavailable", error);
        return;
      }
      active = true;
      try {
        instantMultiplayer = !!game.isInstantMultiplayer;
        const invite = game.inviteParams;
        startupInvite = invite ? { ...invite } : null;
        settings = readSettings(game.settings);
        game.addSettingsChangeListener?.((next) => {
          settings = readSettings(next);
          for (const listener of [...settingsListeners]) listener(settings);
        });
        game.addJoinRoomListener?.(handleJoin);
      } catch (error) {
        console.warn("[platform] CrazyGames game module unavailable", error);
      }
      try {
        if (sdk.user?.isUserAccountAvailable && sdk.user.getUser) {
          const user = await withTimeout(sdk.user.getUser(), timeoutMs);
          username = user?.username?.trim() || null;
        }
      } catch (error) {
        console.warn("[platform] CrazyGames user unavailable", error);
      }
    },
    isInstantMultiplayer() {
      return active && instantMultiplayer;
    },
    consumeStartupInvite() {
      const invite = startupInvite;
      startupInvite = null;
      return invite;
    },
    onJoinRequest(listener) {
      joinListeners.add(listener);
      return () => joinListeners.delete(listener);
    },
    updateRoom(state) {
      if (!active) return;
      try {
        game.updateRoom?.(state);
      } catch (error) {
        console.warn("[platform] updateRoom failed", error);
      }
    },
    leftRoom() {
      if (!active) return;
      try {
        game.leftRoom?.();
      } catch (error) {
        console.warn("[platform] leftRoom failed", error);
      }
    },
    inviteLink(params) {
      if (!active || !game.inviteLink) return null;
      try {
        return game.inviteLink(params);
      } catch (error) {
        console.warn("[platform] inviteLink failed", error);
        return null;
      }
    },
    onSettingsChange(listener) {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    },
    gameplayStart() {
      if (!active) return;
      try {
        game.gameplayStart?.();
      } catch {
        /* best effort */
      }
    },
    gameplayStop() {
      if (!active) return;
      try {
        game.gameplayStop?.();
      } catch {
        /* best effort */
      }
    },
  };
}
