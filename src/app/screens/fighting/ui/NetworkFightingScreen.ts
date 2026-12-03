/**
 * 多人网络对战屏幕。
 * 只负责生命周期：show 时懒加载游戏并订阅，hide/reset 时彻底销毁。
 */

import { Container } from "pixi.js";
import type { DestroyOptions } from "pixi.js";

import { NetworkClient } from "../../../multiplayer/NetworkClient";
import { NetworkFightingGame } from "../network/NetworkFightingGame";

export class NetworkFightingScreen extends Container {
  public static assetBundles = ["main"];

  private readonly client = NetworkClient.getInstance();
  private game: NetworkFightingGame | null = null;
  private viewportW = 1280;
  private viewportH = 720;

  constructor() {
    super();
  }

  public prepare(): void {
    // 屏幕在 show 之前由 Navigation 调用；游戏在 show 中创建。
  }

  public async show(): Promise<void> {
    if (this.game) return;

    const game = new NetworkFightingGame(this.client);
    this.game = game;
    game.setViewport(this.viewportW, this.viewportH);
    this.addChild(game);
    game.activate();
  }

  public async hide(): Promise<void> {
    this.disposeGame();
  }

  public reset(): void {
    this.disposeGame();
  }

  public update(): void {
    this.game?.update(performance.now());
  }

  public resize(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.game?.setViewport(this.viewportW, this.viewportH);
  }

  public async pause(): Promise<void> {
    this.game?.blur();
  }

  public async resume(): Promise<void> {
    // 输入在下一帧自动恢复。
  }

  public blur(): void {
    this.game?.blur();
  }

  public focus(): void {
    // 无需额外处理。
  }

  public override destroy(options?: DestroyOptions): void {
    this.disposeGame();
    super.destroy(options);
  }

  private disposeGame(): void {
    const game = this.game;
    if (!game) return;
    this.game = null;
    if (game.parent === this) {
      this.removeChild(game);
    }
    game.dispose();
  }
}
