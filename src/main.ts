import { setEngine } from "./app/getEngine";
import { isTouchDevice } from "./app/utils/device";
import { LoadScreen } from "./app/screens/LoadScreen";
import { LobbyScreen } from "./app/screens/lobby/LobbyScreen";
import { userSettings } from "./app/utils/userSettings";
import { mountFullscreenButton } from "./app/ui/FullscreenButton";
import { CreationEngine } from "./engine/engine";

/**
 * Importing these modules will automatically register there plugins with the engine.
 */
import "@pixi/sound";
import "pixi.js/sprite-nine-slice";
// import "@esotericsoftware/spine-pixi-v8";

// Create a new creation engine instance
const engine = new CreationEngine();
setEngine(engine);

(async () => {
  // 移动端直接以 CSS 像素作为逻辑分辨率，避免把 1024x576 放大到高 DPR 屏幕上；
  // 桌面端保持原有的最小分辨率，保证视野一致。
  const touchDevice = isTouchDevice();
  await engine.init({
    background: "#1E1E1E",
    resolution: touchDevice
      ? Math.min(2, Math.max(1, window.devicePixelRatio || 1))
      : undefined,
    resizeOptions: touchDevice
      ? { minWidth: 320, minHeight: 320, letterbox: false }
      : { minWidth: 1024, minHeight: 576, letterbox: false },
  });

  // Initialize the user settings
  userSettings.init();

  // 手机/平板提供全屏开关
  if (touchDevice) {
    mountFullscreenButton();
  }

  // Show the load screen
  await engine.navigation.showScreen(LoadScreen);
  // The multiplayer lobby is the default landing screen
  await engine.navigation.showScreen(LobbyScreen);
})();
