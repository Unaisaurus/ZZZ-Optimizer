// Browser smoke test (optional; needs Playwright with Chromium):
//   node tests/smoke.browser.cjs            -> tests index.html
//   node tests/smoke.browser.cjs dist/x.html -> tests a single-file build
// Opens the app from disk, loads the demo roster, visits every tab and fails on any script error.
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");

const file = path.resolve(__dirname, "..", process.argv[2] || "index.html");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
  await page.route(/^https?:/, (r) => r.abort()); // offline: fonts and pictures must not matter
  await page.goto(pathToFileURL(file).href + "#data");
  await page.click("text=Load demo roster");
  const waitIdle = () => page.waitForFunction(() => !document.querySelector(".spin"), null, { timeout: 30000 });
  const checks = {
    teams: ".team", roster: ".acard", gear: "table", challenges: ".slot", invest: "text=Add to plan", pulls: "text=Agents you don't own", data: "text=Back up",
  };
  for (const [tab, sel] of Object.entries(checks)) {
    await page.evaluate((t) => (location.hash = "#" + t), tab);
    await page.waitForSelector(sel, { timeout: 30000 });
    await waitIdle();
  }
  await page.evaluate(() => (location.hash = "#roster"));
  await page.click(".acard >> nth=0");
  await page.waitForSelector(".drawer");
  await page.keyboard.press("Escape");
  await browser.close();
  if (errors.length) { console.error("Script errors:\n" + errors.join("\n")); process.exit(1); }
  console.log("smoke test passed:", path.relative(process.cwd(), file));
})().catch((e) => { console.error(e); process.exit(1); });
