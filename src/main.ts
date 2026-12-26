import { sampleRefreshRate } from "./engine/utils/refreshRate";
import { getResolution } from "./engine/utils/getResolution";
import { installTheme } from "./app/ui/theme";
import { setEngine } from "./app/getEngine";
import { applyDomTranslations, i18n } from "./app/i18n";
import { isTouchDevice } from "./app/utils/device";
import { LobbyScreen } from "./app/screens/lobby/LobbyScreen";
import { userSettings } from "./app/utils/userSettings";
import { mountFullscreenButton } from "./app/ui/FullscreenButton";
import { gameAudio } from "./app/audio/gameAudio";
import { CreationEngine } from "./engine/engine";

installTheme();
sampleRefreshRate();
const engine = new CreationEngine();
setEngine(engine);

i18n.onLanguageChange(() => applyDomTranslations());
applyDomTranslations();

(async () => {
  const touchDevice = isTouchDevice();
  await engine.init({
    background: 0x000000,
    backgroundAlpha: 0,
    resolution: touchDevice ? getResolution(1.5) : undefined,
    resizeOptions: touchDevice
      ? { minWidth: 320, minHeight: 320, letterbox: false }
      : { minWidth: 1024, minHeight: 576, letterbox: false },
  });

  userSettings.init();
  gameAudio.installUnlockHandlers();

  if (touchDevice) {
    mountFullscreenButton();
  }

  await engine.navigation.showScreen(LobbyScreen);
})();
