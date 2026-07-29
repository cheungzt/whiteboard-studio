import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // Excalidraw ships a very large inline WASM string that Rolldown's
    // dependency optimizer can misparse on a cold start. It is already ESM,
    // so serve it directly. Its promise-pool dependency is CommonJS and
    // still needs Vite's interop wrapper.
    exclude: ["@excalidraw/excalidraw"],
    include: [
      "@braintree/sanitize-url",
      "@excalidraw/laser-pointer",
      "@radix-ui/react-popover",
      "@radix-ui/react-tabs",
      "clsx",
      "es6-promise-pool",
      "fractional-indexing",
      "fuzzy",
      "jotai",
      "jotai-scope",
      "lodash.debounce",
      "lodash.throttle",
      "nanoid",
      "open-color",
      "pako",
      "perfect-freehand",
      "png-chunk-text",
      "png-chunks-encode",
      "png-chunks-extract",
      "points-on-curve",
      "roughjs/bin/rough",
      "tunnel-rat"
    ]
  },
  build: {
    target: "es2022"
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    css: true
  }
});
