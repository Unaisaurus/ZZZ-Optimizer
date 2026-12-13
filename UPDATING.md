# Updating for a new patch

The short way: ask Claude to *"update the ZZZ optimizer for patch X.Y"*. It follows the steps
below. To do it yourself you need git, Python 3 (with Pillow for pictures) and Node.js.

What keeps working on its own between updates: banners switch by date, a free-agent offer
disappears after its end date, and the header says *(probably outdated)* once the last patch in
the data has ended.

## 1. Game data

```bash
tools/update-data.sh
```

Fetches the community datasets into `.sources/` and rewrites `data/game-data.js`: agents and
kits, W-Engines, Drive Discs, Bangboo, enemies, banners and upgrade costs. Read the output for
`WARN:` lines. They mean a new Attribute or Specialty, or an agent the sources don't fully cover
yet (see step 3).

## 2. Check

```bash
npm run check
```

Lists **errors** (a name in `data/meta.js` that the game data doesn't have, an invalid value) and a
**to-do list**: new agents without ratings, banner names that don't match an agent, materials the
sources haven't named yet, expired free offers, missing pictures. Fix the errors; work through the
to-do list with steps 3 and 4. Run it again until it's clean (unnamed materials can wait for a
later data update).

## 3. Ratings and challenges (`data/meta.js`, hand-written)

Every field is explained at the top of the file.

- `agents`: a line for each new agent (tier, damage, support values per damage type, stun,
  synergies with `syn`, a one-line `note`). Without one, an agent still works with rough defaults
  for their Specialty. Re-check older agents if the meta shifted.
- `teams`: curated meta teams shown under Teams.
- `challenges.deadly.current`: this rotation's Deadly Assault bosses, spelled as in the
  Challenges enemy list. `challenges.shiyu.modifiers`: this period's Shiyu Defense buff.
- `free`: a free copy of an agent that can be claimed (with its end date).
- `version` and `gameVersion` at the top.

Rare cases are handled in `tools/build_game_data.py` (then run step 1 again):

| Case | Where |
|---|---|
| A banner spells an agent differently | `BANNER_ALIASES` |
| A wrong full name in the sources | `FULLNAME_FIX` |
| A special rank (Pyrois is an I-Rank, the sources say S) | `RARITY_FIX` |
| A new Attribute or Specialty | `ELEMENTS` / `SPECIALTIES` (then add its icon, step 4) |

## 4. Pictures

Add the new files to the "ZZZ Useful pngs" folder (avatars, Mindscape Cinema art, W-Engine
icons, Bangboo, materials, enemy icons, ...), download it, and run:

```bash
python3 tools/import-images.py "path/to/ZZZ Useful pngs"
```

Then read `assets/MISSING.md`. When a file is named differently from the game data, add the pair
to the alias tables at the top of `tools/import-images.py` (`AGENT_ALIASES`, `ENEMY_ALIASES`,
`MATERIAL_ALIASES`). A new Notorious Hunt boss goes in `NOTORIOUS_HUNT` so it gets that card.
Details in [assets/README.md](assets/README.md).

## 5. Test

```bash
npm test
npm run test:browser
```

The browser tests need Playwright with Chromium. They open the app, load the demo roster and visit
every tab.

## 6. Publish

- **GitHub**: commit and push.
- **claude.ai**: one version there holds at most 512 files, so build a packed copy first:
  `node tools/build-artifact.mjs`, then publish everything in `dist/artifact/`
  (`dist/artifact-files.json` lists the files). Claude does this with its artifact tools.
- **One offline file**: `npm run build` writes `dist/zzz-team-optimizer.html`.
