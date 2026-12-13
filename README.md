# ZZZ Team Optimizer

A personal Zenless Zone Zero team-building tool. You enter the agents you own and how they're
built; it tells you:

- **Teams**: your best teams, your best line-up of 2–5 teams that don't share agents, the best
  team for each agent, curated meta teams you can field (or are one agent away from), and a
  checker for any three agents. Each team shows why it scores what it does, warnings (inactive
  Additional Abilities, resisted element, …) and the best Bangboo for it from the ones you own.
- **Challenges**: Deadly Assault (3 bosses), Shiyu Defense (2 sides) or any number of teams, each
  scored against its own enemy (weaknesses/resistances), with this period's buffs, agents you want
  to lock in or leave out, "highest total" or "balanced", and a different Bangboo per team.
- **Invest**: every concrete upgrade for your agents (level, skills, Core Skill, W-Engine,
  discs, Potential), ranked by how much it improves your line-up, with **exact material costs**
  from the game's tables. Add steps to a plan for one combined shopping list, or price any target.
- **Pulls**: which agents you don't own would add the most, current and upcoming banners, free
  agents, signature W-Engines and the dupes you might get anyway.
- **Your pull rules** are built in: by default it never suggests limited S-Rank dupes (you can
  still enter ones you got by accident or for free) and lists signature W-Engines separately as
  low priority. Both are switches in **Data → Settings**.

Game data covers patch **3.4** (65 agents, 106 W-Engines, 32 Drive Disc sets, 43 Bangboo,
109 enemies, banners up to January 2027).

## Using it

It's a static web page with no install and no server:

- **On claude.ai**: the hosted copy (an artifact) saves your roster to your Claude account,
  private to you, so it follows you to other devices.
- **Open `index.html`** in a browser (double-click it in a downloaded copy of this repo). Your data
  is saved in that browser.
- **GitHub Pages**: Settings → Pages → deploy from a branch, folder `/` (public repos, or private ones on a paid plan). Same app, at a URL.
- **One file**: `node tools/build-single-file.mjs` writes `dist/zzz-team-optimizer.html`, the
  whole app in a single file you can keep anywhere and open offline (about 4 MB with the pictures;
  add `--no-images` for a 0.7 MB copy without them, or `--with-art` to include the Mindscape Cinema
  art, about 11 MB more).

Pictures (agent portraits and Mindscape Cinema art, W-Engines, Drive Discs, Bangboo, materials,
enemies, attribute and skill icons) come with the app, made from the "ZZZ Useful pngs" folder. They work everywhere, claude.ai
included. **Data → Pictures** lists what's missing; see [assets/README.md](assets/README.md) to add more.

### Entering your account

1. **Roster** → *Quick add* is on while your roster is empty: tap every agent you own. New agents
   start as "Built" (or the preset you pick) with a sensible W-Engine.
2. Tap an agent (with Quick add off) to set the details: Mindscape, level, the five skills, Core
   Skill, Potential, W-Engine (level and refinement), Drive Discs (4-piece and 2-piece sets, slot
   4/5/6 main stats, level, substat quality, rarity). Recommended sets and stats are starred.
   *Quick fill* sets everything to Unbuilt / Half-built / Built / Maxed in one tap.
3. Optional: **Gear** → spare W-Engine copies (for swap suggestions) and the Bangboo you own.

Or import a list in **Data → Import**. Names work everywhere, so it's easy to write by hand (or to
ask Claude to convert notes or screenshots into it):

```json
{"agents": [
  {"name": "Miyabi", "m": 0, "level": 60, "skills": [12, 8, 8, 11, 12], "core": "F",
   "engine": {"name": "Hailstorm Shrine", "level": 60, "phase": 1},
   "discs": {"four": "Branch & Blade Song", "two": "Woodpecker Electro",
             "m4": "CRIT Rate", "m5": "Ice DMG%", "m6": "ATK%", "level": 15, "subs": 4}},
  {"name": "Lycaon", "m": 6, "level": 60, "skills": [9, 9, 9, 9, 9], "core": "E"}
]}
```

`skills` order is Basic, Dodge, Assist, Special, Chain. `subs` is substat quality 1–5 (Poor →
Godly). Anything left out gets a default. **Data → Back up** copies everything as JSON (do this
now and then; browser storage can be cleared).

