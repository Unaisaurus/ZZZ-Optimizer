#!/usr/bin/env python3
"""Turn a local copy of the "ZZZ Useful pngs" Google Drive folder into the app's pictures.

    python3 tools/import-images.py "path/to/ZZZ Useful pngs"

Download the folder from Google Drive (it holds "Agent Avatars", "W-Engine Icons",
"Materials", ...), unzip it anywhere and point this script at it. The script:

  * matches file names to the game data in data/game-data.js,
  * writes small WebP copies to assets/img/<category>/,
  * writes data/assets.js, the list of pictures the app reads,
  * writes assets/MISSING.md: what the app has no picture for, and which files it didn't use.

Run it again after adding pictures to the folder (or after updating the game data).
Needs Pillow: pip install pillow
"""
import argparse
import json
import os
import re
import shutil
import sys
import unicodedata

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    sys.exit("This script needs Pillow: pip install pillow")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTS = (".png", ".webp", ".jpg", ".jpeg")


def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]+", "", s)


ICON_AFFIX = r"^(Icon_|Faction_)|[ _](Icon|Avatar)$"

# Names that differ between the Drive files and the game data.
AGENT_ALIASES = {"orphie-and-magus": ["Orphie"], "nangong-yu": ["Nangong"]}
FACTION_ALIASES = {
    "Cunning Hares": ["Gentle House"],
    "New Eridu Public Security": ["NEPS"],
    # The game data has one "New Eridu Defense Force"; the folder has one icon per squad.
    "New Eridu Defense Force": ["Obol Squad", "Defense Force - Silver Squad"],
}
BOSS_ALIASES = {  # Drive file name -> other enemy names in the game data that look the same
    "Autonomous Assault Unit - Airspace Sentinel": ["Airspace Sentinel"],
    "Autonomous Tactical Unit - Lumberjack": ["Lumberjack"],
    "Hans - Energized": ["Hans", "Hans - Overclocked"],
    "Hollow Thug - Rampant Brute": ["Rampant Brute"],
    "Ionized - Doppelganger - Jane": ["Doppelganger - Jane"],
    "Newborn Dead End Butcher": ["Dead End Butcher", "Notorious - Dead End Butcher"],
}
MATERIAL_ALIASES = [  # applied one after another until a file matches
    (r"^Higher Dimensional Data: ", ""),
    (r"\bOffense\b", "Attack"),
    (r"\bWind Chip\b", "Windbite Chip"),
    (r"^Dennies$", "Denny"),
]
EXTRA_MATERIALS = ["Polychrome", "Master Tape", "Encrypted Master Tape"]  # shown on the Pulls tab
STAT_ICONS = {
    "hp": "hp", "hp_pct": "hp", "base_hp": "hp", "atk": "atk", "atk_pct": "atk", "base_atk": "atk",
    "def": "def", "def_pct": "def", "base_def": "def", "crit_rate": "critrate", "crit_dmg": "critdmg",
    "pen": "pen", "pen_ratio": "penratio", "impact": "impact", "impact_pct": "impact",
    "energy_regen": "energyregen", "energy_regen_pct": "energyregen", "anomaly_prof": "anomalyproficiency",
    "anomaly_mastery": "anomalymastery", "anomaly_mastery_pct": "anomalymastery", "sheer_force": "sheerforce",
}
SKILL_ICONS = {"basic": "basicattack", "dodge": "dodge", "assist": "assistattack", "special": "specialattack",
               "chain": "chainattack", "ultimate": "ultimate", "core": "coreskill"}
MENU_ICONS = {"roster": "agents", "gear": "storagewengine", "teams": "interknot", "challenges": "combat",
              "invest": "storagematerials", "pulls": "signalsearch", "data": "options", "discs": "storagedrivedisc"}
MODE_ICONS = {"deadly": "deadlyassault", "shiyu": "shiyudefense", "hunt": "notorioushunt"}
NOT_USED = [  # folders the app has no place for (yet); listed in the report so nothing looks forgotten
    "Agent Splash Arts", "Playable Agent Splash Arts", "Skins", "Multi-Forms separated", "W-Engine Splash Arts",
    "Mindscape Cinema", "Mindscape Art Background", "Enemy Type Icons",
]
ENEMY_SKIP = {"enemyiconbackgrounds", "enemytypeicons"}  # folders under "Enemies" that hold no portraits
CARD_KINDS = ("notorioushunt", "boss", "elite", "normal")  # the enemy card backgrounds


