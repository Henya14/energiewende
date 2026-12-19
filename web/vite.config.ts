import { defineConfig } from "vite";

// Relative base: the game is served from a sub-path on GitHub Pages.
// The blessing in the Dunkelflaute (src/game/blessing.ts) is live since
// 2026-12-18 (Henrik's OK; on purpose not in the release notes). A build
// constant: with false, a build leaves out its picture and sound.
const BLESSING_LIVE = true;

export default defineConfig(({ command }) => ({
  define: { __BLESSING__: JSON.stringify(BLESSING_LIVE || command === "serve") },
  base: "./",
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    // sounds.html: the sound lab (pick the sound variants), next to the game.
    // The key "index" keeps the game's file name assets/index-<hash>.js
    // (tools/publish_web.sh checks for it).
    rollupOptions: { input: { index: "index.html", sounds: "sounds.html", styles: "style-guide.html" } },
  },
}));
