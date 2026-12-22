# How to contribute

Good to have you here. Ideas, bugs, texts, pictures, balance and code are all welcome, in German or English.

```mermaid
flowchart LR
  A[1 Issue] --> B[2 Branch and build]
  B --> C[3 Pull request]
  C --> D{4 Checks}
  D -- red --> B
  D -- green --> E[5 Play it]
  E --> F[6 Merge]
  F --> G[7 Henrik publishes]
```

## 1. Tell us about it

[Open an issue](https://github.com/Henya14/energiewende/issues/new/choose): there is a form for bugs and one for ideas. For bigger changes please wait for a yes before you build, so that no work is wasted.

If you work with Claude Code or Codex in this repository, just tell it: "I found a bug: ..." or "Write down this idea: ...". It opens the issue for you. For that, the [GitHub command line](https://cli.github.com) must be installed and signed in (`gh auth login`).

## 2. Build it

Set the game up as described in the [README](README.md#run-it-yourself). People with access to the repository work on a branch, everybody else on a fork.

- One topic per pull request, on a branch `feat/<name>` or `fix/<name>`.
- Tests for something new go into `web/test/features/`.
- Texts in the game are always in both languages, and a change players notice gets a release note in `web/src/game/news.ts`.

[AGENTS.md](AGENTS.md) holds the full rules: how the game should feel, how the code is written, and all commands. Codex and Claude Code read it by themselves, and it is worth reading for people too.

## 3. Open the pull request

The form asks what changes for the player, why, and what to look at when playing. If your AI assistant opens it, it fills in the form.

## 4. The checks

GitHub runs them by itself on every push. `All checks` has to be green.

| Check | Question |
|---|---|
| Code | Does it build, and do the tests pass? |
| Balance (strong bots) | Can a strong player still win every country, for fitting points? |
| Balance (people-like bots) | Do newcomers, careful players and point hunters still get along? |
| Browser | Can the first day be played with real clicks, on desktop and phone? |

A comment shows the balance before and after. **⚠️** marks a clear shift. That is fine if it was the plan: say so in the pull request.

When a check is red, change your code, not the check. Changes to existing tests, bots, star marks and limits need Henrik's OK.

## 5. Play it

Green means that nothing is broken, not that it is fun. Somebody has to play every change before the merge. If the comment has a link "Play this version", use that, on the phone too. Otherwise run it on your computer.

## 6. and 7. Merge and publish

Whoever has access merges when the checks are green and the change was played. It goes live with the next release, which Henrik publishes.

## License

The project is under the [MIT License](LICENSE). With a pull request you agree that your contribution is too. Only add pictures, sounds and fonts that allow this, and name their source in [CREDITS.md](CREDITS.md) and `web/src/game/credits.ts`.
