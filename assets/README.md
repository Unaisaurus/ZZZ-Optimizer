# Pictures

The app's pictures live in `assets/img/` (small WebP files) and are listed in `data/assets.js`.
Both are made by `tools/import-images.py` from the "ZZZ Useful pngs" folder; don't edit them by hand.

## Adding or updating pictures

1. Add the new files to your "ZZZ Useful pngs" folder, in the matching subfolder and named like the
   others (an agent's avatar after the agent, a material after the item, a boss after the enemy).
2. Download the folder (from Google Drive: right-click → Download, then unzip).
3. In this folder, run (needs Python 3 and Pillow: `pip install pillow`):

   ```bash
   python3 tools/import-images.py "path/to/ZZZ Useful pngs"
   ```

   It rebuilds `assets/img/` and `data/assets.js`, and writes [MISSING.md](MISSING.md): what the app
   could use but didn't find, files it didn't use, and folders it skipped. The first run takes a couple
   of minutes (the Mindscape Cinema art is big); after that only new or changed art is scaled again
   (`--redo-art` scales all of it).
4. Reload the app. **Data → Pictures** shows the same coverage list.

New patches: run it after `tools/update-data.sh`, so new agents, W-Engines and materials get matched
(the whole update is in [UPDATING.md](../UPDATING.md); `npm run check` also lists missing pictures).
Names are matched loosely (case, spaces and punctuation don't matter). When a file is named
differently from the game data, add the pair to the alias tables at the top of the script.

## What's used where

| Pictures | Shown in |
|---|---|
| Agent avatars | everywhere an agent appears |
| Attribute, Specialty, rank, faction and hit-type icons | roster cards, filters, agent header, tags |
| Skill and Core Skill icons | agent editor; Invest steps |
| W-Engine and Drive Disc icons | agent editor, Gear, Pulls, Invest steps |
| Bangboo and Bangboo rank icons | Gear → Bangboo, team cards |
| Materials and currencies | every cost table; Pulls (Encrypted Master Tape) |
| Enemy portraits on their card (Notorious Hunt, Boss, Elite) and challenge logos | Challenges |
| Mindscape Cinema art on its background (M0, M3, M6; Pyrois per Proxy) | top of the agent editor |
| Potential Silhouettes | cost tables (Potential Awakening) |
| Stat icons | disc main stats, disc slots and wanted substats |
| Menu icons | the tab bar |
| Logo (favicon), site background | browser tab and claude.ai thumbnail; header (and the page in dark mode) |

The enemy card comes from the `NOTORIOUS_HUNT` list in the script and the game data: Notorious Hunt
bosses get the Notorious Hunt card, every other boss (Expert Challenge ones included) the Boss card,
elites the Elite card.

Not used yet: agent and W-Engine splash arts, skins, enemy type icons, key icons and the web font.

## Settings

**Data → Display → Pictures**: *Built-in* (default), *Online portraits* (agent portraits from
enka.network; icons stay built-in), *My own portraits* (files you add, e.g. `assets/agents/{name}.png`;
placeholders `{name}`, `{fullName}`, `{key}`, `{id}`), or *Off* (initials and plain names).
