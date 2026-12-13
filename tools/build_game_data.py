#!/usr/bin/env python3
"""
Builds data/game-data.js for the ZZZ Team Optimizer from public community datasets.

Nothing here is hand-curated opinion: it is the game's own data (roster, kits,
W-Engines, Drive Disc sets, Bangboo, enemies, upgrade costs, banner history).
Opinions (tiers, roles, synergies) live in data/meta.js instead.

Sources (clone them anywhere and point the flags at them):
  --enka      https://github.com/EnkaNetwork/API-docs          (store/zzz, tooltip-data/zzz/EN)
  --hakushin  https://github.com/Genshin-Optimizer/zzz-hakushin-data
  --gacha     https://github.com/GachaPoint/GachaPoint-Data     (banner history, standard pools)
  --calc      https://github.com/natanarcosta/zzz-calc          (src/data/game-data.json: material names)

Usage (tools/update-data.sh fetches the sources and runs this for you):
  python3 tools/build_game_data.py --enka .sources/api-docs --hakushin .sources/zzz-hakushin-data \
      --gacha .sources/gachapoint-data --calc .sources/zzz-calc [--today 2026-12-11]

Standard library only. Output is deterministic for the same inputs.
"""
import argparse
import datetime as dt
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# --------------------------------------------------------------------------------------
# Static vocab
# --------------------------------------------------------------------------------------

ELEMENTS = {
    # key: (display name, chip word, color, enka/hakushin aliases)
    "physical": ("Physical", "Physical", "#f0d12b", {"Physics", "Physical"}),
    "fire": ("Fire", "Burn", "#ff5521", {"Fire"}),
    "ice": ("Ice", "Freeze", "#98eff0", {"Ice"}),
    "electric": ("Electric", "Shock", "#2eb6ff", {"Elec", "Electric"}),
    "ether": ("Ether", "Ether", "#fe437e", {"Ether"}),
    "wind": ("Wind", "Wind", "#5ee5a5", {"Wind"}),
    "lumiflux": ("Lumiflux", "Lumiflux", "#ffe9a8", {"Lumiflux", "Lumen"}),
}
ELEMENT_BY_ALIAS = {a: k for k, v in ELEMENTS.items() for a in v[3]}

SPECIALTIES = {
    # key: (display, [seal tier1, tier2, tier3], [component tier1, tier2, tier3])
    "attack": ("Attack", ["Basic Offense Certification Seal", "Advanced Offense Certification Seal", "Pioneer's Certification Seal"]),
    "stun": ("Stun", ["Basic Stun Certification Seal", "Advanced Stun Certification Seal", "Buster Certification Seal"]),
    "anomaly": ("Anomaly", ["Basic Anomaly Certification Seal", "Advanced Anomaly Certification Seal", "Controller Certification Seal"]),
    "support": ("Support", ["Basic Support Certification Seal", "Advanced Support Certification Seal", "Ruler Certification Seal"]),
    "defense": ("Defense", ["Basic Defense Certification Seal", "Advanced Defense Certification Seal", "Defender Certification Seal"]),
    "rupture": ("Rupture", ["Basic Rupture Certification Seal", "Advanced Rupture Certification Seal", "Arbiter Certification Seal"]),
    "armorer": ("Armorer", ["Basic Armorer Certification Seal", "Advanced Armorer Certification Seal", "Bladebearer Certification Seal"]),
}
SPECIALTY_BY_NAME = {v[0]: k for k, v in SPECIALTIES.items()}
SPECIALTY_BY_NAME["Defence"] = "defense"

