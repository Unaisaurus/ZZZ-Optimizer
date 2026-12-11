/*
 * Investment planner: lists concrete upgrade steps for owned agents, prices them exactly
 * (costs.js) and measures what each step does to the account's best line-up.
 *
 * Account value V = sum of the best `teams` non-overlapping teams (x100), in the chosen mode.
 * A step's gain = (V after - V before) + 0.3 x (gain of that agent's own best team), so
 * upgrades for agents outside the current line-up still register.
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});
  const { clone } = ZZZ.util;

  const CORE_LEVEL = [0, 15, 25, 35, 45, 55, 60];
  const SKILL_LEVEL = { 2: 15, 3: 15, 4: 25, 5: 25, 6: 35, 7: 35, 8: 45, 9: 45, 10: 55, 11: 55, 12: 60 };

  /** Set up the account baseline used by the planner and the pull advisor. */
  function baseline(user, cfg) {
    cfg = Object.assign({ teams: 3, mode: "general", topK: 200, pool: "owned" }, cfg || {});
    const ownedSet = new Set(ZZZ.store.owned(user));
    // the planner only needs owned agents; the pull advisor needs everyone in the pool
    const keys = cfg.pool === "all" ? ZZZ.D.agents.map((a) => a.key) : [...ownedSet];
    const states = ZZZ.build.states(user);
    const I = ZZZ.opt.buildIndex(keys, { states, mode: cfg.mode, enemy: cfg.enemy || null, mods: cfg.mods || [] });
    const m = ZZZ.opt.mask(I, (k) => ownedSet.has(k));
    const cands = ZZZ.opt.top(I, m, cfg.topK);
    const set = ZZZ.opt.bestSet(Array.from({ length: cfg.teams }, () => ({ cands })), { unique: true });
    return { cfg, I, m, states, ownedSet, set, V: 100 * set.total };
  }

  /** Best team containing pool index x, before (I.pw) or with a variant V. */
  function bestWith(base, x, mask, V) {
    const I = base.I;
    let best = 0;
    for (const t of I.byAgent[x]) {
      if (!mask[I.ca[t]] || !mask[I.cb[t]] || !mask[I.cc[t]]) continue;
      const p = V ? V.changed.get(t) : I.pw[t];
      if (p > best) best = p;
    }
    return 100 * best;
  }

  /** Evaluate a hypothetical state for `key` (optionally adding it to the owned pool). */
  function whatIf(base, key, state) {
    const I = base.I;
    const x = I.pos[key];
    const V = ZZZ.opt.variant(I, key, state);
    const m2 = base.m.slice();
    m2[x] = state.owned ? 1 : 0;
    const cands = ZZZ.opt.topWith(I, V, m2, base.cfg.topK);
    const set = ZZZ.opt.bestSet(Array.from({ length: base.cfg.teams }, () => ({ cands })), { unique: true });
    const V2 = 100 * set.total;
    const before = base.m[x] ? bestWith(base, x, base.m) : 0;
    const after = bestWith(base, x, m2, V);
    return { dV: V2 - base.V, dBest: after - before, bestAfter: after, set };
  }

  function lvlNeeded(b, lvl) { return Math.max(b.level, lvl); }

  /** Concrete upgrade steps for one owned agent. */
  function steps(user, key) {
    const D = ZZZ.D;
    const a = D.agentByKey[key];
    const b = ZZZ.store.getAgent(user, key);
    if (!a || !b.owned) return [];
    const out = [];
    const push = (id, label, kind, mut, extra) => {
      const nb = clone(b);
      mut(nb);
      const cost = ZZZ.costs.add(
        ZZZ.costs.upgrade(key, b, { level: nb.level, skills: nb.skills, core: nb.core, potential: nb.potential }),
        extra && extra.engineCost ? extra.engineCost : null
      );
      out.push(Object.assign({ id, key, label, kind, build: nb, cost }, extra || {}));
    };
    const first = (a.skillPriority && a.skillPriority.first) || [];
    const second = (a.skillPriority && a.skillPriority.second) || [];

    if (b.level < 60) push("level", `Level ${b.level} → 60`, "level", (nb) => (nb.level = 60));
    if (b.core < 6) {
      const next = b.core + 1;
      push("core1", `Core Skill ${ZZZ.CORE_LETTERS[b.core]} → ${ZZZ.CORE_LETTERS[next]}` + (b.level < CORE_LEVEL[next] ? ` (needs Lv ${CORE_LEVEL[next]})` : ""), "core",
        (nb) => { nb.core = next; nb.level = lvlNeeded(nb, CORE_LEVEL[next]); });
      if (b.core < 5) push("coreF", `Core Skill ${ZZZ.CORE_LETTERS[b.core]} → F` + (b.level < 60 ? " (needs Lv 60)" : ""), "core", (nb) => { nb.core = 6; nb.level = 60; });
    }
    const keySkills = ZZZ.SKILLS.filter((s) => first.includes(s));
    const midSkills = ZZZ.SKILLS.filter((s) => second.includes(s));
    for (const s of keySkills.concat(midSkills)) {
      const cur = b.skills[s] || 1;
      if (cur >= 12) continue;
      const to = first.includes(s) ? 12 : Math.min(12, Math.max(cur + 2, 10));
      if (to <= cur) continue;
      push("skill-" + s, `${ZZZ.SKILL_LABEL[s]} ${cur} → ${to}` + (b.level < SKILL_LEVEL[to] ? ` (needs Lv ${SKILL_LEVEL[to]})` : ""), "skills",
        (nb) => { nb.skills[s] = to; nb.level = lvlNeeded(nb, SKILL_LEVEL[to]); });
    }
    const lowKey = keySkills.filter((s) => (b.skills[s] || 1) < 12);
    if (lowKey.length >= 2)
      push("skills-key", `All key skills → 12 (${lowKey.map((s) => ZZZ.SKILL_LABEL[s]).join(", ")})`, "skills",
        (nb) => { for (const s of lowKey) nb.skills[s] = 12; nb.level = 60; });

    // W-Engine: level, or swap to a better free one from the inventory
    const eng = b.engine && b.engine.id ? D.engineById[b.engine.id] : null;
    if (eng && (b.engine.level || 60) < 60)
      push("engine-level", `Level ${eng.name} ${b.engine.level} → 60`, "engine", (nb) => (nb.engine.level = 60),
        { engineCost: ZZZ.costs.engineLevel(eng, b.engine.level, 60) });
    const free = freeEngines(user, key);
    const curFit = ZZZ.build.engineFactor(key, b.engine).W;
    let bestFree = null;
    for (const [id, inv] of free) {
      const f = ZZZ.build.engineFactor(key, { id, level: 60, phase: inv.phase }).W;
      if (f > curFit + 0.03 && (!bestFree || f > bestFree.f)) bestFree = { id, f, phase: inv.phase };
    }
    if (bestFree) {
      const e = D.engineById[bestFree.id];
      push("engine-swap", `Equip ${e.name} (unused in your inventory)`, "engine",
        (nb) => (nb.engine = { id: bestFree.id, level: 60, phase: bestFree.phase }), { note: "Cost assumes it's already level 60" });
    }
    // Drive Discs
    const bf = ZZZ.build.factor(key, b);
    if (bf && bf.parts.discs < 0.9) {
      const rb = a.recBuild || {};
      const ds = rb.four ? D.discById[rb.four] : null;
      push("discs", `Better Drive Discs${ds ? ` (${ds.name} 4pc, right main stats, +15)` : " (+15, right main stats)"}`, "discs", (nb) => {
        nb.discs = Object.assign({}, nb.discs, {
          four: rb.four || nb.discs.four, two: rb.two || nb.discs.two, level: 15, subs: Math.max(3, nb.discs.subs || 3), rarity: "S",
          m4: (rb.mains && rb.mains[4] && rb.mains[4][0]) || nb.discs.m4,
          m5: (rb.mains && rb.mains[5] && rb.mains[5][0]) || nb.discs.m5,
          m6: (rb.mains && rb.mains[6] && rb.mains[6][0]) || nb.discs.m6,
        });
      }, { note: "Costs Battery Charge / time rather than fixed materials" });
    }
    if (a.kit && a.kit.potential && a.kit.potential.length && (b.potential || 0) < 6)
      push("potential", `Potential Awakening ${b.potential || 0} → 6`, "potential", (nb) => (nb.potential = 6),
        { note: "Potential Silhouettes come from activity rewards over time, not Dennies" });
    return out;
  }

  /** Engines in the inventory that no other owned agent has equipped. */
  function freeEngines(user, exceptKey) {
    const inv = ZZZ.store.ownedEngines(user);
    const used = new Map();
    for (const [k, b] of Object.entries(user.agents)) if (b.owned && k !== exceptKey && b.engine && b.engine.id) used.set(b.engine.id, (used.get(b.engine.id) || 0) + 1);
    const out = [];
    for (const [id, v] of inv) if ((v.count || 1) > (used.get(id) || 0)) out.push([id, v]);
    return out;
  }

  /**
   * All recommendations. opts: { teams, mode, enemy, mods, onlyKeys }
   * Returns { base, items: [{...step, gain, dV, dBest}] } sorted by gain.
   */
  function recommend(user, opts) {
    const base = baseline(user, opts);
    const items = [];
    const keys = (opts && opts.onlyKeys) || ZZZ.store.owned(user);
    for (const key of keys) {
      for (const st of steps(user, key)) {
        const s = ZZZ.build.state(key, st.build);
        const r = whatIf(base, key, s);
        const gain = r.dV + 0.3 * r.dBest;
        if (gain <= 0.05) continue;
        items.push(Object.assign(st, { dV: r.dV, dBest: r.dBest, gain, perM: st.cost.dennies > 0 ? gain / (st.cost.dennies / 1e6) : null }));
      }
    }
    items.sort((x, y) => y.gain - x.gain);
    return { base, items };
  }

  ZZZ.planner = { baseline, whatIf, steps, recommend, freeEngines, bestWith, CORE_LEVEL, SKILL_LEVEL };
})(typeof window !== "undefined" ? window : globalThis);