## How the scores work

A transparent heuristic for ranking, not a damage simulator:

- **Build score** (per agent, 100% ≈ fully built at M0 with a signature-level W-Engine) combines
  level, skills (key skills weigh more), Core Skill, W-Engine fit, level and refinement, and Drive
  Discs (sets, main stats, level, substats, rarity). Mindscapes and Potential add on top.
- **Team score** (100 ≈ a fully built top-meta team) takes the best damage dealer of the three and
  multiplies their output by what the team gives them: buffs for their damage type, Daze/Stun,
  curated synergy pairs, survivability, off-field damage, Additional Ability conditions, and a
  penalty for two carries fighting for field time. Challenge enemies and buffs adjust it further.
- **Line-up value** (Invest, Pulls) = the sum of your best non-overlapping teams. An upgrade or a
  new agent is worth how much it raises that, plus 30% of how much it raises that agent's own
  best team (so improvements outside your top teams still count).

The per-agent ratings are curated from current guides and live in `data/meta.js`. If you
disagree with one, change it for yourself in the agent editor (*My rating*).

## Updating for a new patch

**1. Game data** (agents, kits, W-Engines, discs, Bangboo, enemies, banners, costs) is generated
from public community datasets:

```bash
tools/update-data.sh
```

It shallow-clones the sources into `.sources/` (about 10 seconds) and rewrites
`data/game-data.js`. Sources: [Enka API-docs](https://github.com/EnkaNetwork/API-docs),
[zzz-hakushin-data](https://github.com/Genshin-Optimizer/zzz-hakushin-data),
[GachaPoint-Data](https://github.com/GachaPoint/GachaPoint-Data) and
[zzz-calc](https://github.com/natanarcosta/zzz-calc).

**2. Opinions** live in `data/meta.js` (hand-edited; every field is explained at the top):

- `agents`: a rating line for each new agent (damage, support values per damage type, stun,
  synergies, tier). New agents work without one, using defaults for their Specialty.
- `teams`: curated meta teams.
- `challenges.deadly.current`: this rotation's Deadly Assault bosses;
  `challenges.shiyu.modifiers`: this period's Shiyu Defense buff.
- `free`: on an agent, a free copy that's claimable (shown in Pulls until the date).

**3. Quick fix without editing files**: Data → *Custom agents* adds an agent the data file doesn't
know yet; it's stored with your roster.

Or just ask Claude to "update the ZZZ optimizer for patch X.Y".

## Development

No build step: classic scripts, [Preact](https://preactjs.com) + [htm](https://github.com/developit/htm)
vendored in `vendor/`.

```
index.html             entry page (loads everything below)
css/app.css
data/game-data.js      generated game facts (tools/build_game_data.py)
data/meta.js           curated ratings, teams, challenge info
js/engine/             pure logic, also runs in Node: build scoring, team scoring, optimizer,
                       costs, planner, pull advisor, storage/import
js/ui/                 one file per tab, plus shared components
js/app.js              shell: state, saving, routing
data/assets.js         picture list (generated by tools/import-images.py)
assets/img/            the pictures (small WebP files); assets/MISSING.md lists the gaps
tools/                 data generator, update script, picture import, single-file build
tests/                 engine tests (node --test) and browser tests (Playwright)
```

```bash
node --test tests/*.test.cjs        # engine tests
node tests/smoke.browser.cjs        # opens the app headless, clicks through every tab
node tests/cloud.browser.cjs        # claude.ai saving against a fake of the artifact runtime
```

Publishing the claude.ai copy: one version there holds at most 512 files, fewer than the app has
pictures, so run `node tools/build-artifact.mjs` and upload what it writes to `dist/artifact/` (about
235 files, listed in `dist/artifact-files.json`). It puts the small pictures into a few scripts in
`data/packs/` (the big ones load the first time a tab needs them) and keeps the Mindscape art as files.
A data-only update only needs the changed `data/*.js` files. The page uses the artifact capabilities `db` and `user` (private per-viewer save), `downloads` (backup file) and
`ui` (claims the header for its own share button).

Not affiliated with HoYoverse. Game names, data and images belong to their owners.
