/*
 * Core: indexes game data + curated meta, resolves per-agent meta with defaults and user
 * overrides, and small shared helpers. Pure logic (no DOM) so it also runs under Node tests.
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});

  const DTYPE_BY_SPECIALTY = { attack: "crit", stun: "crit", support: "crit", defense: "crit", anomaly: "anomaly", rupture: "sheer", armorer: "sharp" };
  const DTYPES = ["crit", "anomaly", "sheer", "sharp"];
  const DTYPE_LABEL = { crit: "Attack (CRIT)", anomaly: "Anomaly", sheer: "Rupture (Sheer)", sharp: "Armorer (Sharp)" };
  const SKILLS = ["basic", "dodge", "assist", "special", "chain"];
  const SKILL_LABEL = { basic: "Basic Attack", dodge: "Dodge", assist: "Assist", special: "Special Attack", chain: "Chain / Ultimate", core: "Core Skill" };
  const CORE_LETTERS = ["0", "A", "B", "C", "D", "E", "F"];
  const TIER_ORDER = { "S+": 5, S: 4, A: 3, B: 2, C: 1 };

  const util = {
    clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
    round(v, d = 0) { const p = Math.pow(10, d); return Math.round(v * p) / p; },
    fmt(n) { return Math.round(n).toLocaleString("en-US"); },
    clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); },
    combos3(arr) {
      const out = [];
      for (let i = 0; i < arr.length; i++)
        for (let j = i + 1; j < arr.length; j++)
          for (let k = j + 1; k < arr.length; k++) out.push([arr[i], arr[j], arr[k]]);
      return out;
    },
    sum(arr, f = (x) => x) { let s = 0; for (const x of arr) s += f(x); return s; },
    byDesc(f) { return (a, b) => f(b) - f(a); },
    norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); },
  };

  /** Build all indexes. Called once at start-up and again whenever custom agents/overrides change. */
  let gameKeys = { elements: [], specialties: [] };
  function init(game, meta, user) {
    gameKeys = { elements: Object.keys(game.elements || {}), specialties: Object.keys(game.specialties || {}) };
    const D = {
      game, meta,
      elements: game.elements, specialties: game.specialties, statLabels: game.statLabels,
      validMains: game.validMains,
      agents: [], agentByKey: {}, agentById: {},
      engines: game.engines, engineById: {}, engineByName: {},
      discSets: game.discSets, discById: {}, discByName: {},
      bangboo: game.bangboo, bangbooById: {}, bangbooByName: {},
      enemies: game.enemies, enemyByName: {},
      costs: game.costs, banners: game.banners, patches: game.patches,
    };
    const custom = (user && user.customAgents) || [];
    const all = game.agents.concat(custom.filter((c) => c && c.key && !game.agents.some((a) => a.key === c.key)).map(normalizeCustomAgent));
    for (const a of all) { D.agents.push(a); D.agentByKey[a.key] = a; D.agentById[a.id] = a; }
    for (const e of game.engines) { D.engineById[e.id] = e; D.engineByName[util.norm(e.name)] = e; }
    for (const d of game.discSets) { D.discById[d.id] = d; D.discByName[util.norm(d.name)] = d; }
    for (const b of game.bangboo) { D.bangbooById[b.id] = b; D.bangbooByName[util.norm(b.name)] = b; }
    // Some names appear more than once (variants from other modes, often without weaknesses): keep the first.
    for (const e of game.enemies) if (!D.enemyByName[util.norm(e.name)]) D.enemyByName[util.norm(e.name)] = e;
    D.agentMeta = {};
    for (const a of D.agents) D.agentMeta[a.key] = resolveMeta(a, meta, (user && user.metaOverrides && user.metaOverrides[a.key]) || null);
    D.signatureOf = {};
    for (const a of D.agents) if (a.signature) D.signatureOf[a.signature] = a.key;
    ZZZ.D = D;
    computeReference();
    return D;
  }

  /** Fill in everything a hand-written agent may leave out, so the rest of the app can rely on it. */
  function normalizeCustomAgent(c) {
    let h = 0;
    for (const ch of String(c.key)) h = (h * 31 + ch.charCodeAt(0)) % 99991;
    const out = Object.assign({
      id: 900000 + h, rarity: "S", element: "physical", specialty: "attack", faction: "", hitTypes: [], release: "",
      banner: "limited", runs: [], signature: null, img: {}, accent: "#888", recBuild: null, mats: null,
    }, c, { custom: true });
    out.fullName = c.fullName || c.name;
    // hand-written: fall back to valid values so scoring and costs can rely on them
    const low = (v) => String(v || "").toLowerCase();
    out.element = gameKeys.elements.includes(low(out.element)) ? low(out.element) : "physical";
    out.specialty = gameKeys.specialties.includes(low(out.specialty)) ? low(out.specialty) : "attack";
    if (!["S", "A", "I"].includes(out.rarity)) out.rarity = "S";
    const kit = Object.assign({ core: {}, additional: {}, mindscapes: [], potential: [], strategy: [] }, c.kit || {});
    const add = Object.assign({ title: "", desc: "" }, kit.additional || {});
    const rule = Object.assign({ specialties: [], sameAttribute: false, sameFaction: false, defensiveAssist: false }, add.rule || {});
    if (!rule.text) {
      const parts = [];
      if (rule.specialties.length) parts.push("a " + rule.specialties.join(" or ") + " character");
      if (rule.sameAttribute) parts.push("a character with the same Attribute");
      if (rule.sameFaction) parts.push("a character from the same Faction");
      if (rule.defensiveAssist) parts.push("a Defensive Assist character");
      rule.text = parts.length ? "When the squad has " + parts.join(" or ") : "";
    }
    add.rule = rule;
    kit.additional = add;
    out.kit = kit;
    out.skillPriority = Object.assign({ first: [], second: [], third: [] }, c.skillPriority || {});
    return out;
  }

  /** Merge curated meta with defaults (so un-curated or custom agents still work). */
  function resolveMeta(a, meta, override) {
    const m = Object.assign({}, (meta.agents && meta.agents[a.key]) || a.meta || {}, override || {});
    const spec = a.specialty;
    const isDps = ["attack", "anomaly", "rupture", "armorer"].includes(spec);
    const top = a.rarity !== "A"; // S, or a special rank such as Pyrois's I
    const out = {
      t: m.t || (top ? "A" : "B"),
      dps: m.dps != null ? m.dps : isDps ? (top ? 70 : 48) : 0,
      sub: m.sub || 0,
      stun: m.stun != null ? m.stun : spec === "stun" ? (top ? 80 : 62) : 0,
      buf: m.buf || (spec === "support" ? [70, 65, 50, 40] : spec === "defense" ? [40, 35, 35, 35] : spec === "stun" ? [45, 10, 40, 35] : [0, 0, 0, 0]),
      elemBuf: m.elemBuf || {},
      sus: m.sus != null ? m.sus : spec === "defense" ? 60 : 0,
      field: m.field || (isDps ? "on" : "sup"),
      dual: !!m.dual,
      aoe: m.aoe != null ? m.aoe : 0.5,
      aaw: m.aaw != null ? m.aaw : isDps ? 0.15 : 0.3,
      stunw: m.stunw != null ? m.stunw : null,
      potw: m.potw != null ? m.potw : (a.kit && a.kit.potential && a.kit.potential.length ? 0.15 : 0),
      syn: m.syn || {},
      allSpec: m.allSpec || {},
      eng: m.eng || {},
      veil: !!m.veil,
      free: m.free || null,
      note: m.note || "",
      dtype: m.dtype || DTYPE_BY_SPECIALTY[spec] || "crit",
      curated: !!(meta.agents && meta.agents[a.key]),
    };
    let ms = m.ms;
    if (!ms) {
      const kind = out.dps > 0 ? "dps" : out.stun > 0 && spec === "stun" ? "stun" : "sup";
      const pool = a.rarity === "A" ? "A" : a.banner === "standard" ? "S" : "L";
      ms = kind + pool;
    }
    out.ms = Array.isArray(ms) ? ms : (meta.msProfiles && meta.msProfiles[ms]) || [6, 12, 16, 21, 24, 34];
    return out;
  }

  /** Pre-compute each carry's best achievable team multiplier (see team.js). */
  function computeReference() {
    if (ZZZ.team && ZZZ.team.computeQStar) ZZZ.team.computeQStar();
  }

  /** "Is this agent a limited S-Rank?" (the user's no-dupes rule applies to these). */
  function isLimitedS(a) { return a.rarity === "S" && a.banner !== "standard"; }

  function agentName(key) { const a = ZZZ.D.agentByKey[key]; return a ? a.name : key; }

  Object.assign(ZZZ, { init, util, resolveMeta, computeReference, isLimitedS, agentName,
    DTYPE_BY_SPECIALTY, DTYPES, DTYPE_LABEL, SKILLS, SKILL_LABEL, CORE_LETTERS, TIER_ORDER });
})(typeof window !== "undefined" ? window : globalThis);
