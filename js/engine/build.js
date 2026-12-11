/*
 * Build quality: turns what the user entered (level, skills, core, W-Engine, discs, mindscape)
 * into a single factor B (~0..1.1, where 1.0 = fully built at M0 with a signature-level engine)
 * plus a readable breakdown. The weights are deliberately simple and documented so they can be
 * tuned; they are a heuristic, not a damage simulator.
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});
  const { clamp } = ZZZ.util;

  const W_EXP = { level: 0.55, skills: 0.35, core: 0.3, engine: 0.3, discs: 0.45 };
  const ELEM_WORDS = ["Physical", "Fire", "Ice", "Electric", "Ether", "Wind", "Lumiflux"];

  function levelFactor(lvl) { return 0.15 + 0.85 * Math.pow((clamp(lvl, 1, 60) - 1) / 59, 1.2); }
  function skillLevelFactor(lv) { return (1 + 0.091 * (clamp(lv, 1, 16) - 1)) / (1 + 0.091 * 11); }
  function coreFactor(core) { return 0.6 + 0.4 * Math.pow(clamp(core, 0, 6) / 6, 0.9); }

  function skillWeights(a) {
    const w = { basic: 1, dodge: 1, assist: 1, special: 1, chain: 1 };
    const sp = a.skillPriority || {};
    for (const s of sp.third || []) if (w[s] != null) w[s] = 1;
    for (const s of sp.second || []) if (w[s] != null) w[s] = 2;
    for (const s of sp.first || []) if (w[s] != null) w[s] = 3;
    return w;
  }

  function skillsFactor(a, skills) {
    const w = skillWeights(a);
    let tw = 0, acc = 0;
    for (const s of ZZZ.SKILLS) { tw += w[s]; acc += w[s] * Math.log(skillLevelFactor((skills && skills[s]) || 1)); }
    return Math.exp(acc / tw);
  }

  /** Stats an agent wants (for judging an engine's secondary stat). */
  function wantedStats(a) {
    const rb = a.recBuild || {};
    const set = new Set(rb.subs || []);
    for (const s of [4, 5, 6]) for (const x of (rb.mains && rb.mains[s]) || []) set.add(x);
    return set;
  }

  /** How well a W-Engine suits an agent, 0..1 (signature = 1). Returns { fit, why }. */
  function engineFit(engineId, agentKey) {
    const D = ZZZ.D;
    const cfg = D.meta.engineFit;
    const a = D.agentByKey[agentKey];
    const e = D.engineById[engineId];
    if (!a || !e) return { fit: cfg.none, why: "No W-Engine" };
    if (a.signature === e.id) return { fit: 1, why: "Signature W-Engine" };
    const m = D.agentMeta[agentKey];
    if (m.eng && m.eng[e.name] != null) return { fit: m.eng[e.name], why: "Curated recommendation" };
    if (e.specialty !== a.specialty) {
      const fit = cfg.offSpec[e.rarity] + (wantedStats(a).has(e.subStat) ? cfg.statMatch : 0);
      return { fit, why: "Different Specialty: passive inactive, stats only" };
    }
    let fit = cfg.sameSpec[e.rarity] || 0.5;
    const why = [];
    if (wantedStats(a).has(e.subStat)) { fit += cfg.statMatch; why.push("useful stat"); }
    const p = (e.passive && e.passive.p1) || "";
    const locked = /When the equipper is ([A-Z][^,.]+)[,.]/.exec(p);
    if (locked && ZZZ.util.norm(locked[1]) !== ZZZ.util.norm(a.name)) { fit += cfg.agentLocked; why.push("part of the passive is for " + locked[1].trim()); }
    const elems = new Set();
    for (const w of ELEM_WORDS) if (new RegExp("\\b" + w + "\\b").test(p)) elems.add(w.toLowerCase());
    if (elems.size === 1 && !elems.has(a.element)) { fit += cfg.elementMismatch; why.push("passive favours " + [...elems][0]); }
    if (e.signatureOf && e.rarity === "S") why.push("another agent's signature");
    return { fit: Math.min(cfg.cap, fit), why: why.length ? why.join(", ") : "Same Specialty" };
  }

  function engineFactor(agentKey, eng) {
    if (!eng || !eng.id) return { W: ZZZ.D.meta.engineFit.none, fit: ZZZ.D.meta.engineFit.none, why: "No W-Engine equipped" };
    const e = ZZZ.D.engineById[eng.id];
    if (!e) return { W: ZZZ.D.meta.engineFit.none, fit: 0, why: "Unknown W-Engine" };
    const { fit, why } = engineFit(eng.id, agentKey);
    const lvlF = 0.45 + 0.55 * (clamp(eng.level || 60, 1, 60) / 60);
    const ph = clamp(eng.phase || 1, 1, 5) - 1;
    const phaseF = 1 + (e.rarity === "S" ? 0.03 : 0.02) * ph;
    return { W: Math.min(1.12, fit * lvlF * phaseF), fit, why };
  }

  const SUBS_F = [0.82, 0.9, 0.96, 1.0, 1.05];
  const RARITY_F = { S: 1, A: 0.82, B: 0.68 };

  function discFactor(a, d) {
    const notes = [];
    if (!d || (!d.four && !d.two && !d.m4 && !d.m5 && !d.m6)) return { D: 0.55, notes: ["No Drive Discs entered"] };
    const rb = a.recBuild;
    const pairs = (rb && rb.pairs) || [];
    const fours = new Set(pairs.map((p) => p[0]).concat(rb && rb.four ? [rb.four] : []));
    const twos = new Set(pairs.map((p) => p[1]).concat(rb ? [rb.two, rb.twoAlt].filter(Boolean) : []));
    let set4 = d.four ? (rb ? (fours.has(d.four) ? 1 : 0.86) : 0.95) : 0.75;
    if (d.four && rb && !fours.has(d.four)) notes.push("4-piece isn't one of the recommended sets");
    if (!d.four) notes.push("No 4-piece set bonus");
    let set2 = d.two ? (rb ? (twos.has(d.two) ? 1 : 0.95) : 0.98) : 0.9;
    let mains = 1;
    const pen = { 4: 0.9, 5: 0.9, 6: 0.94 };
    for (const s of [4, 5, 6]) {
      const v = d["m" + s];
      const ok = rb && rb.mains && rb.mains[s];
      if (!v) { mains *= 0.95; continue; }
      if (ok && ok.length && !ok.includes(v)) { mains *= pen[s]; notes.push(`Disc ${s} main stat: ${ZZZ.D.statLabels[v] || v} (recommended ${ok.map((x) => ZZZ.D.statLabels[x] || x).join(" / ")})`); }
    }
    const lvl = clamp(d.level == null ? 15 : d.level, 0, 15);
    const lf = 0.3 + 0.7 * (lvl / 15);
    if (lvl < 15) notes.push(`Discs at +${lvl} (max +15)`);
    const sf = SUBS_F[clamp(d.subs || 3, 1, 5) - 1];
    const rf = RARITY_F[d.rarity] || 1;
    return { D: set4 * set2 * mains * Math.pow(lf, 0.8) * sf * rf, notes };
  }

  /** Full build evaluation for one agent. */
  function factor(agentKey, b) {
    const D = ZZZ.D;
    const a = D.agentByKey[agentKey];
    const m = D.agentMeta[agentKey];
    if (!a || !b) return null;
    const L = levelFactor(b.level);
    const S = skillsFactor(a, b.skills);
    const C = coreFactor(b.core);
    const eng = engineFactor(agentKey, b.engine);
    const disc = discFactor(a, b.discs);
    const B = Math.pow(L, W_EXP.level) * Math.pow(S, W_EXP.skills) * Math.pow(C, W_EXP.core) * Math.pow(eng.W, W_EXP.engine) * Math.pow(disc.D, W_EXP.discs);
    const msPct = b.m > 0 ? m.ms[clamp(b.m, 1, 6) - 1] : 0;
    const potPct = a.kit && a.kit.potential && a.kit.potential.length ? m.potw * 100 * Math.max(0, (b.potential || 0) - 1) / 5 : 0;
    return {
      B, msPct, potPct,
      parts: { level: L, skills: S, core: C, engine: eng.W, discs: disc.D },
      engine: eng, discNotes: disc.notes,
      sig: !!(b.engine && b.engine.id && b.engine.id === a.signature),
    };
  }

  /** Compact state used by the team evaluator. */
  function state(agentKey, b) {
    if (!b || !b.owned) return { owned: false, B: 0, ms: 0, pot: 0 };
    const f = factor(agentKey, b);
    if (!f) return { owned: false, B: 0, ms: 0, pot: 0 };
    return { owned: true, B: f.B, ms: f.msPct, pot: f.potPct, sig: f.sig, m: b.m };
  }

  /** States for every agent from user data. */
  function states(user) {
    const out = {};
    for (const a of ZZZ.D.agents) out[a.key] = state(a.key, user.agents[a.key]);
    return out;
  }

  /** Readable "what to improve" list for one agent, most impactful first. */
  function gaps(agentKey, b) {
    const a = ZZZ.D.agentByKey[agentKey];
    const f = factor(agentKey, b);
    if (!f) return [];
    const out = [];
    if (b.level < 60) out.push({ k: "level", text: `Level ${b.level} → 60`, w: 1 - f.parts.level });
    const first = (a.skillPriority && a.skillPriority.first) || [];
    const low = ZZZ.SKILLS.filter((s) => (b.skills[s] || 1) < (first.includes(s) ? 11 : 9));
    if (low.length) out.push({ k: "skills", text: "Skills: " + low.map((s) => `${ZZZ.SKILL_LABEL[s]} ${b.skills[s]}`).join(", "), w: 1 - f.parts.skills });
    if (b.core < 6) out.push({ k: "core", text: `Core Skill ${ZZZ.CORE_LETTERS[b.core]} → F`, w: 1 - f.parts.core });
    if (!b.engine || !b.engine.id) out.push({ k: "engine", text: "No W-Engine equipped", w: 0.5 });
    else if (f.engine.fit < 0.8) out.push({ k: "engine", text: "W-Engine: " + f.engine.why, w: 1 - f.engine.fit });
    else if ((b.engine.level || 60) < 60) out.push({ k: "engine", text: `W-Engine level ${b.engine.level} → 60`, w: 0.2 });
    for (const n of f.discNotes) out.push({ k: "discs", text: n, w: 0.15 });
    return out.sort((x, y) => y.w - x.w);
  }

  ZZZ.build = { levelFactor, skillsFactor, skillLevelFactor, coreFactor, engineFit, engineFactor, discFactor, factor, state, states, gaps, wantedStats, W_EXP };
})(typeof window !== "undefined" ? window : globalThis);
