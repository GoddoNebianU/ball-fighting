import type { Ticker } from "pixi.js";
import { BigPool, Container } from "pixi.js";

import type { CreationEngine } from "../engine";

/** Interface for app screens */
interface AppScreen extends Container {
  show?(): Promise<void>;
  hide?(): Promise<void>;
  pause?(): Promise<void>;
  resume?(): Promise<void>;
  prepare?(): void;
  reset?(): void;
  update?(time: Ticker): void;
  resize?(width: number, height: number): void;
  blur?(): void;
  focus?(): void;
}

interface AppScreenConstructor {
  new (): AppScreen;
}

export class Navigation {
  public app!: CreationEngine;
  public container = new Container();
  public width = 0;
  public height = 0;
  public currentScreen?: AppScreen;

  public init(app: CreationEngine) {
    this.app = app;
  }

  private async addAndShowScreen(screen: AppScreen): Promise<void> {
    if (!this.container.parent) this.app.stage.addChild(this.container);
    this.container.addChild(screen);

    screen.prepare?.();
    screen.resize?.(this.width, this.height);
    if (screen.update) this.app.ticker.add(screen.update, screen);

    if (screen.show) {
      screen.interactiveChildren = false;
      await screen.show();
      screen.interactiveChildren = true;
    }
  }

  private async hideAndRemoveScreen(screen: AppScreen): Promise<void> {
    screen.interactiveChildren = false;
    await screen.hide?.();
    if (screen.update) this.app.ticker.remove(screen.update, screen);
    screen.parent?.removeChild(screen);
    screen.reset?.();
  }

  /** Hide the current screen and present a new one. */
  public async showScreen(ctor: AppScreenConstructor): Promise<void> {
    if (this.currentScreen) this.currentScreen.interactiveChildren = false;
    if (this.currentScreen) await this.hideAndRemoveScreen(this.currentScreen);

    this.currentScreen = BigPool.get(ctor);
    await this.addAndShowScreen(this.currentScreen);
  }

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.currentScreen?.resize?.(width, height);
  }

  public blur(): void {
    this.currentScreen?.blur?.();
  }

  public focus(): void {
    this.currentScreen?.focus?.();
  }
}
