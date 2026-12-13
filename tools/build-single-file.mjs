#!/usr/bin/env node
// Inline index.html's local stylesheet, scripts and pictures into one self-contained HTML file.
//   node tools/build-single-file.mjs               -> dist/zzz-team-optimizer.html
//   node tools/build-single-file.mjs out.html      -> out.html
//   node tools/build-single-file.mjs --no-images   -> without the built-in pictures (about 2.5 MB smaller)
//   node tools/build-single-file.mjs --with-art    -> also the Mindscape Cinema art (about 11 MB more)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const noImages = args.includes("--no-images");
const withArt = args.includes("--with-art") && !noImages;
const out = resolve(args.find((a) => !a.startsWith("--")) || join(root, "dist", "zzz-team-optimizer.html"));
let html = readFileSync(join(root, "index.html"), "utf8");

// data/assets.js lists picture files; in one file they become data: URLs (each file stored once).
const MIME = { ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };
function inlineAssets(code) {
  const m = code.match(/window\.ZZZ_ASSETS = (\{[\s\S]*\});\s*$/);
  if (!m) return code;
  if (noImages) return "window.ZZZ_ASSETS = null;\n";
  const A = JSON.parse(m[1]);
  if (!withArt) delete A.mindscape; // the agent editor then shows no art
  if (A.ui) delete A.ui.thumb; // claude.ai's gallery picture
  const files = [], index = new Map();
  const walk = (map) => {
    for (const [k, rel] of Object.entries(map)) {
      if (rel && typeof rel === "object") { walk(rel); continue; } // e.g. mindscape: { agent: { "0": file } }
      if (!index.has(rel)) {
        index.set(rel, files.length);
        files.push(dataUrl(join(root, A.base || "", rel)));
      }
      map[k] = index.get(rel);
    }
  };
  for (const map of Object.values(A)) if (map && typeof map === "object") walk(map);
  A.base = "";
  return `(function () {
  var F = ${JSON.stringify(files)};
  var A = ${JSON.stringify(A)};
  function fill(o) { for (var k in o) { if (typeof o[k] === "number") o[k] = F[o[k]]; else if (o[k] && typeof o[k] === "object") fill(o[k]); } }
  for (var c in A) if (A[c] && typeof A[c] === "object") fill(A[c]);
  window.ZZZ_ASSETS = A;
})();
`;
}
const dataUrl = (path) => `data:${MIME[extname(path).toLowerCase()] || "application/octet-stream"};base64,` + readFileSync(path).toString("base64");

const isLocal = (p) => !/^(https?:)?\/\//.test(p);
// a literal "</script" or "<!--" inside inlined code would end or confuse the script element
const safeScript = (s) => s.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

// the tab icon goes inline too; the gallery thumbnail is only for the claude.ai copy
html = html.replace(/<link rel="artifact-thumbnail"[^>]*>\n?/, "");
html = html.replace(/<link rel="icon"([^>]*) href="([^"]+)">\n?/, (m, attrs, href) => {
  if (noImages || !isLocal(href)) return noImages ? "" : m;
  try { return `<link rel="icon"${attrs} href="${dataUrl(join(root, href))}">\n`; } catch { return ""; }
});
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) =>
  isLocal(href) ? `<style>\n${readFileSync(join(root, href), "utf8")}</style>` : m);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  isLocal(src) ? `<script>\n${safeScript((src === "data/assets.js" ? inlineAssets : String)(readFileSync(join(root, src), "utf8")))}\n</script>` : m);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out} (${Math.round(Buffer.byteLength(html) / 1024)} KiB)`);
