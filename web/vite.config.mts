import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { readdirSync } from "node:fs";
import { resolve } from "path";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import { hookCanvasSource } from "./src/components/DrawingSheet/gzreader/canvasHook";
import tailwindcss from "@tailwindcss/vite";
import { serviceWorker } from "./vite/service-worker";

let devProxyServer = "http://localhost:8081";
if (process.env.DEV_PROXY_SERVER && process.env.DEV_PROXY_SERVER.length > 0) {
  console.log("Use devProxyServer from environment: ", process.env.DEV_PROXY_SERVER);
  devProxyServer = process.env.DEV_PROXY_SERVER;
}

/**
 * Lets the drawing engine's pen strokes be drawn by the fork (GZreader's writing tools, see
 * `src/components/DrawingSheet/gzreader`). The build stops if the engine no longer has the
 * place this reaches, so an engine update can't quietly lose them.
 */
const canvasFreedrawHook = (): Plugin => ({
  name: "memos-canvas-freedraw-hook",
  enforce: "pre",
  transform(code, id) {
    if (!/[\\/]@usememos[\\/]canvas[\\/]dist[\\/]index\.js(\?|$)/.test(id)) return null;
    const hooked = hookCanvasSource(code);
    if (hooked === null) this.error("@usememos/canvas no longer fills pen strokes where the GZreader hook expects (gzreader/canvasHook.ts)");
    return { code: hooked, map: null };
  },
});

// A backend that is down answers 502 here, as it would behind any reverse proxy. Vite's own
// answer is a 500, which the app could not tell apart from a server error.
const answerBadGatewayWhenDown: ProxyOptions["configure"] = (proxy) => {
  proxy.on("error", (_error, _request, response) => {
    if ("writeHead" in response && !response.headersSent) response.writeHead(502).end();
  });
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    canvasFreedrawHook(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    // Production builds only: the dev server runs without a service worker.
    serviceWorker({
      entry: "src/sw/sw.ts",
      publicDir: resolve(__dirname, "public"),
      locales: readdirSync(resolve(__dirname, "src/locales")).map((file) => file.replace(/\.json$/, "")),
    }),
  ],
  define: {
    // Changes with every build. Data the app kept in the browser is stamped with it, so a
    // new version never reads what another version wrote.
    __MEMOS_BUILD_ID__: JSON.stringify(Date.now().toString(36)),
  },
  // The dev server's bundled copy of a dependency skips plugins, so the engine is served as it is.
  optimizeDeps: { exclude: ["@usememos/canvas"] },
  server: {
    host: "0.0.0.0",
    port: 3001,
    proxy: {
      "^/api/sse": {
        target: devProxyServer,
        xfwd: true,
        // SSE requires no response buffering and longer timeout.
        timeout: 0,
        configure: answerBadGatewayWhenDown,
      },
      "^/api": {
        target: devProxyServer,
        xfwd: true,
        configure: answerBadGatewayWhenDown,
      },
      "^/memos.api": {
        target: devProxyServer,
        xfwd: true,
        configure: answerBadGatewayWhenDown,
      },
      "^/file": {
        target: devProxyServer,
        xfwd: true,
        configure: answerBadGatewayWhenDown,
      },
      // The app asks this to learn whether the server is there.
      "^/healthz": {
        target: devProxyServer,
        xfwd: true,
        configure: answerBadGatewayWhenDown,
      },
    },
  },
  resolve: {
    alias: {
      "@/": `${resolve(__dirname, "src")}/`,
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "utils-vendor",
              test: /node_modules[\\/](dayjs|lodash-es)([\\/]|$)/,
            },
            {
              name: "leaflet-vendor",
              test: /node_modules[\\/]leaflet([\\/]|$)/,
            },
          ],
        },
      },
    },
  },
});
