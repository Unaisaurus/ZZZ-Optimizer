#!/usr/bin/env node
// Inline index.html's local stylesheet and scripts into one self-contained HTML file.
//   node tools/build-single-file.mjs            -> dist/zzz-team-optimizer.html
//   node tools/build-single-file.mjs out.html   -> out.html
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] || join(root, "dist", "zzz-team-optimizer.html"));
let html = readFileSync(join(root, "index.html"), "utf8");

const isLocal = (p) => !/^(https?:)?\/\//.test(p);
// a literal "</script" or "<!--" inside inlined code would end or confuse the script element
const safeScript = (s) => s.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) =>
  isLocal(href) ? `<style>\n${readFileSync(join(root, href), "utf8")}</style>` : m);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  isLocal(src) ? `<script>\n${safeScript(readFileSync(join(root, src), "utf8"))}\n</script>` : m);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out} (${Math.round(Buffer.byteLength(html) / 1024)} KiB)`);
