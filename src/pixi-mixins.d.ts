import type { Navigation } from "./engine/navigation/navigation";
import type {
  CreationResizePluginOptions,
  DeepRequired,
} from "./engine/resize/ResizePlugin";

declare global {
  namespace PixiMixins {
    interface Application extends DeepRequired<CreationResizePluginOptions> {
      navigation: Navigation;
    }
    interface ApplicationOptions extends CreationResizePluginOptions {}
  }
}

export {};
