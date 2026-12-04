# Two Kingdoms (kingdoms-game)

A card battle on a 3D arena: build your deck run by run, no ads, works offline.

## Layout

- `public/` — the game, served as it is (no build step):
  - `core.js` — the battle rules without the browser (fixed step, seeded random, plain data): the 20 cards, the two
    evolutions each takes at level 3, the seals; `ai.js` — the computer opponent; `run.js` — the run (4 stages ×
    3 fights, rewards «1 of 3», deck of 8, relics, skips, the Foundation, stakes); `sim.js` — whole fights and runs
    with the AI on both sides (tests and balance);
  - `view.js` — the 3D arena (three.js, KayKit models, toon shading); `client.js` + `index.html` — screens and input;
  - `lang.js` and `lang/<code>.js` — the game's words in 13 languages; `hubnav.js` — "back" inside the games hub;
  - `assets/` — KayKit CC0 models (characters stripped of unused clips by `tools/strip-glb.mjs`), `assets/cards/` —
    the card pictures (hand-painted, see «Card pictures»), `vendor/` — three.js;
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
pwpy e2e/rewards.py               # every reward path: new card, upgrade → evolution, seal, card sheet, a 0.2.0 save
pwpy e2e/perf.py                  # frame smoke test (software GL: relative numbers only)
pwpy e2e/probe.py A               # speed on a scripted board: draw calls, JS time, shader programs, load time (B: worst case)
node tools/balance.mjs            # bots: how far runs get, every card/evolution/seal in a forced build, two exploit bots
```

Debug URLs: `?fight` (straight into a fight), `?speed=6`, `?lang=ru`, `?perf` (frame time, JS time and draw calls
in the corner — use it on a phone).

## Cards, evolutions, seals

A deck card is `{ id, lvl, evo?, seal? }`. Level 2 and 3 scale health and damage (×1.25, ×1.5). At level 3 the
player picks one of the card's two evolutions (`evo: 'a' | 'b'`); every evolution changes a rule, and its code sits
where it acts in `core.js` under the key `card:a` / `card:b` (search for it). A seal (`SEALS`) is one more rule on one
card, put there by the player; `sealOk` says which cards a seal fits. Opponents have no seals and take evolution «a».
Summoned units (`token`) are plain, never leave anything behind and are capped at `TOKEN_CAP` a side.

Adding or changing one: the rule and a test in `test/depth.test.js` (it also asserts the event or flag the view shows
it by), the cue in `view.js` (a state ring, a figure's look in `LOOK`, an event in the `S.fx` loop), the words
`evo.<card>.<a|b>` / `evod.*` / `seal.*` / `seald.*` in all 13 languages, then `node tools/balance.mjs cover`.
A new unit: its model, what it holds and its attack clip in the tables at the top of `view.js` (the impact time is
where the weapon hand stops in the clip), its card picture (see «Card pictures»), `node tools/release.mjs --assets`.

Balance is tuned with bots (`tools/balance.mjs` explains its three checks). The opponents' strength per fight is in
`STAGES` (`run.js`): tower health `hp`, reaction `skill`, card level `lvl` and, where a level is too big a step,
`power` (health and damage of everything that side puts down).
Third-party assets: `CREDITS.md`.

## Card pictures

`public/assets/cards/<id>.webp`, 264×344 (the card is 76:99 and at most 86 CSS px wide: 3× for retina), one per
card including spells and buildings. Hand-painted look (ink line, matte gouache, light anime touch, blue sky
background, our team's accents blue and never red), drawn with GPT Image 2 (`image_gen` in Codex) from the current
card as the costume reference and the approved Knight as the style reference; the prompts are kept outside the repo.
The full-size picture is cropped to 76:99 and saved as WebP (quality ~84); then `node tools/release.mjs --assets`.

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
