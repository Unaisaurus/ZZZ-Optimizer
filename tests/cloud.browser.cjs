// Browser test of claude.ai saving (optional; needs Playwright with Chromium):
//   node tests/cloud.browser.cjs             -> tests index.html
//   node tests/cloud.browser.cjs dist/x.html -> tests a single-file build
// Runs the app against a fake of the artifact runtime (window.claude: db, user, downloads) and checks
// that a roster is never lost or overwritten with starter data: first visit, another device saving,
// unsynced edits in this browser, both sides changed, a copy cached from an earlier visit, failed
// writes, the upgrade plan surviving a reload, and the download button.
const assert = require("assert");
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");

const file = path.resolve(__dirname, "..", process.argv[2] || "index.html");
const url = pathToFileURL(file).href;

/** Runs in the page before its scripts: a small in-memory stand-in for the platform. */
function installFake(cfg) {
  const freeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const st = { doc: cfg.stored ? freeze(clone(cfg.stored)) : null, writes: 0, failWrites: cfg.failWrites || 0, saves: [], path: null };
  const listeners = new Set();
  window.__fake = st;
  const snap = (data, fromCache, pending) => Object.freeze({
    id: "roster", exists: !!data, data: () => data || undefined, metadata: Object.freeze({ fromCache, hasPendingWrites: pending }),
  });
  const emit = (s) => listeners.forEach((f) => f(s));
  const ref = Object.freeze({
    id: "roster",
    get: async () => snap(st.doc, false, false),
    set: (data) => new Promise((resolve, reject) => {
      if (st.failWrites > 0) { st.failWrites--; setTimeout(() => reject({ code: "unavailable", message: "fake outage" }), 30); return; }
      st.doc = freeze(clone(data));
      st.writes++;
      emit(snap(st.doc, false, true));                     // latency compensation
      setTimeout(() => emit(snap(st.doc, false, false)), 20); // confirmed, before set() resolves
      setTimeout(resolve, 40);
    }),
    onSnapshot(next) {
      listeners.add(next);
      if ("cached" in cfg) setTimeout(() => next(snap(cfg.cached ? freeze(clone(cfg.cached)) : null, true, false)), 20);
      setTimeout(() => next(snap(st.doc, false, false)), cfg.delay || 80);
      return () => listeners.delete(next);
    },
  });
  const db = Object.freeze({
    doc(p) { if (!/^data\/users\/[^/]+\/roster$/.test(p)) throw new TypeError("bad path " + p); st.path = p; return ref; },
  });
  const user = Object.freeze({ id: async () => "viewer-1" });
  const downloads = Object.freeze({
    save: async (r) => { st.saves.push({ filename: r.filename, head: String(r.data).slice(0, 1), size: String(r.data).length }); return { status: "saved" }; },
  });
  const caps = { db, user, downloads };
  window.claude = Object.freeze({ use: (name) => new Promise((res) => setTimeout(() => res(caps[name] || null), 30)) });
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  let ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/^https?:/, (r) => r.abort());

  async function visit(cfg, hash = "#data") {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript(installFake, cfg);
    await page.goto(url + hash);
    await page.waitForSelector("header .meta");
    return page;
  }
  const fake = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__fake)));
  const ownedIn = (u) => Object.values(u.agents || {}).filter((a) => a.owned).length;
  const shownOwned = async (page) => Number((await page.textContent("header .brand .meta")).match(/(\d+) of \d+ agents owned/)[1]);
  const waitBadge = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("header [role=status]").textContent), re.source, { timeout: 15000 });
  const waitFake = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 });
  const settle = (page, ms = 1800) => page.waitForTimeout(ms);
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const edited = (doc, mut) => { const d = JSON.parse(JSON.stringify(doc)); mut(d.user); return d; };
  const unownFirst = (u) => { const k = Object.keys(u.agents).find((x) => u.agents[x].owned); u.agents[k].owned = false; };

  // 1. First visit, nothing stored: no starter data is written; loading the demo is saved.
  let page = await visit({ stored: null });
  await waitBadge(page, /Saved to your Claude account/);
  await settle(page);
  assert.strictEqual((await fake(page)).writes, 0, "nothing should be written on a first visit");
  await button(page, "Load demo roster").click();
  await waitFake(page, () => window.__fake.writes > 0 && window.__fake.doc.user);
  let f = await fake(page);
  assert.strictEqual(f.path, "data/users/viewer-1/roster");
  assert.strictEqual(f.doc.v, 1);
  assert.ok(typeof f.doc.savedAt === "string");
  const demoOwned = ownedIn(f.doc.user);
  assert.ok(demoOwned >= 30, "demo roster saved");
  const doc1 = f.doc;
  await page.close();

  // 2. Reload with the same data: nothing rewritten.
  page = await visit({ stored: doc1 });
  await waitBadge(page, /Saved to your Claude account/);
  await settle(page);
  assert.strictEqual((await fake(page)).writes, 0, "unchanged data must not be rewritten");
  assert.strictEqual(await shownOwned(page), demoOwned);
  await page.close();

  // 3. Another device saved since: the stored copy wins.
  const doc2 = edited(doc1, (u) => { unownFirst(u); u.settings.sigEngines = "normal"; });
  page = await visit({ stored: doc2 });
  await page.waitForFunction((n) => document.querySelector("header .brand .meta").textContent.includes(n + " of"), demoOwned - 1, { timeout: 15000 });
  await settle(page);
  assert.strictEqual((await fake(page)).writes, 0, "taking the stored copy must not write");
  await page.close();

  // 4. An edit here that couldn't be saved (store unchanged since): it is uploaded on the next visit.
  page = await visit({ stored: doc2, failWrites: 2 });
  await waitBadge(page, /Saved to your Claude account/);
  await button(page, "Never suggest").click();
  await waitBadge(page, /browser only/);
  assert.strictEqual((await fake(page)).writes, 0);
  await page.close();
  page = await visit({ stored: doc2 });
  await waitFake(page, () => window.__fake.writes === 1 && window.__fake.doc.user.settings.sigEngines === "never");
  await waitBadge(page, /Saved to your Claude account/);
  const doc4 = (await fake(page)).doc;
  assert.strictEqual(ownedIn(doc4.user), demoOwned - 1, "the upload keeps the rest of the roster");
  await page.close();

  // 5. Both changed: the stored copy wins and nothing is written.
  page = await visit({ stored: doc4, failWrites: 2 });
  await waitBadge(page, /Saved to your Claude account/);
  await button(page, "Low priority").click();
  await waitBadge(page, /browser only/);
  await page.close();
  const doc5 = edited(doc4, (u) => { unownFirst(u); u.settings.sigEngines = "normal"; });
  page = await visit({ stored: doc5 });
  await page.waitForFunction((n) => document.querySelector("header .brand .meta").textContent.includes(n + " of"), demoOwned - 2, { timeout: 15000 });
  await settle(page);
  f = await fake(page);
  assert.strictEqual(f.writes, 0, "a conflict must not overwrite the stored copy");
  assert.strictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("zzz-optimizer:user")).settings.sigEngines), "normal");
  await page.close();

  // 6. The upgrade plan survives a reload (local storage and the store).
  page = await visit({ stored: doc5 }, "#invest");
  await waitBadge(page, /Saved to your Claude account/);
  await button(page, "Add to plan").first().click();
  await waitFake(page, () => window.__fake.writes > 0 && (window.__fake.doc.user.goals || []).length === 1);
  const doc6 = (await fake(page)).doc;
  await page.close();
  page = await visit({ stored: doc6 }, "#invest");
  await button(page, "In plan ✓").first().waitFor({ timeout: 15000 });
  await settle(page);
  assert.strictEqual((await fake(page)).writes, 0);
  await page.close();

  // 7. A new browser with an older cached copy: shows the stored copy, writes nothing; downloads work.
  await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/^https?:/, (r) => r.abort());
  page = await visit({ stored: doc6, cached: doc2, delay: 500 });
  await page.waitForFunction((n) => document.querySelector("header .brand .meta").textContent.includes(n + " of"), demoOwned - 2, { timeout: 15000 });
  await settle(page);
  assert.strictEqual((await fake(page)).writes, 0, "a fresh browser must not overwrite the store");
  await button(page, "Download file").click();
  await waitFake(page, () => window.__fake.saves.length === 1);
  f = await fake(page);
  assert.match(f.saves[0].filename, /^zzz-roster-\d{4}-\d{2}-\d{2}\.json$/);
  assert.strictEqual(f.saves[0].head, "{");
  await page.close();

  await browser.close();
  if (errors.length) { console.error("Script errors:\n" + errors.join("\n")); process.exit(1); }
  console.log("cloud sync test passed:", path.relative(process.cwd(), file));
})().catch((e) => { console.error(e); process.exit(1); });
