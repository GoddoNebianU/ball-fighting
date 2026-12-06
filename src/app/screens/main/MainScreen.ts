import { FancyButton } from "@pixi/ui";
import type { Ticker } from "pixi.js";
import { Container } from "pixi.js";

import { engine } from "../../getEngine";
import { PausePopup } from "../../popups/PausePopup";
import { SettingsPopup } from "../../popups/SettingsPopup";
import { Button } from "../../ui/Button";

import { FightingScreen } from "../fighting";
import { LobbyScreen } from "../lobby/LobbyScreen";

/** The screen that holds the app */
export class MainScreen extends Container {
  /** Assets bundles required by this screen */
  public static assetBundles = ["main"];

  public mainContainer: Container;
  private pauseButton: FancyButton;
  private settingsButton: FancyButton;
  private fightingButton: Button;
  private multiplayerButton: Button;
  private paused = false;

  constructor() {
    super();

    this.mainContainer = new Container();
    this.addChild(this.mainContainer);

    const buttonAnimations = {
      hover: {
        props: {
          scale: { x: 1.1, y: 1.1 },
        },
        duration: 100,
      },
      pressed: {
        props: {
          scale: { x: 0.9, y: 0.9 },
        },
        duration: 100,
      },
    };
    this.pauseButton = new FancyButton({
      defaultView: "icon-pause.png",
      anchor: 0.5,
      animations: buttonAnimations,
    });
    this.pauseButton.onPress.connect(() =>
      engine().navigation.presentPopup(PausePopup),
    );
    this.addChild(this.pauseButton);

    this.settingsButton = new FancyButton({
      defaultView: "icon-settings.png",
      anchor: 0.5,
      animations: buttonAnimations,
    });
    this.settingsButton.onPress.connect(() =>
      engine().navigation.presentPopup(SettingsPopup),
    );
    this.addChild(this.settingsButton);

    this.fightingButton = new Button({
      text: "FIGHT!",
      width: 200,
      height: 80,
    });
    this.fightingButton.onPress.connect(() => this.startFightingGame());
    this.addChild(this.fightingButton);

    this.multiplayerButton = new Button({
      text: "多人对战",
      width: 200,
      height: 80,
    });
    this.multiplayerButton.onPress.connect(() => this.startMultiplayer());
    this.addChild(this.multiplayerButton);
  }

  /** Prepare the screen just before showing */
  public prepare() {}

  /** Update the screen */
  public update(_time: Ticker) {
    if (this.paused) return;
  }

  /** Pause gameplay - automatically fired when a popup is presented */
  public async pause() {
    this.mainContainer.interactiveChildren = false;
    this.paused = true;
  }

  /** Resume gameplay */
  public async resume() {
    this.mainContainer.interactiveChildren = true;
    this.paused = false;
  }

  /** Fully reset */
  public reset() {}

  /** Resize the screen, fired whenever window size changes */
  public resize(width: number, height: number) {
    const centerX = width * 0.5;
    const centerY = height * 0.5;

    this.mainContainer.x = centerX;
    this.mainContainer.y = centerY;
    this.pauseButton.x = 30;
    this.pauseButton.y = 30;
    this.settingsButton.x = width - 30;
    this.settingsButton.y = 30;

    if (width < 560) {
      this.fightingButton.x = centerX;
      this.fightingButton.y = centerY - 52;
      this.multiplayerButton.x = centerX;
      this.multiplayerButton.y = centerY + 52;
    } else {
      this.fightingButton.x = width / 2 - 100;
      this.fightingButton.y = height / 2;
      this.multiplayerButton.x = width / 2 + 100;
      this.multiplayerButton.y = height / 2;
    }
  }

  /** Show screen with animations */
  public async show(): Promise<void> {
    engine().audio.bgm.play("main/sounds/bgm-main.mp3", { volume: 0.5 });

    // 不再自动进入格斗游戏，显示主菜单
  }

  /** Hide screen with animations */
  public async hide() {}

  /** Auto pause the app when window go out of focus */
  public blur() {
    if (!engine().navigation.currentPopup) {
      engine().navigation.presentPopup(PausePopup);
    }
  }

  /** Start the fighting game */
  private startFightingGame() {
    engine().navigation.showScreen(FightingScreen);
  }

  /** Start multiplayer mode */
  private startMultiplayer() {
    engine().navigation.showScreen(LobbyScreen);
  }
}
