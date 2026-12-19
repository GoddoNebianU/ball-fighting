import type {
  ApplicationOptions,
  DestroyOptions,
  RendererDestroyOptions,
} from "pixi.js";
import { Application, extensions, ResizePlugin } from "pixi.js";
import "pixi.js/app";
// The DOM lobby loads before the battle chunk. Register render pipes before
// creating the renderer, even when production splits the game into chunks.
import "pixi.js/graphics";
import "pixi.js/text";
import "pixi.js/events";

import { CreationNavigationPlugin } from "./navigation/NavigationPlugin";
import { CreationResizePlugin } from "./resize/ResizePlugin";
import { getResolution } from "./utils/getResolution";

extensions.remove(ResizePlugin);
extensions.add(CreationResizePlugin);
extensions.add(CreationNavigationPlugin);

/**
 * Minimal PixiJS application wrapper.
 *
 * Everything the game draws is procedural, so the engine deliberately has no
 * asset bundle, audio or manifest layer. Screens are plain containers managed
 * by the navigation plugin.
 */
export class CreationEngine extends Application {
  public async init(opts: Partial<ApplicationOptions>): Promise<void> {
    opts.resizeTo ??= window;
    opts.resolution ??= getResolution();
    opts.background ??= "#f3e6c9";

    await super.init(opts);

    document.getElementById("pixi-container")!.appendChild(this.canvas);
    document.addEventListener("visibilitychange", this.visibilityChange);
  }

  public override destroy(
    rendererDestroyOptions: RendererDestroyOptions = false,
    options: DestroyOptions = false,
  ): void {
    document.removeEventListener("visibilitychange", this.visibilityChange);
    super.destroy(rendererDestroyOptions, options);
  }

  protected visibilityChange = (): void => {
    if (document.hidden) {
      this.navigation.blur();
    } else {
      this.navigation.focus();
    }
  };
}
