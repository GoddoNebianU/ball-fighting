import { expect, test } from "bun:test";
import { createCrazyGamesPlatform } from "./crazygames";
import type { CrazyGamesSdk } from "./crazygamesSdk";

function fakeSdk(overrides: Partial<CrazyGamesSdk> = {}) {
  const joinListeners = new Set<(params: Record<string, string>) => void>();
  const settingsListeners = new Set<
    (settings: { disableChat?: boolean; muteAudio?: boolean }) => void
  >();
  const updates: unknown[] = [];
  const state = { leftRoom: 0, gameplayStart: 0, gameplayStop: 0 };
  const sdk: CrazyGamesSdk = {
    init: async () => undefined,
    game: {
      settings: { disableChat: true, muteAudio: false },
      isInstantMultiplayer: true,
      inviteParams: { roomId: "room_start" },
      updateRoom(input) {
        updates.push(input);
      },
      leftRoom() {
        state.leftRoom += 1;
      },
      inviteLink: (params) =>
        `https://www.crazygames.com/game/ball?invite=${params.roomId}`,
      addJoinRoomListener(listener) {
        joinListeners.add(listener);
      },
      removeJoinRoomListener(listener) {
        joinListeners.delete(listener);
      },
      addSettingsChangeListener(listener) {
        settingsListeners.add(listener);
      },
      removeSettingsChangeListener(listener) {
        settingsListeners.delete(listener);
      },
      gameplayStart() {
        state.gameplayStart += 1;
      },
      gameplayStop() {
        state.gameplayStop += 1;
      },
    },
    user: {
      isUserAccountAvailable: true,
      getUser: async () => ({ username: "CrazyPlayer" }),
    },
    ...overrides,
  };
  return { sdk, updates, state, joinListeners, settingsListeners };
}

test("init reads user, room, invite and settings then forwards platform actions", async () => {
  const { sdk, updates, state, joinListeners, settingsListeners } = fakeSdk();
  const platform = createCrazyGamesPlatform(sdk);
  expect(platform.isActive).toBe(false);
  await platform.init();
  expect(platform.isActive).toBe(true);
  expect(platform.username).toBe("CrazyPlayer");
  expect(platform.isInstantMultiplayer()).toBe(true);
  expect(platform.settings).toEqual({ disableChat: true, muteAudio: false });
  expect(platform.consumeStartupInvite()).toEqual({ roomId: "room_start" });
  expect(platform.consumeStartupInvite()).toBeNull();

  platform.updateRoom({
    roomId: "room_1",
    isJoinable: true,
    inviteParams: { roomId: "room_1" },
  });
  expect(updates).toEqual([
    { roomId: "room_1", isJoinable: true, inviteParams: { roomId: "room_1" } },
  ]);
  expect(platform.inviteLink({ roomId: "room_1" })).toBe(
    "https://www.crazygames.com/game/ball?invite=room_1",
  );
  platform.leftRoom();
  expect(state.leftRoom).toBe(1);
  platform.gameplayStart();
  platform.gameplayStop();
  expect(state).toEqual({ leftRoom: 1, gameplayStart: 1, gameplayStop: 1 });

  const joined: Record<string, string>[] = [];
  const offJoin = platform.onJoinRequest((params) => joined.push(params));
  for (const listener of joinListeners) listener({ roomId: "room_2" });
  expect(joined).toEqual([{ roomId: "room_2" }]);
  offJoin();
  for (const listener of joinListeners) listener({ roomId: "room_3" });
  expect(joined).toHaveLength(1);

  const updatesSeen: Array<{ disableChat: boolean; muteAudio: boolean }> = [];
  platform.onSettingsChange((settings) => updatesSeen.push(settings));
  for (const listener of settingsListeners)
    listener({ disableChat: false, muteAudio: true });
  expect(platform.settings).toEqual({ disableChat: false, muteAudio: true });
  expect(updatesSeen).toEqual([{ disableChat: false, muteAudio: true }]);
});

test("defers SDK module access until init resolves", async () => {
  const inner = fakeSdk();
  let initialized = false;
  const sdk: CrazyGamesSdk = {
    init: async () => {
      initialized = true;
    },
    get game() {
      if (!initialized) throw new Error("CrazySDK is not initialized yet");
      return inner.sdk.game;
    },
    get user() {
      if (!initialized) throw new Error("CrazySDK is not initialized yet");
      return inner.sdk.user;
    },
  };
  const platform = createCrazyGamesPlatform(sdk);
  await platform.init();
  expect(platform.isActive).toBe(true);
  expect(platform.username).toBe("CrazyPlayer");
  expect(platform.isInstantMultiplayer()).toBe(true);
});

test("failed init stays inactive and ignores platform calls", async () => {
  const { sdk, updates } = fakeSdk({
    init: async () => Promise.reject(new Error("blocked")),
  });
  const platform = createCrazyGamesPlatform(sdk);
  await platform.init();
  expect(platform.isActive).toBe(false);
  expect(platform.username).toBeNull();
  expect(platform.inviteLink({ roomId: "x" })).toBeNull();
  platform.updateRoom({
    roomId: "room_1",
    isJoinable: true,
    inviteParams: { roomId: "room_1" },
  });
  platform.gameplayStart();
  expect(updates).toEqual([]);
});

test("no user account or logged-out user yields guest name", async () => {
  const loggedOut = fakeSdk({
    user: { isUserAccountAvailable: true, getUser: async () => null },
  });
  const platform = createCrazyGamesPlatform(loggedOut.sdk);
  await platform.init();
  expect(platform.username).toBeNull();

  const unavailable = fakeSdk({
    user: {
      isUserAccountAvailable: false,
      getUser: async () => ({ username: "Hidden" }),
    },
  });
  const guest = createCrazyGamesPlatform(unavailable.sdk);
  await guest.init();
  expect(guest.username).toBeNull();
});
