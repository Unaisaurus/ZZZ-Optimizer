#!/usr/bin/env node
// Checks the data files after an update (npm run check):
//   errors - mistakes that break something: a name or key in data/meta.js (hand-written) that the
//            game data (data/game-data.js, generated) doesn't have, an invalid value, ...
//   to do  - what a patch update still needs: new agents without ratings, pictures to add,
//            outdated data, expired offers, banner names the generator couldn't match.
// Exits with 1 when there are errors. The engine tests run the same checks.
const fs = require("fs"), vm = require("vm"), path = require("path");
const load = require("../tests/load.cjs");

const ROOT = path.join(__dirname, "..");
const TIERS = ["S+", "S", "A", "B", "C"];
const TEAM_TAGS = ["deadly", "shiyu", "budget"];

function localToday() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function loadAssets() {
  const ctx = {};
  ctx.window = ctx;
  try { vm.runInNewContext(fs.readFileSync(path.join(ROOT, "data", "assets.js"), "utf8"), ctx); } catch (e) { return null; }
  return ctx.ZZZ_ASSETS || null;
}

/** { errors: [...], todo: [...] } for a loaded app global (tests/load.cjs). */
function check(G, opts) {
  opts = opts || {};
  const { ZZZ } = G;
  const D = ZZZ.D, M = D.meta, game = D.game;
  const today = opts.today || localToday();
  const errors = [], todo = [];
  const err = (s) => errors.push(s);
  const n = ZZZ.util.norm;
  const agentKeys = new Set(D.agents.map((a) => a.key));
  const engineNames = new Set(D.engines.map((e) => n(e.name)));
  const bangbooNames = new Set(D.bangboo.map((b) => n(b.name)));
  const enemyNames = new Set(D.enemies.map((e) => n(e.name)));
  const pct = (v) => v == null || (typeof v === "number" && v >= 0 && v <= 100);

  // ---- game data (generated): things the app relies on
  for (const a of D.agents) {
    if (!D.elements[a.element]) err(`game data: ${a.key} has an unknown Attribute "${a.element}" (add it to ELEMENTS in tools/build_game_data.py)`);
    if (!D.specialties[a.specialty]) err(`game data: ${a.key} has an unknown Specialty "${a.specialty}" (add it to SPECIALTIES in tools/build_game_data.py)`);
    if (!["S", "A", "I"].includes(a.rarity)) err(`game data: ${a.key} has an unknown rank "${a.rarity}"`);
    const rb = a.recBuild;
    if (rb) {
      for (const id of [rb.four, rb.two, rb.twoAlt].filter(Boolean)) if (!D.discById[id]) err(`game data: ${a.key} recommends disc set ${id}, which isn't in discSets`);
      for (const slot of [4, 5, 6]) for (const st of (rb.mains && rb.mains[slot]) || []) if (!D.validMains[slot].includes(st)) err(`game data: ${a.key} disc ${slot} main stat "${st}" isn't valid for that slot`);
    }
  }

  // ---- data/meta.js (hand-written)
  for (const [k, m] of Object.entries(M.agents || {})) {
    const where = `data/meta.js agents.${k}`;
    if (!agentKeys.has(k)) { err(`${where}: no agent with this key in the game data`); continue; }
    if (m.t != null && !TIERS.includes(m.t)) err(`${where}: tier "${m.t}" (use ${TIERS.join(", ")})`);
    for (const f of ["dps", "sub", "stun", "sus"]) if (!pct(m[f])) err(`${where}: ${f} should be 0-100`);
    if (m.buf != null && !(Array.isArray(m.buf) && m.buf.length === 4)) err(`${where}: buf should be [crit, anomaly, sheer, sharp]`);
    if (m.field != null && !["on", "qs", "off", "sup"].includes(m.field)) err(`${where}: field "${m.field}" (use on, qs, off or sup)`);
    for (const p of Object.keys(m.syn || {})) if (!agentKeys.has(p)) err(`${where}: syn partner "${p}" isn't an agent key`);
    for (const e of Object.keys(m.eng || {})) if (!engineNames.has(n(e))) err(`${where}: eng "${e}" isn't a W-Engine name`);
    for (const s of Object.keys(m.allSpec || {})) if (!D.specialties[s]) err(`${where}: allSpec "${s}" isn't a Specialty`);
    for (const e of Object.keys(m.elemBuf || {})) if (!D.elements[e]) err(`${where}: elemBuf "${e}" isn't an Attribute`);
    if (typeof m.ms === "string" && !(M.msProfiles || {})[m.ms]) err(`${where}: ms profile "${m.ms}" isn't in msProfiles`);
    if (m.free) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(m.free.until || "")) err(`${where}: free.until should be a date like 2027-01-12`);
      else if (m.free.until < today) todo.push(`The free ${ZZZ.agentName(k)} offer ended on ${m.free.until}: remove \`free\` from data/meta.js agents.${k}.`);
    }
  }
  (M.teams || []).forEach((t, i) => {
    const where = `data/meta.js teams[${i}] "${t.name}"`;
    if (!Array.isArray(t.members) || t.members.length !== 3) err(`${where}: needs exactly 3 members`);
    for (const k of t.members || []) if (!agentKeys.has(k)) err(`${where}: "${k}" isn't an agent key`);
    if (t.tier != null && !TIERS.includes(t.tier)) err(`${where}: tier "${t.tier}"`);
    if (t.bangboo && !bangbooNames.has(n(t.bangboo))) err(`${where}: Bangboo "${t.bangboo}" isn't a Bangboo name`);
    for (const g of t.tags || []) if (!TEAM_TAGS.includes(g)) err(`${where}: tag "${g}" (use ${TEAM_TAGS.join(", ")})`);
  });
  for (const b of Object.keys((M.bangboo && M.bangboo.extra) || {})) if (!bangbooNames.has(n(b))) err(`data/meta.js bangboo.extra: "${b}" isn't a Bangboo name`);
  const C = M.challenges || {};
  for (const name of (C.deadly && C.deadly.current) || []) if (!enemyNames.has(n(name))) err(`data/meta.js challenges.deadly.current: "${name}" isn't an enemy name in the game data`);
  const targets = new Set(["all", ...ZZZ.DTYPES, ...Object.keys(D.specialties), ...Object.keys(D.elements)]);
  for (const m of (C.shiyu && C.shiyu.modifiers) || []) if (!targets.has(m.target) || !Number.isFinite(Number(m.pct))) err(`data/meta.js challenges.shiyu.modifiers: "${m.label}" needs a target (${[...targets].join(", ")}) and a pct`);

  // ---- what an update still needs
  const unrated = D.agents.filter((a) => !a.custom && !(M.agents || {})[a.key]).map((a) => a.name);
  if (unrated.length) todo.push(`Agents without ratings in data/meta.js (they use rough defaults): ${unrated.join(", ")}.`);
  const gv = game.meta && game.meta.gameVersion, mv = M.gameVersion;
  if (gv && mv && gv !== mv) todo.push(`data/meta.js was curated for ${mv} but the game data is ${gv}: review ratings, teams and challenges, then set gameVersion.`);
  const last = (game.patches || []).slice(-1)[0];
  if (last && last.end < today) todo.push(`The game data stops at patch ${last.version} (until ${last.end}): run tools/update-data.sh.`);
  if (!gv) todo.push("The game data has no current patch (generated outside a patch's dates?): run tools/update-data.sh.");
  const unnamed = D.agents.filter((a) => a.mats && [a.mats.boss, a.mats.expert].some((x) => /^New \S+ /.test(x || ""))).map((a) => a.name);
  if (unnamed.length) todo.push(`Materials not named in the sources yet (${unnamed.join(", ")}): run tools/update-data.sh again later.`);
  const unmatched = new Set();
  for (const b of D.banners || []) for (const s of (b.s || []).concat(b.a || [])) if (!ZZZ.store.resolveAgentKey(s)) unmatched.add(s);
  if (unmatched.size) todo.push(`Banner names not matched to an agent (add them to BANNER_ALIASES in tools/build_game_data.py): ${[...unmatched].join(", ")}.`);

  const A = opts.assets === undefined ? loadAssets() : opts.assets;
  if (A) {
    const lack = (label, list) => { if (list.length) todo.push(`No ${label} picture: ${list.join(", ")} (add it to the pictures folder, run tools/import-images.py).`); };
    lack("avatar", D.agents.filter((a) => !a.custom && !(A.agents || {})[a.key]).map((a) => a.name));
    lack("Mindscape art", D.agents.filter((a) => !a.custom && !(A.mindscape || {})[a.key]).map((a) => a.name));
    lack("W-Engine", D.engines.filter((e) => !(A.engines || {})[e.id]).map((e) => e.name));
    lack("Drive Disc", D.discSets.filter((d) => !(A.discs || {})[d.id]).map((d) => d.name));
    lack("Bangboo", D.bangboo.filter((b) => !(A.bangboo || {})[b.id]).map((b) => b.name));
    const key = (s) => String(s).normalize("NFKD").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
    lack("boss", ((C.deadly && C.deadly.current) || []).filter((nm) => !(A.bosses || {})[key(nm)]));
  }
  return { errors, todo };
}

module.exports = { check };

if (require.main === module) {
  const G = load();
  const { errors, todo } = check(G);
  if (errors.length) console.log(`Errors (${errors.length}):\n` + errors.map((e) => "  - " + e).join("\n"));
  if (todo.length) console.log(`${errors.length ? "\n" : ""}To do:\n` + todo.map((e) => "  - " + e).join("\n"));
  if (!errors.length && !todo.length) console.log("All good: the data files agree and nothing is waiting.");
  process.exit(errors.length ? 1 : 0);
}
