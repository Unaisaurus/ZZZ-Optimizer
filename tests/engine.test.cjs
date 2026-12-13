// Run with: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load.cjs");
const G = load();
const { ZZZ } = G;
const D = ZZZ.D;

function account(keys, preset = "maxed") {
  const u = ZZZ.store.blank();
  for (const k of keys) {
    const b = ZZZ.store.applyPreset(k, preset, null);
    const a = D.agentByKey[k];
    if (a.signature) b.engine = { id: a.signature, level: 60, phase: 1 };
    u.agents[k] = b;
  }
  return u;
}

test("data: agents, meta and teams are consistent", () => {
  assert.ok(D.agents.length >= 60);
  for (const a of D.agents) {
    assert.ok(D.elements[a.element], `${a.key} element`);
    assert.ok(D.specialties[a.specialty], `${a.key} specialty`);
  }
  for (const k of Object.keys(D.meta.agents)) assert.ok(D.agentByKey[k], `meta.agents.${k} has no game agent`);
  for (const t of D.meta.teams) for (const k of t.members) assert.ok(D.agentByKey[k], `team ${t.name}: ${k}`);
  for (const a of D.agents) {
    const rb = a.recBuild;
    if (!rb || !rb.mains) continue;
    for (const slot of [4, 5, 6]) for (const st of rb.mains[slot] || []) assert.ok(D.validMains[slot].includes(st), `${a.key} slot ${slot}: ${st}`);
  }
});

test("data: data/meta.js only names things the game data has (tools/check-data.cjs)", () => {
  const { check } = require("../tools/check-data.cjs");
  const { errors } = check(G, { assets: null, today: "2026-12-11" });
  assert.deepEqual(errors, []);
});

test("data: banner names resolve to agents and duplicate enemy names keep the first entry", () => {
  for (const b of D.banners) for (const s of b.s.concat(b.a)) assert.ok(ZZZ.store.resolveAgentKey(s), `banner ${b.version}: ${s}`);
  assert.deepEqual(Array.from(D.enemyByName[ZZZ.util.norm("Lumberjack")].weak), ["electric"]);
});

test("costs: a full agent build matches the game's totals", () => {
  const c = ZZZ.costs.fullAgent("ellen");
  assert.equal(c.dennies, 3705000);
  assert.equal(c.exp.agent, 900000);
  assert.equal(c.items["Hamster Cage Pass"], 5);
  const a = D.agentByKey.ellen;
  assert.deepEqual(Array.from(a.mats.chips, (n) => c.items[n]), [25, 75, 250]);
  assert.deepEqual(Array.from(D.costs.sealNames[a.specialty], (n) => c.items[n]), [4, 32, 30]);
  assert.equal(c.items[a.mats.expert], 60);
  assert.equal(c.items[a.mats.boss], 9);
});

test("costs: partial upgrades add up to the full build", () => {
  const b = ZZZ.store.defaultAgent();
  b.level = 1;
  const a = ZZZ.costs.upgrade("miyabi", b, { level: 40 });
  const b40 = Object.assign({}, b, { level: 40 });
  const rest = ZZZ.costs.upgrade("miyabi", b40, { level: 60 });
  const full = ZZZ.costs.upgrade("miyabi", b, { level: 60 });
  assert.equal(a.dennies + rest.dennies, full.dennies);
  assert.equal(a.exp.agent + rest.exp.agent, full.exp.agent);
});

test("scoring: a top meta team beats a pile of stunners", () => {
  const states = {};
  for (const a of D.agents) states[a.key] = { owned: true, B: 1, ms: 0, pot: 0 };
  const top = ZZZ.team.evaluate(["sunbringer", "roxy", "robin"], { states, mode: "general" });
  const bad = ZZZ.team.evaluate(["anby", "koleda", "lycaon"], { states, mode: "general" });
  assert.ok(top.score >= 90, "meta team score " + top.score);
  assert.ok(bad.score < top.score / 2, "stunner pile " + bad.score);
  assert.equal(top.carry, "sunbringer");
});

test("scoring: weaker builds score lower", () => {
  const keys = ["miyabi", "yanagi", "astra-yao"];
  const maxed = ZZZ.build.states(account(keys, "maxed"));
  const half = ZZZ.build.states(account(keys, "partial"));
  const s1 = ZZZ.team.evaluate(keys, { states: maxed, mode: "general" }).score;
  const s2 = ZZZ.team.evaluate(keys, { states: half, mode: "general" }).score;
  assert.ok(s1 > s2 * 1.2, `${s1} vs ${s2}`);
});

