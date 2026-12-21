import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://collet.ashwinsathian.com",
  output: "static",
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "never", assets: "_astro" },
  devToolbar: { enabled: false },
  vite: {
    build: { assetsInlineLimit: 0, target: "es2024", chunkSizeWarningLimit: 4096 },
    worker: { format: "es" },
    optimizeDeps: { exclude: ["jq-wasm", "@sqlite.org/sqlite-wasm"] },
  },
});