# Disc / stat property ids -> app stat keys
PROP_KEYS = {
    11102: "hp_pct", 11103: "hp", 12102: "atk_pct", 12103: "atk", 12202: "impact_pct",
    13102: "def_pct", 13103: "def", 20103: "crit_rate", 21103: "crit_dmg", 23103: "pen_ratio",
    23203: "pen", 30502: "energy_regen", 31203: "anomaly_prof", 31402: "anomaly_mastery",
    31503: "physical_dmg", 31603: "fire_dmg", 31703: "ice_dmg", 31803: "electric_dmg",
    31903: "ether_dmg", 32303: "wind_dmg", 13101: "base_def", 12101: "base_atk",
}
STAT_LABELS = {
    "hp_pct": "HP%", "hp": "HP", "atk_pct": "ATK%", "atk": "ATK", "impact_pct": "Impact%",
    "def_pct": "DEF%", "def": "DEF", "crit_rate": "CRIT Rate", "crit_dmg": "CRIT DMG",
    "pen_ratio": "PEN Ratio", "pen": "PEN", "energy_regen": "Energy Regen%",
    "anomaly_prof": "Anomaly Proficiency", "anomaly_mastery": "Anomaly Mastery%",
    "physical_dmg": "Physical DMG%", "fire_dmg": "Fire DMG%", "ice_dmg": "Ice DMG%",
    "electric_dmg": "Electric DMG%", "ether_dmg": "Ether DMG%", "wind_dmg": "Wind DMG%",
    "lumiflux_dmg": "Lumiflux DMG%", "base_def": "Base DEF", "base_atk": "Base ATK",
}
ELEMENT_DMG = ["physical_dmg", "fire_dmg", "ice_dmg", "electric_dmg", "ether_dmg", "wind_dmg", "lumiflux_dmg"]
VALID_MAINS = {
    4: ["hp_pct", "atk_pct", "def_pct", "crit_rate", "crit_dmg", "anomaly_prof"],
    5: ["hp_pct", "atk_pct", "def_pct", "pen_ratio"] + ELEMENT_DMG,
    6: ["hp_pct", "atk_pct", "def_pct", "anomaly_mastery", "impact_pct", "energy_regen"],
}
SKILL_TYPES = {0: "basic", 1: "special", 2: "dodge", 3: "chain", 5: "core", 6: "assist"}

STANDARD_S_FULLNAMES = None  # filled from GachaPoint

# Name aliases used by banner data -> canonical agent full names
BANNER_ALIASES = {
    "Anby (Soldier 0)": "Soldier 0 - Anby",
    "Asahina Harumasa": "Asaba Harumasa",
    "Orphie": "Orphie Magnusson & Magus",
    "Orphie Magnusson and Magus": "Orphie Magnusson & Magus",
    "Starlight - Billy Kid": "Starlight - Billy",
    "Lucia Elowen": "Lucia Elowen",
    "Yanagi": "Tsukishiro Yanagi",
    "Evelyn": "Evelyn Chevalier",
    "Lucy": "Luciana de Montefio",
    "Alexandrina Sebastiane": "Alexandrina Sebastiane",
}

LAUNCH_AGENTS = {1011, 1021, 1031, 1041, 1061, 1081, 1101, 1111, 1121, 1131, 1141, 1151, 1181, 1191, 1211, 1241, 1281}

TAG_RE = re.compile(r"<(?:/?color[^>]*|/?Term[^>]*|/?b|/?i|/?u)>")
ICON_RE = re.compile(r"<IconMap:Icon_([A-Za-z]+)>")
ICON_WORDS = {
    "Normal": "[Basic]", "Special": "[Special]", "SpecialReady": "[EX Special]", "Evade": "[Dodge]",
    "Switch": "[Switch]", "UltimateReady": "[Ultimate]", "Ultimate": "[Ultimate]",
}


