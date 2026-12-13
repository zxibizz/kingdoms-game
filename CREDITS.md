# Third-party assets

- 3D models — KayKit : Adventurers Character Pack 1.0, Skeletons Character Pack 1.0 and Medieval Hexagon Pack 1.0
  by Kay Lousberg (www.kaylousberg.com), CC0 1.0, from github.com/KayKit-Game-Assets. Character files are stripped of
  the animation clips the game does not use (`tools/strip-glb.mjs`); `public/assets/chars/anims.glb` keeps the used
  clips, `skeleton_warrior.glb` the four only the new cards need; `public/assets/skel/` holds the skeletons' things.
- The default archer (`public/assets/chars/archer.webp`) is an original atlas of 128 frames drawn with GPT Image 2 (Codex `gpt-6.3-astra`) from our character concept. Use `?archer=3d` for the earlier model.
- Drawn units (knight, brute, gang, servant, shield, axe, battlemage, mender, prowler, marksman, lich,
  revenant, sieger, cloudmage — `public/assets/chars/<unit>.webp`): GPT Image 2
  (Codex `gpt-6.3-astra`). `?units=3d` brings back the KayKit models.
- The arena's towers, castles, buildings and ruin (`public/assets/arena/`) — our own, drawn with GPT Image 2 (`image_gen`
  in Codex).
- The huntress (`public/assets/chars/huntress.glb`, the Crossbowwoman card) — our own figure, made with generative models
  through fal.ai: concept by Nano Banana 2, mesh and texture by TRELLIS.2, rig and clips by Meshy; packed by
  `tools/meshy-char/` (it carries three.js r170 `GLTFExporter.js`, MIT). Her crossbow is KayKit's `1H_Crossbow`.
- The card pictures (`public/assets/cards/*.webp`) — our own, drawn with GPT Image 2 (`image_gen` in Codex) from the
  game's own figures as costume references.
- [three.js](https://threejs.org/) r170 and its examples (`public/vendor/`) — MIT.