test("rules: 'same Attribute or Faction' conditions are parsed", () => {
  const withBoth = D.agents.filter((a) => /same Attribute or Faction/i.test((a.kit.additional.rule || {}).text || ""));
  for (const a of withBoth) {
    assert.ok(a.kit.additional.rule.sameAttribute && a.kit.additional.rule.sameFaction, a.key);
  }
});

test("optimizer: line-up teams never share agents and match brute force", () => {
  const keys = ["miyabi", "yanagi", "astra-yao", "ellen", "lycaon", "soukaku", "yixuan", "ju-fufu", "pan-yinhu", "jane", "seth", "caesar"];
  const u = account(keys, "built");
  const r = ZZZ.opt.bestTeams(u, { mode: "general" }, 3, { topK: 220 });
  const used = r.teams.filter(Boolean).flatMap((t) => t.members);
  assert.equal(new Set(used).size, used.length);
  // brute force over all disjoint triples of teams
  const I = r.index, combos = [];
  for (let t = 0; t < I.N; t++) combos.push(ZZZ.opt.team(I, t));
  let best = 0;
  for (let x = 0; x < combos.length; x++) for (let y = x + 1; y < combos.length; y++) {
    const A = combos[x], B = combos[y];
    if (A.members.some((k) => B.members.includes(k))) continue;
    for (let z = y + 1; z < combos.length; z++) {
      const C = combos[z];
      if (C.members.some((k) => A.members.includes(k) || B.members.includes(k))) continue;
      best = Math.max(best, A.power + B.power + C.power);
    }
  }
  assert.ok(Math.abs(best - r.total) < 1e-9, `optimizer ${r.total} vs brute force ${best}`);
});

test("import: names for agents, engines, disc sets and stats", () => {
  const { user, warnings } = ZZZ.store.importJSON(JSON.stringify({ agents: [
    { name: "Hoshimi Miyabi", m: "M1", skills: [12, 8, 8, 10, 12], core: "F", engine: { name: "Hailstorm Shrine" }, discs: { four: "Branch & Blade Song", m4: "CRIT Rate", m5: "Ice DMG%" } },
    { name: "Not An Agent" },
  ] }));
  const m = user.agents.miyabi;
  assert.equal(m.m, 1); assert.equal(m.core, 6); assert.equal(m.skills.basic, 12); assert.equal(m.skills.dodge, 8);
  assert.equal(m.engine.id, D.agentByKey.miyabi.signature);
  assert.equal(m.discs.four, D.discByName[ZZZ.util.norm("Branch & Blade Song")].id);
  assert.equal(m.discs.m4, "crit_rate"); assert.equal(m.discs.m5, "ice_dmg");
  assert.equal(warnings.length, 1);
});

test("import: garbage never crashes and yields valid data", () => {
  const u = ZZZ.store.migrate({ agents: { miyabi: { owned: 1, m: 99, level: -5, skills: { basic: "x" }, engine: { id: "abc" } } }, settings: { sigEngines: "bogus" } });
  assert.equal(u.agents.miyabi.m, 6); assert.equal(u.agents.miyabi.level, 1); assert.equal(u.agents.miyabi.skills.basic, 1);
  assert.equal(u.agents.miyabi.engine.id, null); assert.equal(u.settings.sigEngines, "low");
  assert.throws(() => ZZZ.store.importJSON("{not json"));
});

test("pull rules: no limited S-Rank dupes, signature engines follow the setting", () => {
  const u = account(["miyabi", "yanagi", "astra-yao", "anby", "nicole", "billy", "soukaku", "lycaon", "ellen"], "built");
  for (const k of ["miyabi", "astra-yao"]) u.agents[k].engine = { id: null, level: 60, phase: 1 };
  u.settings.noLimitedDupes = true;
  u.settings.sigEngines = "low";
  let r = ZZZ.pulls.advise(u, { teams: 3 });
  assert.ok(r.dupes.every((d) => !ZZZ.isLimitedS(D.agentByKey[d.key])), "limited S dupes listed");
  assert.ok(r.dupes.some((d) => d.key === "anby"), "A-rank dupes still listed");
  assert.ok(r.engines.every((e) => e.priority === "low"));
  u.settings.sigEngines = "never";
  r = ZZZ.pulls.advise(u, { teams: 3 });
  assert.equal(r.engines.length, 0);
  u.settings.noLimitedDupes = false;
  r = ZZZ.pulls.advise(u, { teams: 3 });
  assert.ok(r.dupes.some((d) => d.key === "miyabi"));
});

