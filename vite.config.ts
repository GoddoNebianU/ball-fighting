import { defineConfig, type Plugin } from "vite";
import path from "path";

const backendProxy = {
  "/ws": { target: "ws://localhost:3000", ws: true },
  "/health": { target: "http://localhost:3000" },
  "/admin/api": { target: "http://localhost:3000" },
};

// Production serves public/admin/index.html from the edge under /admin/;
// mirror that directory entry in the dev and preview servers.
function adminEntry(): Plugin {
  const serveIndex = (req: { url?: string }) => {
    if (req.url === "/admin" || req.url === "/admin/") {
      req.url = "/admin/index.html";
    }
  };
  return {
    name: "admin-entry",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        serveIndex(req);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        serveIndex(req);
        next();
      });
    },
  };
}

function crazyGamesBuild(): Plugin {
  return {
    name: "crazygames-build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        return {
          html: html.replace(/(\s(?:href|src))="\/(?!\/)/g, '$1="./'),
          tags: [
            {
              tag: "script",
              attrs: { src: "https://sdk.crazygames.com/crazygames-sdk-v3.js" },
              injectTo: "head-prepend",
            },
          ],
        };
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const crazygames = mode === "crazygames";
  return {
    base: crazygames ? "./" : "/",
    plugins: [adminEntry(), ...(crazygames ? [crazyGamesBuild()] : [])],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Keep the renderer and its math/scene primitives independently cacheable.
            groups: [
              { name: "three-core", test: /\/three\/build\/three\.core\.js$/ },
              {
                name: "three-webgl",
                test: /\/three\/build\/three\.module\.js$/,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 8080,
      open: false,
      proxy: backendProxy,
    },
    preview: {
      port: 8080,
      proxy: backendProxy,
    },
    define: {
      APP_VERSION: JSON.stringify(process.env.npm_package_version),
      "import.meta.env.VITE_PLATFORM": JSON.stringify(
        crazygames ? "crazygames" : "web",
      ),
    },
    resolve: {
      alias: {
        "@shared": path.resolve(import.meta.dirname, "shared"),
        "@": path.resolve(import.meta.dirname, "src"),
      },
    },
  };
});
