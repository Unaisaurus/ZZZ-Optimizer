/*
 * Pull advisor: how much each agent you don't own would add to your account (same account
 * value as the planner), when you can get them, and the value of signature W-Engines and of
 * dupes you may get anyway. Personal rules from settings are applied here:
 *   settings.noLimitedDupes  -> limited S-Rank dupes are never suggested
 *   settings.sigEngines      -> "never" hides signature W-Engines, "low" ranks them separately
 */
(function (root) {
  "use strict";
  const ZZZ = (root.ZZZ = root.ZZZ || {});

  /** Today as YYYY-MM-DD in the viewer's own time zone (banner dates are calendar days). */
  function todayStr(d) {
    const x = d || new Date();
    return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
  }
  // A banner's end date is its last day, or the day the next phase starts: either way it's still on.
  const running = (b, today) => b.start <= today && today <= b.end;

  /** Banner status for an agent: { status, label, start, end } */
  function availability(key, today) {
    const D = ZZZ.D;
    const a = D.agentByKey[key];
    const m = D.agentMeta[key];
    today = today || todayStr();
    if (m.free && m.free.until >= today) return { status: "free", label: `Free: ${m.free.how} (until ${m.free.until})`, end: m.free.until };
    const names = [a.fullName, a.name].map(ZZZ.util.norm);
    const featured = (b) => (b.s || []).some((s) => names.includes(ZZZ.util.norm(s)) || ZZZ.store.resolveAgentKey(s) === key);
    const now = D.banners.find((b) => running(b, today) && featured(b));
    if (now) return { status: "now", label: `On banner now (until ${now.end})`, start: now.start, end: now.end };
    const next = D.banners.filter((b) => b.start > today && featured(b)).sort((x, y) => x.start.localeCompare(y.start))[0];
    if (next) return { status: "soon", label: `Banner from ${next.start}`, start: next.start, end: next.end };
    if (a.banner === "standard") return { status: "standard", label: "Standard pool (random, can't be targeted)" };
    if (a.banner === "free") return { status: "owned-free", label: "Free (story reward)" };
    const last = (a.runs || []).slice(-1)[0];
    return { status: "wait", label: last ? `Limited: last banner ${last}, wait for a rerun` : "Limited: wait for a banner" };
  }

  /**
   * The engine a new agent would realistically use: the best spare one you own, otherwise the
   * best standard (event/shop) A-Rank engine of the same Specialty at max refinement.
   */
  function defaultEngine(user, key) {
    const a = ZZZ.D.agentByKey[key];
    let best = null;
    for (const [id, inv] of ZZZ.planner.freeEngines(user, key)) {
      const f = ZZZ.build.engineFactor(key, { id, level: 60, phase: inv.phase }).W;
      if (!best || f > best.f) best = { id, f, phase: inv.phase };
    }
    const generic = ZZZ.D.engines.filter((e) => e.rarity === "A" && e.standard && e.specialty === a.specialty)
      .map((e) => ({ id: e.id, f: ZZZ.build.engineFactor(key, { id: e.id, level: 60, phase: 5 }).W, phase: 5 }))
      .sort((x, y) => y.f - x.f)[0];
    if (generic && (!best || generic.f > best.f)) best = generic;
    return best ? { id: best.id, level: 60, phase: best.phase } : null;
  }

  /** A realistic "freshly pulled and built" state, honouring settings.assumeBuild. */
  function assumedBuild(user, key) {
    const preset = user.settings.assumeBuild === "maxed" ? "maxed" : user.settings.assumeBuild === "partial" ? "partial" : "built";
    const b = ZZZ.store.applyPreset(key, preset, ZZZ.store.defaultAgent());
    const e = defaultEngine(user, key);
    if (e) b.engine = e;
    return b;
  }

  function advise(user, opts) {
    opts = opts || {};
    const D = ZZZ.D;
    const today = opts.today || todayStr();
    const base = ZZZ.planner.baseline(user, Object.assign({}, opts, { pool: "all" }));
    const s = user.settings;
    const out = { base, agents: [], engines: [], dupes: [], today };

    // 1) agents you don't own
    for (const a of D.agents) {
      const b = user.agents[a.key];
      if (b && b.owned) continue;
      if (s.hideUnreleased && a.banner === "upcoming") continue;
      const st = ZZZ.build.state(a.key, assumedBuild(user, a.key));
      const r = ZZZ.planner.whatIf(base, a.key, st);
      const av = availability(a.key, today);
      out.agents.push({ key: a.key, dV: r.dV, dBest: r.dBest, bestAfter: r.bestAfter, gain: r.dV + 0.3 * r.dBest, availability: av,
        newTeam: r.set.teams.find((t) => t && t.members.includes(a.key)) || null });
    }
    out.agents.sort((x, y) => y.gain - x.gain);

    // 2) signature W-Engines for agents you own (respecting the Master Tape preference)
    if (s.sigEngines !== "never") {
      const inv = ZZZ.store.ownedEngines(user);
      for (const key of ZZZ.store.owned(user)) {
        const a = D.agentByKey[key];
        if (!a.signature || inv.has(a.signature)) continue;
        const e = D.engineById[a.signature];
        if (!e || e.standard) continue;
        const b = ZZZ.util.clone(ZZZ.store.getAgent(user, key));
        b.engine = { id: a.signature, level: 60, phase: 1 };
        const r = ZZZ.planner.whatIf(base, key, ZZZ.build.state(key, b));
        if (r.dV + 0.3 * r.dBest <= 0.1) continue;
        out.engines.push({ engineId: e.id, name: e.name, key, dV: r.dV, dBest: r.dBest, gain: r.dV + 0.3 * r.dBest, priority: s.sigEngines === "low" ? "low" : "normal" });
      }
      out.engines.sort((x, y) => y.gain - x.gain);
    }

    // 3) dupes you may get anyway (A-Ranks and standard S-Ranks; limited S only if allowed)
    for (const key of ZZZ.store.owned(user)) {
      const a = D.agentByKey[key];
      const b = ZZZ.store.getAgent(user, key);
      if (b.m >= 6 || a.banner === "free") continue; // story agents (Pyrois) aren't on banners
      const limited = ZZZ.isLimitedS(a);
      if (limited && s.noLimitedDupes) continue;
      const nb = ZZZ.util.clone(b);
      nb.m = b.m + 1;
      const r = ZZZ.planner.whatIf(base, key, ZZZ.build.state(key, nb));
      out.dupes.push({ key, nextM: nb.m, dV: r.dV, dBest: r.dBest, gain: r.dV + 0.3 * r.dBest, limited, text: (a.kit.mindscapes[nb.m - 1] || {}).title || "" });
    }
    out.dupes.sort((x, y) => y.gain - x.gain);
    return out;
  }

  /** Banners running now / coming up, with featured agents resolved to keys. */
  function banners(today) {
    const D = ZZZ.D;
    today = today || todayStr();
    const map = (b) => Object.assign({}, b, { sKeys: (b.s || []).map(ZZZ.store.resolveAgentKey).filter(Boolean), aKeys: (b.a || []).map(ZZZ.store.resolveAgentKey).filter(Boolean) });
    return {
      now: D.banners.filter((b) => running(b, today)).map(map),
      soon: D.banners.filter((b) => b.start > today).map(map),
    };
  }

  ZZZ.pulls = { availability, defaultEngine, assumedBuild, advise, banners, todayStr };
})(typeof window !== "undefined" ? window : globalThis);