test("pulls: a banner is still on during its last day; story agents are never dupes", () => {
  const b = D.banners.find((x) => x.s.length && x.end > x.start);
  const key = ZZZ.store.resolveAgentKey(b.s[0]);
  assert.equal(ZZZ.pulls.availability(key, b.end).status === "now" || !!D.agentMeta[key].free, true);
  assert.equal(ZZZ.pulls.todayStr(new Date(2027, 0, 5, 23, 30)), "2027-01-05"); // local date, not UTC
  const u = account(["pyrois", "anby", "nicole", "billy"], "built");
  const r = ZZZ.pulls.advise(u, { teams: 1 });
  assert.ok(!r.dupes.some((d) => d.key === "pyrois"));
  assert.equal(D.agentByKey.pyrois.rarity, "I");
});

test("saving: settings are checked and a hand-written agent list means owned", () => {
  const u = ZZZ.store.migrate({ settings: { lineup: 99, theme: "neon", assumeBuild: "x", hideUnreleased: "yes", junk: 1 } });
  assert.equal(u.settings.lineup, 5); assert.equal(u.settings.theme, "auto"); assert.equal(u.settings.assumeBuild, "built");
  assert.equal(u.settings.hideUnreleased, false); assert.ok(!("junk" in u.settings));
  const { user } = ZZZ.store.importJSON(JSON.stringify({ agents: { Miyabi: { m: 1 }, Lycaon: { owned: false } } }));
  assert.equal(user.agents.miyabi.owned, true);
  assert.equal(user.agents.lycaon.owned, false);
});

test("planner: steps are priced and sorted by gain", () => {
  const u = account(["miyabi", "yanagi", "astra-yao", "ellen", "lycaon", "soukaku"], "partial");
  const r = ZZZ.planner.recommend(u, { teams: 2 });
  assert.ok(r.items.length > 0);
  for (let i = 1; i < r.items.length; i++) assert.ok(r.items[i - 1].gain >= r.items[i].gain);
  for (const it of r.items) assert.ok(it.cost.dennies >= 0);
  assert.ok(r.items.some((it) => it.kind === "level" || it.kind === "skills" || it.kind === "core"));
});

test("custom agents: a minimal entry works everywhere", () => {
  const user = ZZZ.store.blank();
  user.customAgents = [{ key: "test-agent", name: "Test Agent", element: "fire", specialty: "attack", meta: { dps: 90 } }];
  ZZZ.init(G.ZZZ_GAME, G.ZZZ_META, user);
  const a = ZZZ.D.agentByKey["test-agent"];
  assert.ok(a && a.kit.additional.rule);
  assert.equal(ZZZ.D.agentMeta["test-agent"].dps, 90);
  const states = {};
  for (const k of ["test-agent", "lucy", "lighter"]) states[k] = { owned: true, B: 1, ms: 0, pot: 0 };
  const ev = ZZZ.team.evaluate(["test-agent", "lighter", "lucy"], { states, mode: "general" });
  assert.equal(ev.carry, "test-agent");
  assert.ok(ZZZ.costs.fullAgent("test-agent").dennies > 0);
  ZZZ.init(G.ZZZ_GAME, G.ZZZ_META, null);
});

test("saving: a reloaded roster keeps the upgrade plan and every field", () => {
  const u = account(["miyabi", "astra-yao"], "built");
  const step = ZZZ.planner.steps(u, "miyabi")[0];
  u.goals = [{ key: "miyabi", id: step.id, label: step.label }];
  u.settings.sigEngines = "never";
  u.challenge = { type: "deadly", slots: [] };
  const again = ZZZ.store.migrate(JSON.parse(JSON.stringify(u)));
  assert.deepEqual(Array.from(again.goals, (g) => Object.assign({}, g)), u.goals);
  // loading twice changes nothing (the claude.ai sync compares saved copies this way)
  const sig = (x) => JSON.stringify(Object.assign({}, x, { updated: null }));
  assert.equal(sig(ZZZ.store.migrate(JSON.parse(JSON.stringify(again)))), sig(again));
  assert.equal(again.settings.sigEngines, "never");
});
