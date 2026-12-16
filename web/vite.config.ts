import { defineConfig } from "vite";

// Relative base: the game is served from a sub-path on GitHub Pages.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    // sounds.html: the sound lab (pick the sound variants), next to the game.
    // The key "index" keeps the game's file name assets/index-<hash>.js
    // (tools/publish_web.sh checks for it).
    rollupOptions: { input: { index: "index.html", sounds: "sounds.html" } },
  },
});
