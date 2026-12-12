#!/usr/bin/env node
// Inline index.html's local stylesheet, scripts and pictures into one self-contained HTML file.
//   node tools/build-single-file.mjs               -> dist/zzz-team-optimizer.html
//   node tools/build-single-file.mjs out.html      -> out.html
//   node tools/build-single-file.mjs --no-images   -> without the built-in pictures (about 2.5 MB smaller)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const noImages = args.includes("--no-images");
const out = resolve(args.find((a) => !a.startsWith("--")) || join(root, "dist", "zzz-team-optimizer.html"));
let html = readFileSync(join(root, "index.html"), "utf8");

// data/assets.js lists picture files; in one file they become data: URLs (each file stored once).
const MIME = { ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
function inlineAssets(code) {
  const m = code.match(/window\.ZZZ_ASSETS = (\{[\s\S]*\});\s*$/);
  if (!m) return code;
  if (noImages) return "window.ZZZ_ASSETS = null;\n";
  const A = JSON.parse(m[1]);
  const files = [], index = new Map();
  for (const map of Object.values(A)) {
    if (!map || typeof map !== "object") continue;
    for (const [k, rel] of Object.entries(map)) {
      if (!index.has(rel)) {
        index.set(rel, files.length);
        files.push(`data:${MIME[extname(rel).toLowerCase()] || "application/octet-stream"};base64,` + readFileSync(join(root, A.base || "", rel)).toString("base64"));
      }
      map[k] = index.get(rel);
    }
  }
  A.base = "";
  return `(function () {
  var F = ${JSON.stringify(files)};
  var A = ${JSON.stringify(A)};
  for (var c in A) if (A[c] && typeof A[c] === "object") for (var k in A[c]) A[c][k] = F[A[c][k]];
  window.ZZZ_ASSETS = A;
})();
`;
}

const isLocal = (p) => !/^(https?:)?\/\//.test(p);
// a literal "</script" or "<!--" inside inlined code would end or confuse the script element
const safeScript = (s) => s.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) =>
  isLocal(href) ? `<style>\n${readFileSync(join(root, href), "utf8")}</style>` : m);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  isLocal(src) ? `<script>\n${safeScript((src === "data/assets.js" ? inlineAssets : String)(readFileSync(join(root, src), "utf8")))}\n</script>` : m);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out} (${Math.round(Buffer.byteLength(html) / 1024)} KiB)`);
