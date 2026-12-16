import { defineConfig } from "vite";

// Relative base: the game is served from a sub-path on GitHub Pages.
export default defineConfig({
  base: "./",
  build: { target: "es2022", assetsInlineLimit: 0 },
});
