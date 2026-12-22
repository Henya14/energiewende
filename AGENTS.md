# Energiewende

A browser game: run the power grid of Germany (or seven other countries) for one week without a blackout. Live at https://henya14.github.io/energiewende/. Made by Sven Schäfer (idea, game design, balance) and Henrik (game design, code). People here work with different AI assistants, such as Claude Code and Codex. This file is what every one of them must know; `CLAUDE.md` only points here.

The game lives in `web/` (TypeScript, Preact, Vite, Vitest). The Godot files in the root (`scripts/`, `scenes/`, `tests/`, `project.godot`) are the old version: don't change them. The way for people is in `CONTRIBUTING.md`.

## Working with someone who doesn't program

Some people here have never used Git or a terminal. If that is the person you work with:

- Do the Git, GitHub and terminal work yourself, and say in one plain sentence what you did. Never answer with a list of commands to type if you can run them.
- Explain a technical word the first time you use it. One step and one question at a time.
- Before the first change, check that `git`, Node 22 and `gh` are there, that `gh auth status` is fine, and that Git's name and e-mail are set. Install what is missing yourself, only from the official sources. If the computer asks for a password, the person types it there, never in the chat. The repository is public: use the person's GitHub noreply address (`ID+name@users.noreply.github.com`), not their private one. Set both for this repository only.
- Start every new topic from the newest `main`. If there is unfinished work, say what it is and ask before you touch it. Never throw it away to get a clean start.
- No write access to the repository? Then work through a fork (`gh repo fork`).
- When it is time to look at the change, start the game, give the address, and say where to click and what should be different.

## From idea to merge

1. **An idea or bug that is only to be written down:** use the `issue` skill (`.claude/skills/issue/SKILL.md`). Don't build it.
2. **Before building a feature**, say in three sentences what the player will notice, and ask about anything that would change the game's feel. Small fixes: just do them.
3. Work on a branch from the newest `main`: `feat/<name>` or `fix/<name>`. Never push to `main` or `gh-pages`.
4. Build it with a test. Look at it in the running game, not only in the tests.
5. Run the checks (below). When one is red, fix your own code.
6. Open the pull request when the person asks for it. Fill in every part of `.github/pull_request_template.md`. Leave "I played this version" unticked: only a person can tick it.
7. When "All checks" is green and a person has played it, that person decides to merge. If referee files changed (next section), Henrik has to approve first.
8. Merging does not publish. Only Henrik publishes, with `tools/publish_web.sh`. Never run it for anyone else.

Small pull requests, one topic each. Code, comments, commits and pull requests are in English.

## A red check is a finding, not an obstacle

The existing tests, the bots, the star marks and the limits are the referee. **Never loosen, skip or delete one to get to green.** If you think the check is wrong, stop, show the person the numbers, and say in the pull request why it should change. `.github/CODEOWNERS` lists these files; Henrik approves changes there.

Tests for new things go into a new file in `web/test/features/`. The release note lists in `web/test/news.test.ts` may be updated freely.

## Commands (in `web/`)

| What | Command |
|---|---|
| First time | `npm ci` (Node 22) |
| Play it | `npm run dev`, then http://localhost:5173 |
| The game checks GitHub runs | `npm run check` (needs Google Chrome) |
| Types and build | `npm run build` |
| Tests without the long balance games | `npm run test:fast` |
| Balance alarm, all countries, all bots | `npm run balance` |
| One country only | `BALANCE_COUNTRIES=dk npx vitest run test/roadmap_r9.test.ts` |
| Real clicks in the browser | `npm run e2e:all` |

GitHub runs two browser scripts, day 1 on desktop and the phone. After changing texts also run `npm run e2e:all -- english`, after changing sharing or the end card `npm run e2e:all -- share`.

Commands with `NAME=value` in front and paths under `/tmp` are for macOS and Linux. In PowerShell, set the variable first (`$env:BALANCE_COUNTRIES="dk"`) and use `$env:TEMP`.

Balance before and after your change (GitHub puts the same table into the pull request):

```bash
git worktree add --detach /tmp/ew-before origin/main
node balance/measure.mjs --root /tmp/ew-before/web --out /tmp/before.json
node balance/measure.mjs --out /tmp/after.json
node balance/compare.mjs /tmp/before.json /tmp/after.json
git worktree remove /tmp/ew-before
```

## Where things are (in `web/`)

- `src/sim/`: the rules, without graphics. General numbers in `config.ts`, those of a country in `countries/<id>.ts` (`balance`).
- `src/game/`: score, stars and campaign order (`campaign.ts`), release notes (`news.ts`), saves, statistics.
- `src/map/`, `src/scenery/`: drawing on the canvas. `src/ui/`: panels, cards, phone layout.
- `balance/limits.mjs`: what must hold for the people-like bots, with the measured numbers.
- `test/bot_human.ts`: bots that play like people. `test/bot_smart.ts`: a strong bot that looks ahead.
- `../tools/feedback-worker/`: the server for feedback and statistics. A merge changes nothing online there; only Henrik deploys it.

## How the game should feel (decided, don't change without asking)

- **People, not machines, are the yardstick.** Judge balance over many games and several play styles, never by one game or by the strong bot alone. No game may depend on one exact path, and nobody must have to tear down and rebuild to win.
- Germany is level 1: newcomers win it in most games. Each level adds one twist. Spain is the finale, locked until every other country has a star, and never the daily challenge.
- 100 points must be reachable, but not usual: a bot that always goes for 100 gets 95 or more in roughly 35-50 % of its games.
- Playing it safe (old coal kept until after the dark lull) can win, but never earns three stars.
- Cards say what is different and what to watch out for, not the winning recipe. The dark lull is announced on day 1, with a reminder on day 2.
- Tearing down gives half back, Undo gives everything back.

## Rules for the code

- **Every text a person reads is in both languages:** `L("Weiterspielen", "Continue")`, see `src/i18n.ts`. Never translate ids, place names or save fields.
- **Every change a player notices gets a release note** in `src/game/news.ts`. A change on the same day as the newest entry goes into that entry. Never mention the one-time surprise (`src/game/blessing.ts`) there: it is meant to stay one.
- **Old saves must load or be refused cleanly.** If the meaning of a saved field changes, see `src/sim/save.ts` and add a test.
- **Same seed, same game.** In `src/sim/` never use `Math.random()` or the clock; use the game's own random numbers. The bots and the daily challenge depend on it.
- **Phone and desktop**, all four visual styles and both languages: look at each one that your change touches. Buttons are at least 44 px tall on the phone.
- **Saving can fail** (private window, full storage), and two tabs can be open at once. The game must go on. Things that belong together go into one write; effects such as sending come only after the write.
- **Privacy:** statistics only after a yes, no IP address, no fingerprinting. Whoever wants to collect something new asks Henrik first and updates the privacy page.
- No new packages without asking. Never open or print `.env`. The repository is public: no keys, no player data, no private addresses.
- Comments say why. A balance value names the measurement behind it, with the date.