USED = set()  # source files that made it into the app


class Folder:
    """The images of every sub-folder with one of the given names, indexed by normalized file name."""

    def __init__(self, src, names, strip=ICON_AFFIX):
        self.names = names
        self.files = {}
        want = {norm(n) for n in names}
        for d, _, files in os.walk(src):
            if norm(os.path.basename(d)) not in want:
                continue
            for f in sorted(files):
                if f.lower().endswith(EXTS):
                    stem = os.path.splitext(f)[0]
                    key = norm(re.sub(strip, "", stem, flags=re.I)) if strip else norm(stem)
                    self.files.setdefault(key, os.path.join(d, f))
    def find(self, *names):
        for n in names:
            p = self.files.get(norm(n)) if n else None
            if p:
                USED.add(p)
                return p
        return None


class Bag:
    """Files found some other way, so the report can still list the ones that weren't used."""

    def __init__(self, files):
        self.files = files


def enemy_files(src):
    """Enemy portraits: the pictures in any folder named "Enemies" (at any depth) or "... Bosses",
    except the card backgrounds and type icons. Returns [(path, from a Notorious Hunt folder)]."""
    out = []
    for d, _, files in os.walk(src):
        parts = [norm(x) for x in os.path.relpath(d, src).split(os.sep)]
        if parts[-1] in ENEMY_SKIP or not ("enemies" in parts or parts[-1].endswith("bosses")):
            continue
        nh = any("notorioushunt" in x for x in parts)
        out += [(os.path.join(d, f), nh) for f in sorted(files) if f.lower().endswith(EXTS)]
    return out