def clean(s):
    if s is None:
        return ""
    s = ICON_RE.sub(lambda m: ICON_WORDS.get(m.group(1), ""), s)
    s = re.sub(r"<IconMap:[^>]*>", "", s)
    s = TAG_RE.sub("", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace(" ", " ").replace("\r", "")
    s = re.sub(r"[ \t]+\n", "\n", s)
    return s.strip()


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def slug(name):
    s = name.lower().replace("&", "and")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


# --------------------------------------------------------------------------------------
# Builders
# --------------------------------------------------------------------------------------

def build_costs(hak_char_any, hak_weapons_by_rarity):
    """Exact upgrade costs. The tables are identical for every agent (verified across all
    65 agents in the source data); W-Engine tables differ only by rarity."""
    d = hak_char_any
    exp = d["LevelEXP"]  # exp needed to go from level i+1 -> i+2 (index 0 = 1->2); last = 0
    promotions = []
    for k in sorted(d["Level"], key=int):
        lv = d["Level"][k]
        mats = lv.get("Materials", {})
        if not mats:
            continue
        den = mats.get("10", 0)
        seal = [(int(i), c) for i, c in mats.items() if i != "10"]
        tier = None
        cnt = 0
        if seal:
            iid, cnt = seal[0]
            tier = (iid // 10) % 10  # 1002{tier}{spec}
        promotions.append({"atLevel": lv["LevelMax"], "newCap": lv["LevelMax"] + 10, "dennies": den, "sealTier": tier, "seals": cnt})
    # Skill costs (from any normal skill)
    sk = d["Skill"]["Basic"]["Material"]
    skill = []
    req = {1: 15, 2: 15, 3: 25, 4: 25, 5: 35, 6: 35, 7: 45, 8: 45, 9: 55, 10: 55, 11: 60}
    for k in sorted(sk, key=int):
        m = sk[k]
        if not m:
            continue
        den = m.get("10", 0)
        chips = [(int(i), c) for i, c in m.items() if i not in ("10", "100941")]
        iid, cnt = chips[0]
        tier = (iid // 10) % 10  # 1001{tier}{elem}
        skill.append({"toLevel": int(k) + 1, "reqAgentLevel": req.get(int(k), 60), "dennies": den, "chipTier": tier, "chips": cnt, "hamster": m.get("100941", 0)})
    core = []
    pm = d["Passive"]["Materials"]
    core_req = {1: 15, 2: 25, 3: 35, 4: 45, 5: 55, 6: 60}
    for k in sorted(pm, key=int):
        m = pm[k]
        boss = sum(c for i, c in m.items() if i.startswith("1100"))
        expert = sum(c for i, c in m.items() if i.startswith("1105"))
        core.append({"toLevel": int(k), "letter": "ABCDEF"[int(k) - 1], "reqAgentLevel": core_req[int(k)], "dennies": m.get("10", 0), "expert": expert, "boss": boss})

    eng_exp = {}
    eng_promo = {}
    for rar, w in hak_weapons_by_rarity.items():
        lv = w["Level"]
        eng_exp[rar] = [lv[str(i)]["Exp"] for i in range(0, 60)] if "0" in lv else []
        stages = []
        caps = [10, 20, 30, 40, 50]
        for idx, part in enumerate(w["Materials"].split("|")):
            den = 0
            comp_tier = None
            comp = 0
            for kv in part.split(","):
                i, c = kv.split(":")
                i, c = int(i), int(c)
                if i == 10:
                    den = c
                else:
                    comp_tier = (i // 10) % 10
                    comp = c
            stages.append({"atLevel": caps[idx], "newCap": caps[idx] + 10, "dennies": den, "componentTier": comp_tier, "components": comp})
        eng_promo[rar] = stages
    return {
        "agentExp": exp[:59],
        "agentPromotions": promotions,
        "skill": skill,
        "core": core,
        "engineExp": eng_exp,
        "enginePromotions": eng_promo,
        "expItems": {
            "agent": [["Senior Investigator Log", 3000], ["Official Investigator Log", 600], ["Trainee Investigator Log", 100]],
            "engine": [["W-Engine Energy Module", 3000], ["W-Engine Power Supply", 600], ["W-Engine Battery", 100]],
        },
        "notes": [
            "Leveling with EXP items costs no Dennies; Dennies are spent on promotions, skills, Core Skill and W-Engine promotions.",
            "Material synthesis: 3 lower-tier chips/seals/components craft 1 higher tier (and 1 higher can be broken into 3 lower).",
            "Skill Lv 12 needs 1 Hamster Cage Pass per skill (5 per agent).",
        ],
    }


def chip_names(elem_key):
    word = ELEMENTS[elem_key][1]
    return [f"Basic {word} Chip", f"Advanced {word} Chip", f"Specialized {word} Chip"]


def component_names(spec_key):
    disp = SPECIALTIES[spec_key][0]
    return [f"{disp} Component", f"Reinforced {disp} Component", f"Specialized {disp} Component"]


def parse_condition(text):
    """Turn an Additional Ability condition sentence into a structured rule.
    Example: 'When another character in your squad is a Stun or Support character, or shares the same Faction:'"""
    first = text.split("\n")[0]
    m = re.match(r"When (?:another|there(?:'s| is| are)) .*?:", first)
    cond = first if not m else m.group(0)
    low = cond.lower()
    specs = [k for k, (disp, _seals) in SPECIALTIES.items() if re.search(r"\b" + disp.lower() + r"\b", low)]
    rule = {
        "text": cond.rstrip(":"),
        "specialties": specs,
        # "shares the same Attribute or Faction" names both, so look for each word after "same"
        "sameAttribute": bool(re.search(r"same (?:\w+ or )?attribute", low)),
        "sameFaction": bool(re.search(r"same (?:\w+ or )?faction", low)),
        "defensiveAssist": ("defensive assist" in low),
    }
    m2 = re.search(r"another (\w+) character is in your squad", low)
    if m2 and m2.group(1).capitalize() in SPECIALTY_BY_NAME:
        rule["specialties"] = [SPECIALTY_BY_NAME[m2.group(1).capitalize()]]
    return rule


def parse_bangboo_condition(text):
    low = text.lower()
    rule = {"text": text.split(":")[0]}
    m = re.search(r"at least (\d+|one|two) (.+?) characters?", low)
    if m:
        n = {"one": 1, "two": 2}.get(m.group(1), None) or int(m.group(1))
        what = m.group(2).strip()
        rule["count"] = n
        for k, v in ELEMENTS.items():
            if what.startswith(v[0].lower() + " attribute"):
                rule["element"] = k
        specs = [k for k, (disp, _s) in SPECIALTIES.items() if re.search(r"\b" + disp.lower() + r"\b", what)]
        if "defense force" in what:
            specs = []
            rule["faction"] = "new eridu defense force"
        if len(specs) == 1:
            rule["specialty"] = specs[0]
        elif len(specs) > 1:
            rule["specialtyAny"] = specs
        if "pierce" in what:
            rule["hitType"] = "Pierce"
        if not any(k in rule for k in ("element", "specialty", "specialtyAny", "hitType", "faction")):
            rule["faction"] = what
    m = re.search(r"when there are (\d+) or more (.+?) characters", low)
    if m:
        rule["count"] = int(m.group(1))
        rule["faction"] = m.group(2).strip()
    m = re.search(r"another character in your squad is an? (.+?) character", low)
    if m:
        rule["count"] = 1
        rule["specialtyAny"] = [k for k, (disp, _s) in SPECIALTIES.items() if disp.lower() in m.group(1)]
    m = re.search(r"when ([a-z .'-]+?) (?:or ([a-z .'-]+?) )?(?:is|are) in (?:the|your) squad", low)
    if m and "count" not in rule:
        rule["agents"] = [x for x in (m.group(1), m.group(2)) if x]
    return rule


def build(args):
    E = args.enka
    H = args.hakushin
    store = os.path.join(E, "store", "zzz")
    tip = os.path.join(E, "tooltip-data", "zzz", "EN")
    locs = load(os.path.join(store, "locs.json"))["en"]
    e_avatars = load(os.path.join(store, "avatars.json"))
    e_weapons = load(os.path.join(store, "weapons.json"))
    e_equip = load(os.path.join(store, "equipments.json"))

    gp_sched = load(os.path.join(args.gacha, "banners_schedule.json"))
    gp_pools = load(os.path.join(args.gacha, "standard_pools.json"))["pools"]["2"]
    calc = load(os.path.join(args.calc, "src", "data", "game-data.json"))
    calc_by_name = {c["name"]: c for c in calc["characters"]}
    FULLNAME_FIX = {1281: "Piper Wheel"}
    # The source data files these as S-Ranks; the game shows a special rank.
    RARITY_FIX = {1551: "I"}  # Pyrois (the Proxy, given through the 3.0 story)

    today = args.today

    # ---------------- banners / patches ----------------
    zzz = [g for g in gp_sched["games"] if g["game_type"] == 2][0]
    patches = sorted(({"version": p["version"], "title": p["title"], "start": p["start_date"], "end": p["end_date"]} for p in zzz["patches"]), key=lambda p: p["start"])
    banners = []
    for b in sorted(zzz["banners"], key=lambda b: (b["start_date"], b["id"])):
        banners.append({
            "version": b["version"], "phase": b.get("phase"), "start": b["start_date"], "end": b.get("end_date"),
            "type": b["type"],
            # the app finds agents by their own names, so banner spellings are mapped (BANNER_ALIASES)
            "s": [BANNER_ALIASES.get(x, x) for x in b.get("featured_five_stars_en", [])],
            "a": [BANNER_ALIASES.get(x, x) for x in b.get("featured_four_stars_en", [])],
        })
    current_patch = None
    for p in patches:
        if p["start"] <= today <= p["end"]:
            current_patch = p["version"]
    std_s = set(gp_pools["agents_S"])
    std_a = set(gp_pools["agents_A"])
    std_engines = set(gp_pools["w_engines_S"]) | set(gp_pools["w_engines_A"])
    std_bangboo = set(gp_pools["bangboo_S"]) | set(gp_pools["bangboo_A"])

    # ---------------- agents ----------------
    hak_chars = {}
    for f in glob.glob(os.path.join(H, "character", "*.json")):
        d = load(f)
        if d["Id"] < 2000:
            hak_chars[d["Id"]] = d

    def name_matches(agent_full, agent_short, banner_name):
        bn = BANNER_ALIASES.get(banner_name, banner_name)
        cands = {agent_full, agent_short}
        if bn in cands:
            return True
        # "Nicole" vs "Nicole Demara", "Anton Ivanov" vs "Anton"
        if bn.split(" ")[0] == agent_short and " - " not in agent_short and "(" not in banner_name and bn != "Anby (Soldier 0)":
            # avoid matching "Anby" to Soldier 0/Billy to Starlight
            return agent_short not in ("Anby", "Billy") or bn in (agent_full, agent_short, agent_short + " Demara", agent_short + " Kid")
        return False

    # material id -> name, learned from every agent that has a name in the calculator data
    boss_names, expert_names = {}, {}
    for aid0, hd0 in hak_chars.items():
        pm0 = hd0["Passive"]["Materials"].get("6", {})
        c0 = calc_by_name.get(hd0["Name"]) or {}
        for i in pm0:
            if i.startswith("1100") and c0.get("bossMaterial"):
                boss_names.setdefault(int(i), c0["bossMaterial"])
            if i.startswith("1105") and c0.get("expertChallengeMaterial"):
                expert_names.setdefault(int(i), c0["expertChallengeMaterial"])

    agents = []
    sig_owner = {}
    for sid, ea in sorted(e_avatars.items(), key=lambda kv: int(kv[0])):
        aid = int(sid)
        hd = hak_chars.get(aid)
        if hd is None:
            print("WARN: no hakushin data for", aid, file=sys.stderr)
            continue
        tp = load(os.path.join(tip, "Avatars", f"{sid}.json"))
        short = locs.get(ea["Name"], tp["Name"])
        full = (hd.get("PartnerInfo") or {}).get("FullName") or short
        full = FULLNAME_FIX.get(aid, full)
        rarity = "S" if ea["Rarity"] == 4 else "A"
        elems = [ELEMENT_BY_ALIAS[x] for x in ea["ElementTypes"] if x in ELEMENT_BY_ALIAS]
        element = elems[0] if elems else "physical"
        if not elems:  # a new Attribute: add it to ELEMENTS (and the app's icons) before trusting this
            print(f"WARN: {short}: unknown Attribute {ea['ElementTypes']}, using physical", file=sys.stderr)
        special = [x for x in ea["ElementTypes"] if x not in ELEMENT_BY_ALIAS]
        variant = None
        se = hd.get("SpecialElementType")
        if isinstance(se, dict) and se.get("Title"):
            variant = clean(se.get("Title"))
        elif isinstance(se, dict):
            vals = [v for v in se.values() if isinstance(v, str)]
            variant = clean(vals[0]) if vals else None
        if not variant and special:
            variant = {"FireFrost": "Frost", "AuricEther": "Auric Ink", "ZhenZhenAssault": "Honed Edge", "GenesisFlare": "Genesis Flare"}.get(special[0], special[0])
        spec = SPECIALTY_BY_NAME.get(ea["ProfessionType"], ea["ProfessionType"].lower())
        if spec not in SPECIALTIES:  # a new Specialty: add it to SPECIALTIES (seal names) first
            print(f"WARN: {short}: unknown Specialty {ea['ProfessionType']}", file=sys.stderr)
        camp = list((hd.get("Camp") or {}).values())
        faction = camp[0] if camp else "Unknown"
        hit = list((hd.get("HitType") or {}).values())

        # banner history
        feats = []
        for b in banners:
            pool = b["s"] if rarity == "S" else b["a"]
            for n in pool:
                if name_matches(full, short, n):
                    feats.append(b)
                    break
        if aid in LAUNCH_AGENTS:
            release = "1.0"
        elif feats:
            release = feats[0]["version"]
        else:
            release = None
        if full in std_s or (rarity == "S" and short in std_s):
            btype = "standard"
        elif rarity == "A":
            btype = "standard"
        else:
            btype = "limited"
        upcoming = bool(feats) and all(b["start"] > today for b in feats)
        if upcoming:
            btype = "upcoming"
        if not feats and rarity == "S" and aid not in LAUNCH_AGENTS:
            btype = "free"  # never had a banner: given through story (e.g. Pyrois, 3.0 main story)
            release = release or "3.0"
        if aid in RARITY_FIX:
            rarity = RARITY_FIX[aid]
            if not feats:
                btype = "free"
        runs = []
        for b in feats:
            r = f'{b["version"]}' + (f'.{b["phase"]}' if b.get("phase") else "")
            if r not in runs:
                runs.append(r)

        # kit text
        cs = tp["CoreSkill"]
        core_levels = cs["UniqueSkill"]["DescriptionByLevel"]
        core_text = clean(core_levels[str(max(int(k) for k in core_levels))])
        add_title = clean(cs["MathSkill"].get("Title", "")).replace("Additional Ability: ", "")
        add_text = clean(cs["MathSkill"].get("Description", ""))
        minds = []
        for i in range(1, 7):
            t = tp["Talents"].get(str(i)) or {}
            minds.append({"title": clean(t.get("Title")), "desc": clean(t.get("Description"))})
        pot = []
        for pid in hd.get("Potential") or []:
            pdx = (hd.get("PotentialDetail") or {}).get(str(pid))
            if pdx:
                pot.append({"name": clean(pdx.get("LevelShowName")), "title": clean(pdx.get("Name")), "desc": clean(pdx.get("Desc"))})
        strategy = [clean(re.sub(r"<IconMap:[^>]*>", "", s)) for s in (hd.get("Strategy") or [])[1:]]
        sp = (hd.get("SkillPriority") or [{}])[0]
        skill_prio = {k: [SKILL_TYPES.get(x, str(x)) for x in sp.get(k, [])] for k in ("FirstPriority", "SecondPriority", "ThirdPriority")}
        fr = hd.get("FairyRecommend") or {}

        def pk(prop):
            return PROP_KEYS.get(prop, str(prop))
        rec = None
        if fr:
            # FairyRecommend layout (verified against several agents): AltBuild[0..2].PartSubList are
            # the accepted main stats of disc slots 4/5/6; AltBuild[i].SuitList are alternative
            # 4pc+2pc pairs; Part4/5/6 are only "featured stats" and NOT slot mains.
            alt = fr.get("AltBuild") or []
            mains = {}
            for i, slot in enumerate((4, 5, 6)):
                opts = [pk(x) for x in (alt[i].get("PartSubList", []) if i < len(alt) else [])]
                opts = [o for o in opts if o in VALID_MAINS[slot]]
                if not opts and fr.get(f"Part{slot}"):
                    o = pk(fr[f"Part{slot}"]["Prop"])
                    if o in VALID_MAINS[slot]:
                        opts = [o]
                mains[slot] = opts
            pairs = [[fr.get("Slot4"), fr.get("Slot2")]] if fr.get("Slot4") else []
            if fr.get("Slot4") and fr.get("SlotSub"):
                pairs.append([fr.get("Slot4"), fr.get("SlotSub")])
            for a in alt:
                sl = a.get("SuitList") or []
                if len(sl) == 2 and sl not in pairs:
                    pairs.append(sl)
            rec = {
                "four": fr.get("Slot4"), "two": fr.get("Slot2"), "twoAlt": fr.get("SlotSub"),
                "pairs": pairs,
                "mains": mains,
                "subs": [pk(x) for x in fr.get("PartSubList", [])],
            }
        pm6 = hd["Passive"]["Materials"].get("6", {})
        boss_id = next((int(i) for i in pm6 if i.startswith("1100")), None)
        expert_id = next((int(i) for i in pm6 if i.startswith("1105")), None)
        boss = boss_names.get(boss_id)
        expert = expert_names.get(expert_id)

        # level 60 base stats (no core skill bonuses) from Enka formula
        bp, gp, pp = ea["BaseProps"], ea.get("GrowthProps", {}), ea.get("PromotionProps", [])

        def stat60(pid):
            v = bp.get(pid, 0) + gp.get(pid, 0) * 59 / 10000
            if pp:
                v += pp[-1].get(pid, 0)
            return v
        base60 = {
            "hp": round(stat60("11101")), "atk": round(stat60("12101")), "def": round(stat60("13101")),
            "impact": bp.get("12201", 0), "critRate": bp.get("20101", 0) / 100, "critDmg": bp.get("21101", 0) / 100,
            "anomalyMastery": bp.get("31401", 0), "anomalyProf": bp.get("31201", 0), "energyRegen": bp.get("30501", 0) / 100,
        }
        sig_owner[ea.get("WeaponId")] = aid
        agents.append({
            "id": aid, "key": slug(short), "name": short, "fullName": full, "rarity": rarity,
            "element": element, "elementVariant": variant, "specialty": spec, "faction": faction,
            "hitTypes": hit, "release": release, "banner": btype, "runs": runs,
            "signature": ea.get("WeaponId"),
            "img": {"circle": ea.get("CircleIcon"), "role": ea.get("Image")},
            "accent": (ea.get("Colors") or {}).get("Accent"),
            "kit": {
                "core": {"title": clean(cs["UniqueSkill"].get("Title")).replace("Core Passive: ", ""), "desc": core_text},
                "additional": {"title": add_title, "desc": add_text, "rule": parse_condition(add_text)},
                "mindscapes": minds,
                "potential": pot,
                "strategy": strategy,
            },
            "skillPriority": {"first": skill_prio["FirstPriority"], "second": skill_prio["SecondPriority"], "third": skill_prio["ThirdPriority"]},
            "recBuild": rec,
            "mats": {
                "chips": chip_names(element), "seals": SPECIALTIES[spec][1] if spec in SPECIALTIES else [],
                "boss": boss or ("New %s Notorious Hunt material" % release if boss_id else None),
                "expert": ("Higher Dimensional Data: " + expert) if expert else ("New %s Expert Challenge material" % release if expert_id else None),
                "bossId": boss_id, "expertId": expert_id,
                "potential": ("Potential Silhouette: " + short) if pot else None,
            },
            "base60": base60,
        })

    # ---------------- W-Engines ----------------
    hak_w = load(os.path.join(H, "weapon.json"))
    engines = []
    weap_by_rar = {}
    for wid, ew in sorted(e_weapons.items(), key=lambda kv: int(kv[0])):
        tpath = os.path.join(tip, "Weapons", f"{wid}.json")
        if not os.path.exists(tpath):
            continue
        tw = load(tpath)
        hw = hak_w.get(wid, {})
        rar = {4: "S", 3: "A", 2: "B"}.get(ew["Rarity"], "B")
        if rar not in weap_by_rar:
            hfile = os.path.join(H, "weapon", f"{wid}.json")
            if os.path.exists(hfile):
                weap_by_rar[rar] = load(hfile)
        tal = tw.get("Talents") or {}
        name = tw.get("ItemName") or locs.get(ew["ItemName"], ew["ItemName"])
        spec = SPECIALTY_BY_NAME.get(ew["ProfessionType"], ew["ProfessionType"].lower())
        sec = ew["SecondaryStat"]
        sec_key = PROP_KEYS.get(sec["PropertyId"], str(sec["PropertyId"]))
        sec_val = sec["PropertyValue"] * 2.5  # level-60 value (5 promotions x +30%)
        if sec_key.endswith("_pct") or sec_key in ("crit_rate", "crit_dmg", "pen_ratio", "energy_regen", "anomaly_mastery"):
            sec_val = round(sec_val / 100, 1)
        else:
            sec_val = round(sec_val)
        main_key = PROP_KEYS.get(ew["MainStat"]["PropertyId"], "base_atk")
        engines.append({
            "id": int(wid), "name": name, "rarity": rar, "specialty": spec,
            "img": ew.get("ImagePath"),
            "mainStat": main_key, "base60": hw.get("atk"),
            "subStat": sec_key, "sub60": sec_val,
            "passive": {
                "title": clean((tal.get("1") or {}).get("Title")),
                "p1": clean((tal.get("1") or {}).get("Description")),
                "p5": clean((tal.get("5") or {}).get("Description")),
            },
            "signatureOf": sig_owner.get(int(wid)),
            "standard": name in std_engines,
        })

    # ---------------- Disc sets ----------------
    hak_eq = load(os.path.join(H, "equipment.json"))
    discs = []
    for sid, s in sorted(e_equip["Suits"].items(), key=lambda kv: int(kv[0])):
        tpath = os.path.join(tip, "Suits", f"{sid}.json")
        t = load(tpath) if os.path.exists(tpath) else {}
        hen = (hak_eq.get(sid) or {}).get("EN") or {}
        discs.append({
            "id": int(sid), "name": t.get("Name") or hen.get("name") or locs.get(s["Name"], s["Name"]),
            "two": clean((t.get("SetBonus") or {}).get("2") or hen.get("desc2")),
            "four": clean((t.get("SetBonus") or {}).get("4") or hen.get("desc4")),
            "img": s.get("Icon"),
        })

    # ---------------- Bangboo ----------------
    hak_b = load(os.path.join(H, "bangboo.json"))
    bangboo = []
    for bid, b in sorted(hak_b.items(), key=lambda kv: int(kv[0])):
        bfile = os.path.join(H, "bangboo", f"{bid}.json")
        if not os.path.exists(bfile):
            continue
        d = load(bfile)
        sk = d.get("Skill") or {}

        def last(x):
            lv = (x or {}).get("Level") or {}
            if not lv:
                return None
            L = lv[sorted(lv, key=int)[-1]]
            return {"name": clean(L.get("Name")), "desc": clean(L.get("Desc"))}
        a, p, c = last(sk.get("A")), last(sk.get("B")), last(sk.get("C"))
        if not a and not p:
            continue  # placeholder entries (e.g. story-only Bangboo)
        icon = b.get("icon") or ""
        icon_file = icon.split("/")[-1].replace(".png", "") if icon else None
        nm = d.get("Name") or b.get("EN")
        bangboo.append({
            "id": int(bid), "name": nm, "rarity": "S" if d.get("Rarity") == 4 else "A",
            "icon": icon_file, "active": a, "passive": p, "chain": c,
            "rule": parse_bangboo_condition(p["desc"].replace("Additional Ability ", "")) if p else None,
            "standard": nm in std_bangboo or (nm == "Robin" and "Robin (Bangboo)" in std_bangboo),
        })

    # ---------------- Enemies (elite + boss) ----------------
    hak_m = load(os.path.join(H, "monster.json"))
    enemies = []
    seen = set()
    for mid, m in sorted(hak_m.items(), key=lambda kv: int(kv[0])):
        if (m.get("rarity") or 0) < 3:
            continue
        mfile = os.path.join(H, "monster", f"{mid}.json")
        if not os.path.exists(mfile):
            continue
        d = load(mfile)
        infos = list((d.get("MonsterInfo") or {}).values())
        if not infos:
            continue
        el = infos[0].get("Element") or {}
        weak = sorted(ELEMENT_BY_ALIAS.get(k, k.lower()) for k, v in el.items() if v and v > 0)
        resist = sorted(ELEMENT_BY_ALIAS.get(k, k.lower()) for k, v in el.items() if v and v < 0)
        key = (m["EN"], tuple(weak), tuple(resist))
        if key in seen:
            continue
        seen.add(key)
        tags = infos[0].get("Tag") or []
        enemies.append({"id": int(mid), "name": m["EN"], "tier": "boss" if m.get("rarity") == 4 else "elite", "weak": weak, "resist": resist,
                        "tags": [t for t in tags if t in ("Large", "Boss", "Elite", "Human", "Mechanical", "Ethereal", "Organic", "Thren", "Robot", "Machine")]})

    # ---------------- costs ----------------
    any_char = hak_chars[1191]
    wr = {}
    for rar in ("S", "A", "B"):
        if rar in weap_by_rar:
            wr[rar] = weap_by_rar[rar]
    costs = build_costs(any_char, wr)
    costs["chipNames"] = {k: chip_names(k) for k in ELEMENTS}
    costs["sealNames"] = {k: v[1] for k, v in SPECIALTIES.items()}
    costs["componentNames"] = {k: component_names(k) for k in SPECIALTIES}

    out = {
        "meta": {
            "generatedAt": today,
            "gameVersion": current_patch,
            "patchTitle": next((p["title"] for p in patches if p["version"] == current_patch), None),
            "sources": {
                "enka": "https://github.com/EnkaNetwork/API-docs",
                "hakushin": "https://github.com/Genshin-Optimizer/zzz-hakushin-data (cache of api.hakush.in)",
                "banners": "https://github.com/GachaPoint/GachaPoint-Data",
                "materials": "https://github.com/natanarcosta/zzz-calc",
            },
            "imageBase": {"enka": "https://enka.network", "hakushin": "https://api.hakush.in/zzz/UI/"},
        },
        "elements": {k: {"name": v[0], "color": v[2]} for k, v in ELEMENTS.items()},
        "specialties": {k: {"name": v[0]} for k, v in SPECIALTIES.items()},
        "statLabels": STAT_LABELS,
        "validMains": {str(k): v for k, v in VALID_MAINS.items()},
        "agents": agents,
        "engines": engines,
        "discSets": discs,
        "bangboo": bangboo,
        "enemies": enemies,
        "costs": costs,
        "patches": patches,
        "banners": banners,
    }
    return out


def main():
    ap = argparse.ArgumentParser()
    src = os.environ.get("ZZZ_SOURCES", os.path.join(ROOT, ".sources"))
    ap.add_argument("--enka", default=os.path.join(src, "api-docs"))
    ap.add_argument("--hakushin", default=os.path.join(src, "zzz-hakushin-data"))
    ap.add_argument("--gacha", default=os.path.join(src, "gachapoint-data"))
    ap.add_argument("--calc", default=os.path.join(src, "zzz-calc"))
    ap.add_argument("--today", default=dt.date.today().isoformat())
    ap.add_argument("--out", default=os.path.join(ROOT, "data", "game-data.js"))
    args = ap.parse_args()
    data = build(args)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    with open(args.out, "w", encoding="utf-8") as f:
        f.write("/* GENERATED by tools/build_game_data.py - do not edit by hand. */\n")
        f.write("window.ZZZ_GAME = ")
        f.write(body)
        f.write(";\n")
    print(f"wrote {args.out}: {len(body)//1024} KiB, {len(data['agents'])} agents, {len(data['engines'])} engines, "
          f"{len(data['discSets'])} disc sets, {len(data['bangboo'])} bangboo, {len(data['enemies'])} enemies; game version {data['meta']['gameVersion']}")


if __name__ == "__main__":
    main()
