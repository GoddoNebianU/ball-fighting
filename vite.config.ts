import { defineConfig } from "vite";
import path from "path";

import { assetpackPlugin } from "./scripts/assetpack-vite-plugin.ts";

const backendProxy = {
  "/ws": { target: "ws://localhost:3000", ws: true },
  "/health": { target: "http://localhost:3000" },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [assetpackPlugin()],
  server: {
    port: 8080,
    open: true,
    proxy: backendProxy,
  },
  preview: {
    port: 8080,
    proxy: backendProxy,
  },
  define: {
    APP_VERSION: JSON.stringify(process.env.npm_package_version),
  },
  resolve: {
    alias: {
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
});