def on_card(portrait, card):
    """A transparent enemy portrait on its card background, as the game shows enemies."""
    if card is None:
        return portrait
    out = card.copy()
    W, H = out.size
    p = portrait
    if p.size != out.size:
        # The portraits are drawn for these cards (a few pixels larger): centre them. Other sizes are fitted.
        if abs(p.width - W) > 24 or abs(p.height - H) > 24:
            p = fit(p, W, H)
        if p.width > W or p.height > H:
            l, t = max(0, (p.width - W) // 2), max(0, (p.height - H) // 2)
            p = p.crop((l, t, l + min(W, p.width), t + min(H, p.height)))
        canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        canvas.paste(p, ((W - p.width) // 2, H - p.height), p)  # bottom-centred
        p = canvas
    out.alpha_composite(p)
    return out


class Writer:
    def __init__(self, out):
        self.out = out
        self.n = 0
        self.bytes = 0

    def save(self, im, rel, lossless=False):
        path = os.path.join(self.out, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        im.save(path, "WEBP", quality=82, method=6, lossless=lossless)
        self.n += 1
        self.bytes += os.path.getsize(path)
        return rel


def load(path, sheet=False):
    im = Image.open(path)
    im.load()
    im = im.convert("RGBA")
    w, h = im.size
    # Expert Challenge / Notorious Hunt materials are turntable sprite sheets: 256 px frames.
    if sheet and w >= 1024 and w % 256 == 0 and h % 256 == 0:
        im = im.crop((0, 0, 256, 256))
    return im


def trim(im):
    box = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    return im.crop(box) if box else im


def square(im, size):
    w, h = im.size
    s = max(w, h)
    canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    canvas.paste(im, ((s - w) // 2, (s - h) // 2))
    return canvas.resize((min(size, s), min(size, s)), Image.LANCZOS)


def fit(im, max_w, max_h):
    im = im.copy()
    im.thumbnail((max_w, max_h), Image.LANCZOS)
    return im


def read_game(path):
    txt = open(path, encoding="utf-8").read()
    start = txt.index("=", txt.index("window.ZZZ_GAME")) + 1
    return json.loads(txt[start:].strip().rstrip(";"))


def material_names(G):
    """Every item name the cost tables can show, with the agents that need it."""
    T = G["costs"]
    names = {}
    def add(n, who=None):
        names.setdefault(n, set())
        if who:
            names[n].add(who)
    add("Dennies")
    add("Hamster Cage Pass")
    for kind in ("agent", "engine"):
        for n, _ in T["expItems"][kind]:
            add(n)
    for table in ("sealNames", "chipNames", "componentNames"):
        for lst in T[table].values():
            for n in lst:
                add(n)
    for a in G["agents"]:
        for k in ("expert", "boss", "potential"):
            n = (a.get("mats") or {}).get(k)
            if n:
                add(n, a["name"])
    for n in EXTRA_MATERIALS:
        add(n)
    return names


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("src", help='your local copy of the "ZZZ Useful pngs" folder')
    ap.add_argument("--game", default=os.path.join(ROOT, "data", "game-data.js"))
    ap.add_argument("--out", default=os.path.join(ROOT, "assets", "img"))
    ap.add_argument("--manifest", default=os.path.join(ROOT, "data", "assets.js"))
    ap.add_argument("--report", default=os.path.join(ROOT, "assets", "MISSING.md"))
    args = ap.parse_args()
    if not os.path.isdir(args.src):
        sys.exit(f"Not a folder: {args.src}")

    G = read_game(args.game)
    if os.path.isdir(args.out):
        shutil.rmtree(args.out)  # rebuilt from scratch so removed pictures don't linger
    W = Writer(args.out)
    M = {"v": 1, "base": "assets/img/"}
    missing = {}  # category -> [(name, note)]
    folders = []

    def F(*names, strip=ICON_AFFIX):
        f = Folder(args.src, names, strip)
        folders.append(f)
        return f

    def miss(cat, name, note=""):
        missing.setdefault(cat, []).append((name, note))

    # Agents: 128 px avatars (shown up to 64 px).
    f = F("Agent Avatars")
    M["agents"] = {}
    for a in G["agents"]:
        p = f.find(a["name"], a.get("fullName"), a["key"], *AGENT_ALIASES.get(a["key"], []))
        if p:
            M["agents"][a["key"]] = W.save(square(load(p), 128), f"agents/{a['key']}.webp")
        else:
            miss("Agent avatars", a["name"])

    # Gear and Bangboo: trimmed square thumbnails.
    for cat, folder, items, size, label in (
        ("engines", "W-Engine Icons", G["engines"], 96, "W-Engine icons"),
        ("discs", "Drive Discs", G["discSets"], 80, "Drive Disc icons"),
        ("bangboo", "Bangboo", G["bangboo"], 96, "Bangboo"),
    ):
        f = F(folder)
        M[cat] = {}
        for it in items:
            p = f.find(it["name"])
            if p:
                M[cat][str(it["id"])] = W.save(square(trim(load(p)), size), f"{cat}/{it['id']}.webp")
            else:
                miss(label, it["name"])

    # Factions.
    f = F("Factions")
    M["factions"] = {}
    for name in sorted({a.get("faction") for a in G["agents"] if a.get("faction")}):
        p = f.find(name, *FACTION_ALIASES.get(name, []))
        if p:
            M["factions"][norm(name)] = W.save(square(trim(load(p)), 64), f"factions/{norm(name)}.webp")
        else:
            miss("Faction icons", name)

    # Elements (+ variants such as Frost or Auric Ink), specialties, ranks.
    f = F("Attributes", "Miscellaneous UI Icons")
    M["elements"] = {}
    variants = sorted({a.get("elementVariant") for a in G["agents"] if a.get("elementVariant")})
    for key, name in [(k, v["name"]) for k, v in G["elements"].items()] + [(norm(v), v) for v in variants]:
        p = f.find(name, key)
        if p:
            M["elements"][key] = W.save(square(trim(load(p)), 40), f"elements/{norm(key)}.webp")
        else:
            miss("Element icons", name)
    f = F("Specialties")
    M["specialties"] = {}
    for key, s in G["specialties"].items():
        p = f.find(s["name"], key)
        if p:
            M["specialties"][key] = W.save(square(trim(load(p)), 40), f"specialties/{key}.webp")
        else:
            miss("Specialty icons", s["name"])
    f = F("Rank Icons")
    M["ranks"], M["bangbooRanks"] = {}, {}
    for r in ("S", "A", "B"):
        p = f.find("AgentRank_" + r)
        if p:
            M["ranks"][r] = W.save(square(trim(load(p)), 40), f"ranks/{r.lower()}.webp")
        else:
            miss("Rank icons", "Agent rank " + r)
        p = f.find("Bangboo_Rank_" + r)
        if p:
            M["bangbooRanks"][r] = W.save(square(trim(load(p)), 40), f"ranks/bangboo-{r.lower()}.webp")
        else:
            miss("Rank icons", "Bangboo rank " + r)

    # Glyphs: stats and menu icons are white shapes (the app tints them), the rest are badges.
    def glyphs(cat, folder_names, mapping, size, label, do_trim=False, strip=ICON_AFFIX):
        f = F(*folder_names, strip=strip)
        M[cat] = {}
        files = {}
        for key, icon in mapping.items():
            p = f.find(icon)
            if not p:
                miss(label, key)
                continue
            if icon not in files:
                im = load(p)
                files[icon] = W.save(square(trim(im) if do_trim else im, size), f"{cat}/{icon}.webp", lossless=True)
            M[cat][key] = files[icon]

    stat_keys = {k: v for k, v in STAT_ICONS.items() if k in G["statLabels"] or k == "sheer_force"}
    glyphs("stats", ["Stat Icons"], stat_keys, 32, "Stat icons", strip=r"^Icon_Stat_")
    for k in G["elements"]:  # element DMG bonus -> element icon
        if k in M["elements"] and f"{k}_dmg" in G["statLabels"]:
            M["stats"][f"{k}_dmg"] = M["elements"][k]
    glyphs("skills", ["Combat UI", "Miscellaneous UI Icons"], SKILL_ICONS, 40, "Skill icons")
    glyphs("core", ["Core Skill Icons"], {L: "coreskill" + L.lower() for L in "ABCDEF"}, 40, "Core skill icons",
           strip=r"^Icon_|_")
    glyphs("hit", ["Miscellaneous UI Icons"], {h: norm(h) for h in ("Slash", "Strike", "Pierce")}, 32, "Hit type icons")
    glyphs("menu", ["Menu Icons", "Miscellaneous UI Icons"], MENU_ICONS, 40, "Menu icons", do_trim=True)
    f = F("Game Mode Icons")
    M["modes"] = {}
    for key, icon in MODE_ICONS.items():
        p = f.find(icon)
        if p:
            M["modes"][key] = W.save(fit(trim(load(p)), 160, 64), f"modes/{key}.webp")
        else:
            miss("Game mode icons", key)

    # Materials: everything the cost tables can list.
    f = F("Materials", "Expert Challenge", "Notorious Hunt", "Currency")
    sheets = {p for p in f.files.values() if norm(os.path.basename(os.path.dirname(p))) in ("expertchallenge", "notorioushunt")}
    M["materials"] = {}
    saved = {}
    mat_names = material_names(G)
    for name, who in sorted(mat_names.items()):
        tries, n = [name], name
        for pat, rep in MATERIAL_ALIASES:
            n = re.sub(pat, rep, n)
            tries.append(n)
        p = f.find(*tries)
        if p:
            if p not in saved:
                saved[p] = W.save(square(trim(load(p, sheet=p in sheets)), 64),
                                  f"materials/{norm(os.path.splitext(os.path.basename(p))[0])}.webp")
            M["materials"][norm(name)] = saved[p]
        else:
            miss("Materials", name, ", ".join(sorted(who)))

    # Placeholder for items that have no picture yet: the game's own "unknown" icon.
    f = F("Miscellaneous UI Icons")
    M["ui"] = {}
    p = f.find("Unknown")
    if p:
        M["ui"]["unknown"] = W.save(square(load(p), 64), "ui/unknown.webp")

    # Enemies: portraits for the challenge planner, on the card background of their class
    # (a Notorious Hunt folder gets the Notorious Hunt card; otherwise boss, elite or normal).
    f = F("Enemy Icon Backgrounds", strip=r"^Infobox_Background_|_Enemy$")
    cards = {}
    for kind in CARD_KINDS:
        p = f.find(kind)
        if p:
            cards[kind] = load(p)
        else:
            miss("Enemy card backgrounds", kind)
    found = enemy_files(args.src)
    folders.append(Bag({p: p for p, _ in found}))
    enemies = {norm(e["name"]): e["name"] for e in G["enemies"]}
    tier = {norm(e["name"]): e.get("tier") for e in G["enemies"]}
    M["bosses"] = {}
    for p, nh in found:
        stem = os.path.splitext(os.path.basename(p))[0]
        targets = [norm(t) for t in [stem] + BOSS_ALIASES.get(stem, []) if norm(t) in enemies]
        targets = [t for t in targets if t not in M["bosses"]]
        if targets:
            USED.add(p)
            kind = "notorioushunt" if nh else tier.get(targets[0]) if tier.get(targets[0]) in ("boss", "elite") else "normal"
            rel = W.save(fit(on_card(load(p), cards.get(kind)), 144, 200), f"bosses/{targets[0]}.webp")
            for t in targets:
                M["bosses"][t] = rel
    # Deadly Assault's "Integrated - X" is the boss X, so it shares X's portrait
    # ("Integrated - Heretic Jester" uses "Sacrifice - Heretic Jester").
    for k, name in sorted(enemies.items()):
        if k not in M["bosses"] and name.startswith("Integrated - "):
            base = norm(name[len("Integrated - "):])
            same = sorted(b for b in M["bosses"] if b.endswith(base))
            if same:
                M["bosses"][k] = M["bosses"][same[0]]
    tier = {norm(e["name"]): e.get("tier") for e in G["enemies"]}
    for k, name in sorted(enemies.items(), key=lambda kv: kv[1]):
        if k not in M["bosses"]:
            miss("Enemy portraits", name, tier.get(k) or "")

    # Manifest.
    os.makedirs(os.path.dirname(args.manifest), exist_ok=True)
    with open(args.manifest, "w", encoding="utf-8") as fh:
        fh.write('/* GENERATED by tools/import-images.py from the "ZZZ Useful pngs" folder - do not edit by hand. */\n')
        fh.write("window.ZZZ_ASSETS = " + json.dumps(M, sort_keys=True, separators=(",", ":")) + ";\n")

    # Report.
    lines = ["# Pictures: what's missing", "",
             "Generated by `tools/import-images.py`. Run it again after adding pictures to the folder.", "",
             f"{W.n} pictures imported ({W.bytes // 1024} KB).", ""]
    counts = [("Agent avatars", len(G["agents"]), len(M["agents"])),
              ("W-Engine icons", len(G["engines"]), len(M["engines"])),
              ("Drive Disc icons", len(G["discSets"]), len(M["discs"])),
              ("Bangboo", len(G["bangboo"]), len(M["bangboo"])),
              ("Faction icons", len({a.get('faction') for a in G['agents'] if a.get('faction')}), len(M["factions"])),
              ("Materials", len(mat_names), len(M["materials"])),
              ("Enemy portraits", len(enemies), len(M["bosses"]))]
    lines += ["| Pictures | The app uses | Found | Missing |", "|---|---:|---:|---:|"]
    lines += [f"| {c} | {n} | {g} | {n - g} |" for c, n, g in counts]
    lines += [""]
    for cat, items in missing.items():
        if cat == "Enemy portraits":
            continue
        lines += [f"## Missing: {cat}", ""]
        lines += [f"- {n}" + (f" (needed by {note})" if note else "") for n, note in items]
        lines += [""]
    if "Enemy portraits" in missing:
        lines += ["## Missing: enemy portraits", "",
                  "A portrait shows next to the enemy picker in Challenges. Bosses matter most.", ""]
        for label, pick in (("Bosses", lambda t: t == "boss"), ("Other enemies", lambda t: t != "boss")):
            names = [n for n, t in missing["Enemy portraits"] if pick(t)]
            if names:
                lines += [f"**{label}** ({len(names)}): " + ", ".join(names), ""]
    seen = {}
    for f in folders:
        for p in f.files.values():
            if p not in USED:
                seen.setdefault(os.path.basename(os.path.dirname(p)), set()).add(os.path.basename(p))
    if seen:
        lines += ["## Files the app didn't use", ""]
        lines += [f"- **{d}**: {', '.join(sorted(fs))}" for d, fs in sorted(seen.items())]
        lines += [""]
    lines += ["## Folders the app doesn't use (yet)", "", ", ".join(NOT_USED) + ".", ""]
    os.makedirs(os.path.dirname(args.report), exist_ok=True)
    open(args.report, "w", encoding="utf-8").write("\n".join(lines))

    print(f"{W.n} pictures, {W.bytes // 1024} KB -> {os.path.relpath(args.out, ROOT)}")
    for c, n, g in counts:
        print(f"  {c:18} {g:4} / {n}")
    print(f"Report: {os.path.relpath(args.report, ROOT)}  Manifest: {os.path.relpath(args.manifest, ROOT)}")


if __name__ == "__main__":
    main()
