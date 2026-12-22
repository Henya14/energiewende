# Energiewende

Build a country's power grid and keep the lights on for one week. Connect wind, sun, storage and power plants with towns and factories, close the old coal plants, and get through the dark lull without a blackout.

**[▶ Play in the browser](https://henya14.github.io/energiewende/)**: free, on computer and phone, in German and English.

[![The map of Germany in the game](web/public/styles/large-original.jpg)](https://henya14.github.io/energiewende/)

## The game in short

- **One week, one grid.** Drag lines between places. Every line carries only so much, and mountains are in the way.
- **Wind and sun first**, then storage, then coal and gas. What nobody can use or store is lost.
- **Every evening** you choose new supplies, an upgrade and a research goal for the next days.
- **Two ways to lose:** a place goes without enough power for too long, or the CO₂ budget runs out.
- **Eight countries** from Germany to the finale in Spain, each with its own twist, and a daily challenge.
- **Up to 100 points and three stars** for green power, little CO₂, steady supply, closing coal, export and lasting the week.

## Take part

You found a bug or have an idea? [Open an issue](https://github.com/Henya14/energiewende/issues/new/choose). No code needed.

You want to build something? [CONTRIBUTING.md](CONTRIBUTING.md) shows the way from idea to merge, with Codex, with Claude, or by hand.

## Run it yourself

You need [Node.js 22](https://nodejs.org).

```bash
cd web
npm ci
npm run dev
```

Then open http://localhost:5173.

| | |
|---|---|
| `npm run test:fast` | the quick tests |
| `npm run balance` | bots play every country: is it still fair? |
| `npm run e2e:all` | clicks through the first day in Google Chrome |
| `npm run check` | all of these and the build, as on GitHub |

## What is where

| | |
|---|---|
| `web/src/sim/` | the rules, without graphics; numbers in `config.ts` and `countries/` |
| `web/src/game/` | score, stars, campaign, release notes, saves |
| `web/src/map/`, `web/src/ui/` | the map, and everything around it |
| `web/test/`, `web/balance/`, `web/e2e/` | tests, bots and browser scripts |
| `tools/feedback-worker/` | the small server for feedback and opt-in statistics ([more](tools/feedback-worker/README.md)) |
| `tools/ASSET_GENERATION.md` | how the pictures are made |

The Godot project in the root folder (`scripts/`, `scenes/`, `tests/`) is the first version of the game. It is no longer developed, but still online under [/godot/](https://henya14.github.io/energiewende/godot/).

## Publishing (Henrik)

A merge does not change the live game. `tools/publish_web.sh` builds the current `HEAD` and puts it on the branch `gh-pages`. It needs `web/node_modules` (`npm ci`), and Godot 4.8 with its export templates for the old version. `DRY_RUN=1` only builds.

## Credits

Sven Schäfer: idea, game design, balance and play-testing. Henrik Élő: game design and programming, with Claude. Fonts, pictures and sounds: [CREDITS.md](CREDITS.md).

## License

[MIT](LICENSE), copyright 2026 the Energiewende contributors. This also covers every earlier version in this repository's history, from before the license file was added. The fonts Fraunces and Nunito keep their own licence, the SIL Open Font License 1.1.
