/*
 * Exact upgrade costs from the game's tables (data/game-data.js -> costs). Every function
 * returns a Cost: { dennies, exp: { agent, engine }, items: { "<item name>": count } }.
 * Leveling with EXP items costs no Dennies; Dennies go to promotions, skills, core and engines.
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});

  function empty() { return { dennies: 0, exp: { agent: 0, engine: 0 }, items: {} }; }
  function addItem(c, name, n) { if (n > 0 && name) c.items[name] = (c.items[name] || 0) + n; return c; }
  function add(a, b) {
    const c = empty();
    for (const x of [a, b]) {
      if (!x) continue;
      c.dennies += x.dennies || 0;
      c.exp.agent += (x.exp && x.exp.agent) || 0;
      c.exp.engine += (x.exp && x.exp.engine) || 0;
      for (const [k, v] of Object.entries(x.items || {})) addItem(c, k, v);
    }
    return c;
  }
  function isEmpty(c) { return !c || (!c.dennies && !c.exp.agent && !c.exp.engine && !Object.keys(c.items).length); }

  /**
   * Agent leveling from `from` to `to`. A level that is a multiple of 10 is treated as
   * "not yet promoted" (promotions happen at 10/20/30/40/50) unless opts.promoted is true.
   */
  function agentLevel(a, from, to, opts) {
    const T = ZZZ.D.costs;
    const c = empty();
    if (to <= from) return c;
    for (let l = from; l < to; l++) c.exp.agent += T.agentExp[l - 1] || 0;
    for (const p of T.agentPromotions) {
      const needed = p.atLevel > from || (p.atLevel === from && !(opts && opts.promoted));
      if (needed && p.atLevel < to) {
        c.dennies += p.dennies;
        addItem(c, ZZZ.D.costs.sealNames[a.specialty][p.sealTier - 1], p.seals);
      }
    }
    return c;
  }

  function chipNames(a) { return ZZZ.D.costs.chipNames[a.element] || ["Basic Chip", "Advanced Chip", "Specialized Chip"]; }

  /** One skill from level `from` to `to` (1..12). */
  function skill(a, from, to) {
    const c = empty();
    const names = chipNames(a);
    for (const row of ZZZ.D.costs.skill) {
      if (row.toLevel > from && row.toLevel <= to) {
        c.dennies += row.dennies;
        addItem(c, names[row.chipTier - 1], row.chips);
        addItem(c, "Hamster Cage Pass", row.hamster || 0);
      }
    }
    return c;
  }

  function skills(a, fromSkills, toSkills) {
    let c = empty();
    for (const s of ZZZ.SKILLS) c = add(c, skill(a, (fromSkills && fromSkills[s]) || 1, (toSkills && toSkills[s]) || 1));
    return c;
  }

  /** Core skill from level `from` to `to` (0..6, 6 = F). */
  function core(a, from, to) {
    const c = empty();
    const mats = a.mats || {};
    for (const row of ZZZ.D.costs.core) {
      if (row.toLevel > from && row.toLevel <= to) {
        c.dennies += row.dennies;
        addItem(c, mats.expert || "Expert Challenge material", row.expert);
        addItem(c, mats.boss || "Notorious Hunt material", row.boss);
      }
    }
    return c;
  }

  function engineLevel(e, from, to, opts) {
    const T = ZZZ.D.costs;
    const c = empty();
    if (!e || to <= from) return c;
    const exp = T.engineExp[e.rarity] || [];
    for (let l = from; l < to; l++) c.exp.engine += exp[l - 1] || 0;
    for (const p of T.enginePromotions[e.rarity] || []) {
      const needed = p.atLevel > from || (p.atLevel === from && !(opts && opts.promoted));
      if (needed && p.atLevel < to) {
        c.dennies += p.dennies;
        addItem(c, T.componentNames[e.specialty][p.componentTier - 1], p.components);
      }
    }
    return c;
  }

  function potential(a, from, to) {
    const c = empty();
    if (to > from && a.mats && a.mats.potential) addItem(c, a.mats.potential, to - from);
    return c;
  }

  /** Total cost to take an agent build `b` to `target` (any subset of fields). */
  function upgrade(key, b, target) {
    const a = ZZZ.D.agentByKey[key];
    let c = empty();
    if (!a) return c;
    if (target.level != null) c = add(c, agentLevel(a, b.level, target.level));
    if (target.skills) c = add(c, skills(a, b.skills, Object.assign({}, b.skills, target.skills)));
    if (target.core != null) c = add(c, core(a, b.core, target.core));
    if (target.potential != null) c = add(c, potential(a, b.potential || 0, target.potential));
    if (target.engineLevel != null && b.engine && b.engine.id) c = add(c, engineLevel(ZZZ.D.engineById[b.engine.id], b.engine.level || 1, target.engineLevel));
    return c;
  }

  /** EXP -> suggested EXP items (largest first, rounded up on the smallest item). */
  function expItems(exp, kind) {
    const list = ZZZ.D.costs.expItems[kind] || [];
    const out = [];
    let left = exp;
    list.forEach(([name, val], i) => {
      const n = i === list.length - 1 ? Math.ceil(left / val) : Math.floor(left / val);
      if (n > 0) { out.push([name, n]); left -= n * val; }
    });
    return out;
  }

  /** Readable rows: [{ name, count }] incl. EXP converted to items. */
  function rows(c) {
    const out = [];
    if (c.dennies) out.push({ name: "Dennies", count: c.dennies });
    if (c.exp.agent) for (const [n, k] of expItems(c.exp.agent, "agent")) out.push({ name: n, count: k, note: `${ZZZ.util.fmt(c.exp.agent)} Agent EXP` });
    if (c.exp.engine) for (const [n, k] of expItems(c.exp.engine, "engine")) out.push({ name: n, count: k, note: `${ZZZ.util.fmt(c.exp.engine)} W-Engine EXP` });
    for (const [k, v] of Object.entries(c.items)) out.push({ name: k, count: v });
    return out;
  }

  /** Compare a cost with the user's material inventory (synthesis-aware for 3-tier families). */
  function shortfall(c, inv) {
    const out = [];
    inv = inv || {};
    for (const r of rows(c)) {
      const have = Number(inv[r.name]) || 0;
      if (have < r.count) out.push({ name: r.name, need: r.count, have, missing: r.count - have });
    }
    return out;
  }

  /** Full-build reference costs (handy for the UI). */
  function fullAgent(key) {
    const a = ZZZ.D.agentByKey[key];
    const b = ZZZ.store.defaultAgent();
    b.level = 1;
    return upgrade(key, b, { level: 60, skills: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, core: 6 });
  }

  ZZZ.costs = { empty, add, addItem, isEmpty, agentLevel, skill, skills, core, engineLevel, potential, upgrade, expItems, rows, shortfall, fullAgent };
})(typeof window !== "undefined" ? window : globalThis);
