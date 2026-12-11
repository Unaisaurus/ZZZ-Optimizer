/*
 * Optimizer: scores every 3-agent combination of a pool once (typed arrays), then answers
 *  - best teams (optionally containing / excluding agents),
 *  - best N teams without overlap (branch & bound over the top candidates of each slot),
 *  - "what if agent X had build Y" by re-scoring only the ~2k combinations containing X.
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});

  /** Score all combinations of `keys` under ctx = { states, mode, enemy, mods }. */
  function buildIndex(keys, ctx) {
    const P = ZZZ.team.prepare(keys, ctx);
    const n = keys.length;
    const N = n >= 3 ? (n * (n - 1) * (n - 2)) / 6 : 0;
    const ca = new Uint8Array(N), cb = new Uint8Array(N), cc = new Uint8Array(N);
    const pw = new Float64Array(N), cr = new Int8Array(N);
    const byAgent = Array.from({ length: n }, () => []);
    let t = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        for (let k = j + 1; k < n; k++) {
          ca[t] = i; cb[t] = j; cc[t] = k;
          byAgent[i].push(t); byAgent[j].push(t); byAgent[k].push(t);
          const r = ZZZ.team.score3(P, i, j, k, false);
          pw[t] = r.power; cr[t] = r.c;
          t++;
        }
    const order = new Int32Array(N);
    for (let x = 0; x < N; x++) order[x] = x;
    order.sort((x, y) => pw[y] - pw[x]);
    const pos = {};
    keys.forEach((k, x) => (pos[k] = x));
    return { P, keys, pos, n, N, ca, cb, cc, pw, cr, order, byAgent, ctx };
  }

  function members(I, t) { return [I.keys[I.ca[t]], I.keys[I.cb[t]], I.keys[I.cc[t]]]; }
  function team(I, t, power) {
    const p = power == null ? I.pw[t] : power;
    const c = I.cr[t];
    const m = members(I, t);
    return { t, members: m, power: p, score: 100 * p, carry: c >= 0 ? m[c] : null };
  }

  /** Mask (Uint8Array) of usable pool indexes. */
  function mask(I, usable) {
    const m = new Uint8Array(I.n);
    for (let x = 0; x < I.n; x++) m[x] = usable(I.keys[x]) ? 1 : 0;
    return m;
  }

  function okCombo(I, t, m, must) {
    if (!m[I.ca[t]] || !m[I.cb[t]] || !m[I.cc[t]]) return false;
    if (must) for (const x of must) if (I.ca[t] !== x && I.cb[t] !== x && I.cc[t] !== x) return false;
    return true;
  }

  /** Top `k` teams from the index, using mask m and optional required pool indexes. */
  function top(I, m, k, must) {
    const out = [];
    const mustIdx = (must || []).map((key) => I.pos[key]).filter((x) => x != null);
    if (mustIdx.length) {
      // iterate only the combos of the first required agent (much smaller)
      const list = I.byAgent[mustIdx[0]].filter((t) => okCombo(I, t, m, mustIdx)).sort((x, y) => I.pw[y] - I.pw[x]);
      for (const t of list.slice(0, k)) out.push(team(I, t));
      return out;
    }
    for (let x = 0; x < I.N && out.length < k; x++) {
      const t = I.order[x];
      if (okCombo(I, t, m)) out.push(team(I, t));
    }
    return out;
  }

  /**
   * Re-score the combos containing `key` with a different build state.
   * Returns { changed: Map(t -> power), carry: Map(t -> c) } to be merged by topWith().
   */
  function variant(I, key, state) {
    const x = I.pos[key];
    const Q = ZZZ.team.withState(I.P, x, state);
    const changed = new Map(), carry = new Map();
    for (const t of I.byAgent[x]) {
      const r = ZZZ.team.score3(Q, I.ca[t], I.cb[t], I.cc[t], false);
      changed.set(t, r.power); carry.set(t, r.c);
    }
    return { x, changed, carry };
  }

  /** Like top(), but with a variant's re-scored combos merged in. */
  function topWith(I, V, m, k) {
    const out = [];
    const vt = [...V.changed.keys()].filter((t) => okCombo(I, t, m)).sort((a, b) => V.changed.get(b) - V.changed.get(a));
    let vi = 0;
    for (let x = 0; x < I.N && out.length < k; x++) {
      const t = I.order[x];
      if (V.changed.has(t) || !okCombo(I, t, m)) continue;
      while (vi < vt.length && V.changed.get(vt[vi]) >= I.pw[t] && out.length < k) { out.push(variantTeam(I, V, vt[vi])); vi++; }
      if (out.length < k) out.push(team(I, t));
    }
    while (vi < vt.length && out.length < k) { out.push(variantTeam(I, V, vt[vi])); vi++; }
    return out;
  }
  function variantTeam(I, V, t) {
    const m = members(I, t);
    const c = V.carry.get(t);
    const p = V.changed.get(t);
    return { t, members: m, power: p, score: 100 * p, carry: c >= 0 ? m[c] : null };
  }

  /**
   * Best set of teams. slots: [{ cands: [team...] (sorted desc), fixed?: team }]
   * opts: { unique: true, objective: "sum" | "balanced", maxNodes }
   * Returns { teams: [team|null...], total }.
   */
  function bestSet(slots, opts) {
    opts = opts || {};
    const unique = opts.unique !== false;
    const f = opts.objective === "balanced" ? (p) => Math.sqrt(Math.max(0, p)) : (p) => p;
    const S = slots.length;
    const lists = slots.map((s) => (s.fixed ? [s.fixed] : s.cands || []));
    const bestF = lists.map((l) => (l.length ? f(l[0].power) : 0));
    const rem = new Array(S + 1).fill(0);
    for (let s = S - 1; s >= 0; s--) rem[s] = rem[s + 1] + bestF[s];
    let best = -1, bestPick = new Array(S).fill(null);
    const pick = new Array(S).fill(null);
    const used = new Set();
    let nodes = 0;
    const maxNodes = opts.maxNodes || 3e6;
    // identical slots (same candidate list): pick combinations, not permutations
    if (S > 1 && unique && slots.every((x) => !x.fixed && x.cands === slots[0].cands)) {
      const L = lists[0];
      (function dfsSym(s, from, total) {
        if (nodes++ > maxNodes) return;
        if (s === S) { if (total > best) { best = total; bestPick = pick.slice(); } return; }
        let any = false;
        for (let x = from; x < L.length; x++) {
          const c = L[x], v = f(c.power);
          if (total + v * (S - s) <= best) break; // every later pick is <= v
          if (c.members.some((k) => used.has(k))) continue;
          any = true;
          pick[s] = c;
          c.members.forEach((k) => used.add(k));
          dfsSym(s + 1, x + 1, total + v);
          c.members.forEach((k) => used.delete(k));
          pick[s] = null;
        }
        if (!any && total > best) { best = total; bestPick = pick.slice(); }
      })(0, 0, 0);
      return { teams: bestPick, total: bestPick.reduce((a, t) => a + (t ? t.power : 0), 0), objective: best, exhausted: nodes > maxNodes };
    }
    (function dfs(s, total) {
      if (nodes++ > maxNodes) return;
      if (s === S) { if (total > best) { best = total; bestPick = pick.slice(); } return; }
      const list = lists[s];
      let any = false;
      for (const c of list) {
        const v = f(c.power);
        if (total + v + rem[s + 1] <= best) break;
        if (unique && c.members.some((k) => used.has(k))) continue;
        any = true;
        pick[s] = c;
        if (unique) c.members.forEach((k) => used.add(k));
        dfs(s + 1, total + v);
        if (unique) c.members.forEach((k) => used.delete(k));
        pick[s] = null;
      }
      if (!any && total + rem[s + 1] > best) dfs(s + 1, total); // slot left empty (not enough agents)
    })(0, 0);
    return { teams: bestPick, total: bestPick.reduce((a, t) => a + (t ? t.power : 0), 0), objective: best, exhausted: nodes > maxNodes };
  }

  /** Convenience: best N teams for one context from the user's owned agents. */
  function bestTeams(user, ctxBase, n, opts) {
    opts = opts || {};
    const keys = ZZZ.store.owned(user).filter((k) => !(opts.exclude || []).includes(k));
    const states = ZZZ.build.states(user);
    const I = buildIndex(keys, Object.assign({ states }, ctxBase));
    const m = mask(I, () => true);
    const K = opts.topK || 300;
    const cands = top(I, m, K);
    const res = bestSet(Array.from({ length: n }, () => ({ cands })), opts);
    return Object.assign(res, { index: I });
  }

  ZZZ.opt = { buildIndex, members, team, mask, top, variant, topWith, bestSet, bestTeams };
})(typeof window !== "undefined" ? window : globalThis);
