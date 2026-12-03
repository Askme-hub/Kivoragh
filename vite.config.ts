// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

// Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
// @cloudflare/vite-plugin builds from this — wrangler.jsonc main alone is insufficient.
export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    // Cloudflare Workers provides this runtime builtin; it is not an npm package.
    // Keep it external so local Vite/Rollup preview builds do not try to resolve it.
    optimizeDeps: {
      exclude: ["cloudflare:sockets"],
    },
    ssr: {
      external: ["cloudflare:sockets"],
    },
    build: {
      rollupOptions: {
        external: ["cloudflare:sockets"],
      },
    },
    plugins: [
      VitePWA({
        strategies: "generateSW",
        registerType: "autoUpdate",
        injectRegister: null,
        filename: "sw.js",
        devOptions: { enabled: false },
        manifest: false,
        workbox: {
          importScripts: ["/push-sw.js"],
          globPatterns: ["**/*.{js,css,woff2,png,svg,ico}"],
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigationPreload: true,
          runtimeCaching: [
            // Do not persist HTML navigation responses: orders and account routes can contain private data.
            {
              urlPattern: ({ request, sameOrigin }) =>
                sameOrigin && ["style", "script", "worker", "font"].includes(request.destination),
              handler: "StaleWhileRevalidate",
              options: { cacheName: "static-assets" },
            },
            {
              // Only public catalogue storage images; never cache third-party map tiles or private address imagery.
              urlPattern: ({ request, url }) => request.destination === "image" && url.pathname.startsWith("/storage/v1/object/public/product-images/"),
              handler: "CacheFirst",
              options: {
                cacheName: "public-catalogue-images-v2",
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
    ],
  },
});
