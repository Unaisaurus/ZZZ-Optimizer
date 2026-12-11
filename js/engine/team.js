/*
 * Team evaluation. For each possible main damage dealer ("carry") c of a 3-agent team:
 *
 *   carry  = 100 x (dps_c/100)^1.8 x build x mindscape x potential x context   (power creep is steep)
 *   extra  = 0.3 x off-field/quick-swap damage of the other two (same curve)
 *   M      = buffs x stun x synergy x survivability x field-time conflicts
 *   power  = (carry + extra) x M / Q*(c)
 *
 * Q*(c) is the best (carry+extra)/carry x M that c can reach with ANY two partners at full
 * build, so "team fit" is relative to that carry's own best team and a carry's strength comes
 * from its curated rating. A fully built S+ carry in its best team scores ~100.
 * Every agent's Additional Ability condition is checked against the other two members; an
 * inactive one costs that agent part of its value. Transparent heuristic, meant for ranking.
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});

  const MODES = {
    general: { label: "General", aoeW: 0.1, stunMul: 1.0, susW: 0.04 },
    deadly: { label: "Deadly Assault (single boss)", aoeW: 0.0, stunMul: 1.15, susW: 0.02 },
    shiyu: { label: "Shiyu Defense (waves)", aoeW: 0.35, stunMul: 0.95, susW: 0.06 },
  };
  const DT_IDX = { crit: 0, anomaly: 1, sheer: 2, sharp: 3 };
  const SUPPORT_SPECS = ["stun", "defense", "support"];

  const CURVE = 1.8;
  const SEC_W = 0.3; // weight of a partner's off-field / quick-swap damage
  function curve(r) { return r > 0 ? 100 * Math.pow(r / 100, CURVE) : 0; }
  function baseElement(a) { return a.element; }

  /** Does agent y satisfy agent x's Additional Ability condition? */
  function satisfies(x, y) {
    if (x.key === y.key) return false;
    const r = x.kit && x.kit.additional && x.kit.additional.rule;
    if (!r) return true;
    if (r.specialties && r.specialties.includes(y.specialty)) return true;
    if (r.sameAttribute && baseElement(x) === baseElement(y)) return true;
    if (r.sameFaction && x.faction && x.faction === y.faction) return true;
    if (r.defensiveAssist && SUPPORT_SPECS.includes(y.specialty)) return true;
    return false;
  }

  function hasRule(a) {
    const r = a.kit && a.kit.additional && a.kit.additional.rule;
    return !!(r && ((r.specialties && r.specialties.length) || r.sameAttribute || r.sameFaction || r.defensiveAssist));
  }

  function contextMultiplier(a, m, ctx) {
    const mode = MODES[ctx.mode] || MODES.general;
    let f = 1 + mode.aoeW * ((m.aoe == null ? 0.5 : m.aoe) - 0.6);
    const el = baseElement(a);
    const anomaly = m.dtype === "anomaly";
    if (ctx.enemy) {
      if ((ctx.enemy.weak || []).includes(el)) f *= anomaly ? 1.25 : 1.2;
      if ((ctx.enemy.resist || []).includes(el)) f *= anomaly ? 0.75 : 0.8;
    }
    for (const mod of ctx.mods || []) {
      const t = mod.target;
      if (t === "all" || t === m.dtype || t === a.specialty || t === el) f *= 1 + (Number(mod.pct) || 0) / 100;
    }
    return f;
  }

  /**
   * Prepare per-agent numbers and pair matrices for a pool of agent keys under one context.
   * ctx = { states, mode, enemy, mods }
   */
  function prepare(keys, ctx) {
    const D = ZZZ.D;
    const n = keys.length;
    const A = keys.map((k) => D.agentByKey[k]);
    const M = keys.map((k) => D.agentMeta[k]);
    const S = keys.map((k) => (ctx.states && ctx.states[k]) || { owned: false, B: 0, ms: 0, pot: 0 });
    const P = {
      keys, n, A, M, S, ctx, mode: MODES[ctx.mode] || MODES.general,
      dps: new Float64Array(n), sub: new Float64Array(n), supF: new Float64Array(n), stunV: new Float64Array(n),
      sus: new Float64Array(n), B: new Float64Array(n), ctxF: new Float64Array(n), msF: new Float64Array(n),
      sat: [], syn: [], buf: [],
    };
    for (let x = 0; x < n; x++) fillAgent(P, x);
    for (let x = 0; x < n; x++) {
      P.sat.push(new Uint8Array(n)); P.syn.push(new Float64Array(n)); P.buf.push(new Float64Array(n));
      const hasR = hasRule(A[x]);
      for (let y = 0; y < n; y++) {
        if (x === y) continue;
        P.sat[x][y] = !hasR || satisfies(A[x], A[y]) ? 1 : 0;
        const sxy = (M[x].syn && M[x].syn[keys[y]]) || 0, syx = (M[y].syn && M[y].syn[keys[x]]) || 0;
        P.syn[x][y] = Math.max(sxy, syx);
        // support value of x for carry y
        const dt = DT_IDX[M[y].dtype] || 0;
        P.buf[x][y] = (M[x].buf ? M[x].buf[dt] || 0 : 0) + ((M[x].elemBuf && M[x].elemBuf[baseElement(A[y])]) || 0);
      }
    }
    return P;
  }

  /** (Re)compute the per-agent numbers of pool index x from P.S[x] (its build state). */
  function fillAgent(P, x) {
    const s = P.S[x], m = P.M[x];
    const B = s.owned ? Math.max(0.05, s.B) : 0;
    const msF = 1 + (s.ms || 0) / 100;
    const potF = 1 + (s.pot || 0) / 100;
    const cf = contextMultiplier(P.A[x], m, P.ctx);
    P.B[x] = B; P.ctxF[x] = cf; P.msF[x] = msF;
    P.dps[x] = curve(m.dps) * B * msF * potF * cf;
    P.sub[x] = curve(m.sub) * B * msF * potF * cf;
    const supScale = Math.sqrt(B) * (1 + 0.8 * (s.ms || 0) / 100) * potF;
    P.supF[x] = supScale;
    P.stunV[x] = m.stun * supScale;
    P.sus[x] = m.sus * Math.pow(B, 0.3);
  }

  /** Copy of a prepared pool where agent x has a different build state (matrices are shared). */
  function withState(P, x, state) {
    const Q = Object.assign({}, P);
    for (const f of ["dps", "sub", "supF", "stunV", "sus", "B", "ctxF", "msF"]) Q[f] = P[f].slice();
    Q.S = P.S.slice();
    Q.S[x] = state;
    fillAgent(Q, x);
    return Q;
  }

  /** Team-wide factors that don't depend on which member is the carry. */
  function shared(P, i, j, k, explain) {
    const idx = [i, j, k];
    const M = P.M, mode = P.mode;
    const aaOK = [P.sat[i][j] || P.sat[i][k], P.sat[j][i] || P.sat[j][k], P.sat[k][i] || P.sat[k][j]];
    // stun: best + 25% of second best; every team builds some Daze on its own
    const sv = [0, 1, 2].map((t) => P.stunV[idx[t]] * (aaOK[t] ? 1 : 1 - 0.15)).sort((a, b) => b - a);
    const stunVal = Math.min(115, Math.max(40, sv[0] + 0.25 * sv[1]));
    const susMax = Math.max(P.sus[i], P.sus[j], P.sus[k]);
    const susMult = 1 + mode.susW * susMax / 100;
    let on = 0, dualOn = false;
    for (const x of idx) if (M[x].field === "on" && M[x].dps > 0) { on++; if (M[x].dual) dualOn = true; }
    const conflict = on >= 3 ? 0.7 : on === 2 ? (dualOn ? 0.95 : 0.85) : 1;
    let syn = 0;
    const synParts = explain ? [] : null;
    const pairs = [[i, j], [i, k], [j, k]];
    for (const [x, y] of pairs) {
      const v = P.syn[x][y];
      if (v) { const s = v * Math.sqrt(Math.min(P.B[x], P.B[y])); syn += s; if (explain) synParts.push({ a: P.keys[x], b: P.keys[y], pct: s }); }
    }
    const sp0 = P.A[i].specialty;
    if (sp0 === P.A[j].specialty && sp0 === P.A[k].specialty) {
      for (const x of idx) { const b = M[x].allSpec && M[x].allSpec[sp0]; if (b) { syn += b; if (explain) synParts.push({ a: P.keys[x], all: sp0, pct: b }); } }
    }
    syn = Math.min(40, syn);
    return { idx, aaOK, stunVal, susMult, conflict, synMult: 1 + syn / 100, synParts };
  }

  /** Damage and multiplier when member t (0..2) is the carry. Returns null if t can't carry. */
  function asCarry(P, sh, t, explain) {
    const M = P.M, idx = sh.idx, c = idx[t];
    const useSub = M[c].dps <= 0;
    if (useSub && M[c].sub <= 0) return null;
    const carry = (useSub ? P.sub[c] : P.dps[c]) * (sh.aaOK[t] ? 1 : 1 - M[c].aaw);
    let sec = 0;
    const secParts = explain ? [] : null;
    const bufs = [];
    for (let u = 0; u < 3; u++) {
      if (u === t) continue;
      const o = idx[u];
      const aaf = sh.aaOK[u] ? 1 : 1 - M[o].aaw * 0.7;
      let d = 0;
      // an off-fielder of another damage type gets fewer team mechanics (Disorder, Vortex, ...)
      const same = M[o].dtype === M[c].dtype ? 1 : 0.65;
      if (P.sub[o] > 0) d = SEC_W * P.sub[o] * aaf * same;
      else if (P.dps[o] > 0) d = 0.1 * P.dps[o] * aaf * same;
      sec += d;
      if (explain && d > 0) secParts.push({ key: P.keys[o], v: d });
      bufs.push({ key: P.keys[o], v: P.buf[o][c] * P.supF[o] * (sh.aaOK[u] ? 1 : 1 - M[o].aaw) });
    }
    if (sec > 0.7 * carry) sec = 0.7 * carry; // partners can't out-damage the carry in this model
    bufs.sort((a, b) => b.v - a.v);
    const bt = (bufs[0] ? bufs[0].v : 0) + 0.7 * (bufs[1] ? bufs[1].v : 0);
    const buffMult = 1 + 0.55 * bt / 100;
    const sw = M[c].stunw != null ? M[c].stunw : ZZZ.D.meta.stunWeight[M[c].dtype] || 0.5;
    const stunMult = 1 + sw * P.mode.stunMul * sh.stunVal / 100;
    const mult = buffMult * stunMult * sh.susMult * sh.conflict * sh.synMult;
    const r = { c: t, carry, sec, mult, q: carry > 0 ? ((carry + sec) / carry) * mult : 0, raw: (carry + sec) * mult };
    if (explain) Object.assign(r, { secParts, bufs, buffMult, stunMult, sw });
    return r;
  }

  /** Score three indexes into a prepared pool; picks the best carry. power ~ 0..1.2 */
  function score3(P, i, j, k, explain) {
    const sh = shared(P, i, j, k, explain);
    let best = null;
    for (let t = 0; t < 3; t++) {
      const r = asCarry(P, sh, t, explain);
      if (!r) continue;
      const qs = (ZZZ.D.qStar && ZZZ.D.qStar[P.keys[sh.idx[t]]]) || 1;
      r.power = r.raw / qs / 100;
      r.fit = r.q / qs;
      if (!best || r.power > best.power) best = r;
    }
    if (!best) best = { power: 0, c: -1, carry: 0, sec: 0, secParts: [], bufs: [], buffMult: 1, stunMult: 1, sw: 0, fit: 0 };
    return Object.assign(best, explain ? { aaOK: sh.aaOK, stunVal: sh.stunVal, susMult: sh.susMult, conflict: sh.conflict, synMult: sh.synMult, synParts: sh.synParts } : { aaOK: sh.aaOK });
  }

  /**
   * Q*(c) for every possible carry: the best team multiplier it can reach with any two
   * partners at full build (general mode). Run once at start-up (~130k cheap evaluations).
   */
  function computeQStar() {
    const D = ZZZ.D;
    const keys = D.agents.map((a) => a.key);
    const ideal = {};
    for (const k of keys) ideal[k] = { owned: true, B: 1, ms: 0, pot: 0 };
    const P = prepare(keys, { states: ideal, mode: "general" });
    const q = {};
    const n = keys.length;
    for (let c = 0; c < n; c++) {
      if (P.M[c].dps <= 0 && P.M[c].sub <= 0) continue;
      let best = 0;
      for (let x = 0; x < n; x++) {
        if (x === c) continue;
        for (let y = x + 1; y < n; y++) {
          if (y === c) continue;
          const sh = shared(P, c, x, y, false);
          const r = asCarry(P, sh, 0, false);
          if (r && r.q > best) best = r.q;
        }
      }
      q[keys[c]] = best || 1;
    }
    D.qStar = q;
    return q;
  }

  /** Convenience: evaluate one team (array of 3 keys) with a full explanation. */
  function evaluate(members, ctx) {
    const P = prepare(members, ctx);
    const r = score3(P, 0, 1, 2, true);
    const out = { members: members.slice(), power: r.power, score: 100 * r.power, fit: r.fit, carry: r.c >= 0 ? members[r.c] : null };
    if (ctx.raw) return out;
    out.dtype = out.carry ? P.M[r.c].dtype : null;
    out.aa = {};
    members.forEach((k, t) => (out.aa[k] = !!r.aaOK[t]));
    out.lines = [];
    out.warnings = [];
    const nm = ZZZ.agentName;
    if (out.carry) {
      out.lines.push({ kind: "carry", label: `Main damage: ${nm(out.carry)}`, value: r.carry });
      out.lines.push({ kind: "fit", label: "Team fit", mult: r.fit, detail: `${Math.round(100 * r.fit)}% of the best team ${nm(out.carry)} could have` });
      for (const s of r.secParts) out.lines.push({ kind: "sec", label: `Extra damage: ${nm(s.key)}`, value: s.v });
      out.lines.push({ kind: "mult", label: "Buffs", mult: r.buffMult, detail: r.bufs.filter((b) => b.v > 1).map((b) => `${nm(b.key)} ${Math.round(b.v)}`).join(", ") || "none" });
      out.lines.push({ kind: "mult", label: "Stun", mult: r.stunMult, detail: `Daze ${Math.round(r.stunVal)} / 100, ${ZZZ.DTYPE_LABEL[out.dtype]} uses Stun windows ${r.sw >= 0.45 ? "a lot" : r.sw >= 0.3 ? "somewhat" : "a little"}` });
      if (r.synMult > 1) out.lines.push({ kind: "mult", label: "Synergy", mult: r.synMult, detail: r.synParts.map((s) => (s.all ? `${nm(s.a)} with 3 ${s.all}` : `${nm(s.a)} + ${nm(s.b)}`) + ` +${Math.round(s.pct)}%`).join(", ") });
      if (r.susMult > 1.005) out.lines.push({ kind: "mult", label: "Survivability", mult: r.susMult });
      if (r.conflict < 1) out.lines.push({ kind: "mult", label: "Field-time conflict", mult: r.conflict, detail: "Two on-field damage dealers compete for screen time" });
    } else {
      out.warnings.push("No damage dealer in this team.");
    }
    members.forEach((k, t) => {
      const a = ZZZ.D.agentByKey[k];
      if (!r.aaOK[t] && hasRule(a)) out.warnings.push(`${a.name}'s Additional Ability is off (${a.kit.additional.rule.text.replace(/^When /, "needs: ")}).`);
      if (ctx.states && ctx.states[k] && !ctx.states[k].owned) out.warnings.push(`${a.name} isn't owned.`);
    });
    if (ctx.enemy && out.carry) {
      const a = ZZZ.D.agentByKey[out.carry];
      if ((ctx.enemy.resist || []).includes(a.element)) out.warnings.push(`The enemy resists ${ZZZ.D.elements[a.element].name}.`);
      if ((ctx.enemy.weak || []).includes(a.element)) out.lines.push({ kind: "note", label: `Enemy weak to ${ZZZ.D.elements[a.element].name}` });
    }
    out.bangboo = recommendBangboo(members, ctx.bangbooOwned || null, out.dtype, ctx.bangbooRanks || null);
    return out;
  }

  // ---------------- Bangboo ----------------
  function bangbooRuleMet(rule, members) {
    if (!rule) return false;
    const A = members.map((k) => ZZZ.D.agentByKey[k]);
    if (rule.agents) return A.some((a) => rule.agents.includes(ZZZ.util.norm(a.name)) || rule.agents.includes(ZZZ.util.norm(a.fullName)));
    const need = rule.count || 1;
    let c = 0;
    for (const a of A) {
      if (rule.element && a.element === rule.element) c++;
      else if (rule.faction && (a.faction || "").toLowerCase() === rule.faction) c++;
      else if (rule.specialty && a.specialty === rule.specialty) c++;
      else if (rule.specialtyAny && rule.specialtyAny.includes(a.specialty)) c++;
      else if (rule.hitType && (a.hitTypes || []).includes(rule.hitType)) c++;
    }
    return c >= need;
  }

  function bangbooScore(members, bb, rank, dtype) {
    const cfg = ZZZ.D.meta.bangboo;
    let s = (cfg.base[bb.rarity] || 45) + ((cfg.extra && cfg.extra[bb.name]) || 0) + 2 * ((rank || 1) - 1);
    const rule = bb.rule || {};
    const met = bangbooRuleMet(rule, members);
    let why = "";
    if (rule.agents) {
      if (met) { s += cfg.agentBonus + cfg.ruleBonus; why = "Made for this team's agent"; }
      else { s -= 15; why = "Built for another agent"; }
    } else if (met) {
      s += cfg.ruleBonus;
      why = "Additional Ability active";
      if (rule.element && dtype === "anomaly") s += cfg.anomalyElementBonus;
    } else if (rule.text) {
      why = "Additional Ability inactive";
    }
    return { score: s, met, why };
  }

  /**
   * Rank Bangboo for a team. ownedIds: array of owned ids (null/empty = rank all of them);
   * ranks: optional { id: { rank } } from the user's data.
   */
  function recommendBangboo(members, ownedIds, dtype, ranks) {
    const D = ZZZ.D;
    const pool = ownedIds && ownedIds.length ? ownedIds.map((id) => D.bangbooById[id]).filter(Boolean) : D.bangboo;
    const rankOf = (id) => (ranks && ranks[id] && ranks[id].rank) || 1;
    return pool
      .map((bb) => Object.assign({ id: bb.id, name: bb.name, rarity: bb.rarity, owned: !!(ownedIds && ownedIds.includes(bb.id)) }, bangbooScore(members, bb, rankOf(bb.id), dtype)))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }

  ZZZ.team = { MODES, prepare, fillAgent, withState, shared, asCarry, score3, computeQStar, curve, evaluate, satisfies, hasRule, recommendBangboo, bangbooScore, bangbooRuleMet };
})(typeof window !== "undefined" ? window : globalThis);
