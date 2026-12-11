// Loads the app's classic scripts into a sandbox (no browser needed) and returns its global.
const fs = require("fs"), vm = require("vm"), path = require("path");
const ROOT = path.join(__dirname, "..");
const FILES = [
  "data/game-data.js", "data/meta.js",
  "js/engine/core.js", "js/engine/store.js", "js/engine/build.js", "js/engine/team.js",
  "js/engine/optimizer.js", "js/engine/costs.js", "js/engine/planner.js", "js/engine/pulls.js",
];
module.exports = function load() {
  const ctx = { console, Math, JSON, Date, Object, Array, Map, Set, Number, String, RegExp, Float64Array, Uint8Array, Uint16Array, Int8Array, Int32Array, Error, TypeError };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  ctx.ZZZ.init(ctx.ZZZ_GAME, ctx.ZZZ_META, null);
  return ctx;
};
