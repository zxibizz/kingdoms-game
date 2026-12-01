# Two Kingdoms (kingdoms-game)

A card battle on a 3D arena: build your deck run by run, no ads, works offline.

## Layout

- `public/` — the game, served as it is (no build step):
  - `core.js` — the battle rules without the browser (fixed step, seeded random, plain data); `ai.js` — the
    computer opponent; `run.js` — the run (4 stages × 3 fights, rewards, deck of 8, relics, skips, the Foundation,
    unlocks, stakes); `sim.js` — whole fights and runs with the AI on both sides (tests and balance);
  - `view.js` — the 3D arena (three.js, KayKit models, toon shading); `client.js` + `index.html` — screens and input;
  - `lang.js` and `lang/<code>.js` — the game's words in 13 languages; `hubnav.js` — "back" inside the games hub;
  - `assets/` — KayKit CC0 models (characters stripped of unused clips by `tools/strip-glb.mjs`), `vendor/` — three.js;
  - `version.js`, `sw.js` — the version and the offline cache (`tools/release.mjs` writes both);
  - `kit/` — the shell from [game-kit](https://github.com/zxibizz/game-kit): screen and canvas, sound, saving,
    updates, languages, settings. **Not edited here**: change it in game-kit and run `tools/kit-sync.mjs`.
- `server/` — Node 22 without dependencies: static files and `/healthz`.
- `test/` — `node --test test/*.test.js`; `kit.test.js` comes from game-kit.

## Develop

```sh
npm start                      # http://localhost:8080
node --test test/*.test.js
node tools/release.mjs --assets   # after adding or removing a file in public/
pwpy e2e/play.py                  # a fight in Chromium: drag a card, play to the end, take a reward
pwpy e2e/perf.py                  # frame smoke test (software GL: relative numbers only)
pwpy tools/portraits.py           # re-render public/assets/cards/*.png after changing a model or the look
```

Debug URLs: `?fight` (straight into a fight), `?speed=6`, `?lang=ru`, `?perf` (frame time, JS time and draw calls
in the corner — use it on a phone). Balance: `public/sim.js` (`playRun`, `fight`).
Third-party assets: `CREDITS.md`.

## Release

Every change in `public/` needs a new version, or devices stay on the old one:

```sh
node tools/release.mjs X.Y.Z   # version.js, sw.js, package.json and the offline file list
git commit -am "release: X.Y.Z" && git tag vX.Y.Z && git push origin main vX.Y.Z
```

The tag builds `ghcr.io/zxibizz/kingdoms-game:X.Y.Z` (GitHub Actions, after the tests).

## game-kit

`kit.lock.json` records the version of game-kit and the hashes of its files. To move to another version:

```sh
node tools/kit-sync.mjs ../game-kit --ref vX.Y.Z
node --test test/*.test.js && node tools/release.mjs <next version>
```
