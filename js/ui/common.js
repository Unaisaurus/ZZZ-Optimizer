/*
 * Shared UI pieces (Preact + htm, no build step): app context, small controls, avatars,
 * cost tables, team cards and a cached "compute after paint" hook for the heavier engine calls.
 */
(function () {
  "use strict";
  const { html, createContext, useContext, useState, useEffect, useRef } = htmPreact;
  const ZUI = (window.ZUI = window.ZUI || {});
  const U = ZZZ.util;

  const AppCtx = createContext(null);
  const useApp = () => useContext(AppCtx);

  // ---------- formatting ----------
  const fmt = (n) => U.fmt(n);
  const pct = (x) => Math.round(100 * x) + "%";
  const signed = (x, d = 1) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
  const elOf = (k) => ZZZ.D.elements[k] || { name: k, color: "#888" };
  const specName = (s) => (ZZZ.D.specialties[s] || { name: s }).name;
  const agentOf = (k) => ZZZ.D.agentByKey[k];
  const statLabel = (s) => (s && ZZZ.D.statLabels[s]) || s || "—";
  const cls = (...xs) => xs.filter(Boolean).join(" ");

  // ---------- bundled pictures ----------
  // data/assets.js is made by tools/import-images.py from the "ZZZ Useful pngs" folder:
  // { base, agents: { key: file }, engines: { id: file }, materials: { akey(name): file }, ... }.
  const akey = (s) => String(s == null ? "" : s).normalize("NFKD").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
  // The claude.ai copy (tools/build-artifact.mjs) keeps some categories in "pack" scripts of data: URLs,
  // listed in assets.packs and loaded the first time a picture of theirs is asked for. Each pack calls
  // ZZZ_PACK (defined in its data/assets.js), which fires "zzz-pictures" so the app draws again.
  const packsAsked = {};
  function loadPack(cat) {
    const m = window.ZZZ_ASSETS, src = m && m.packs && m.packs[cat];
    if (!src || packsAsked[src]) return;
    packsAsked[src] = true;
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    document.head.appendChild(s);
  }
  function assetSrc(cat, key) {
    const m = window.ZZZ_ASSETS;
    if (!m || !cat || key == null) return null;
    if (!m[cat]) { loadPack(cat); return null; }
    const rel = m[cat][key];
    return rel ? (/^data:/.test(rel) ? rel : (m.base || "") + rel) : null;
  }
  const matSrc = (name) => assetSrc("materials", akey(name));
  const packPending = (cat) => { const m = window.ZZZ_ASSETS; return !!(m && !m[cat] && m.packs && m.packs[cat]); };
  /** A material's picture, or the game's "unknown" icon until the folder has one (not while they load). */
  const matPic = (name) => matSrc(name) || (packPending("materials") ? null : assetSrc("ui", "unknown"));
  const picsOn = (app) => !app || app.user.settings.imageMode !== "off";

  /**
   * A bundled picture, or nothing when there is none or pictures are off. `glyph` is for white
   * artwork (stat and menu icons): CSS darkens it on light backgrounds. (A CSS mask would follow
   * the text color exactly, but masks don't load when the app is opened as a file.)
   */
  function Pic({ cat, k, src: src0, size = 18, w, alt = "", title, class: c, glyph }) {
    const app = useApp();
    const src = src0 || assetSrc(cat, k);
    if (!src || !picsOn(app)) return null;
    const box = `width:${w || size}px;height:${size}px`;
    // a file that's gone (or a copy without the pictures folder) hides instead of showing a broken image
    return html`<img class=${cls("pic", glyph && "glyph", c)} src=${src} style=${box} alt=${alt} title=${title} loading="lazy" decoding="async" draggable="false"
      onError=${(e) => (e.currentTarget.style.display = "none")} onLoad=${(e) => (e.currentTarget.style.display = "")} />`;
  }

  // ---------- images ----------
  // Online pictures are probed once: until one loads, initials are shown; if the probe fails
  // (offline, or a sandbox that blocks remote images) we never request the rest.
  let probe = "unknown"; // unknown | ok | bad
  let probing = false;
  const waiters = new Set();
  function startProbe(url) {
    if (probing || probe !== "unknown") return;
    probing = true;
    const done = (st) => { if (probe !== "unknown") return; probe = st; waiters.forEach((f) => f()); waiters.clear(); };
    const im = new Image();
    im.onload = () => done("ok");
    im.onerror = () => done("bad");
    setTimeout(() => done("bad"), 8000);
    im.src = url;
  }
  function avatarSrc(a, s) {
    const mode = (s && s.imageMode) || "bundled";
    if (!a || mode === "off") return null;
    if (mode === "local") {
      return (s.localImagePattern || "assets/agents/{name}.png")
        .replace(/\{name\}/g, a.name).replace(/\{fullName\}/g, a.fullName || a.name).replace(/\{key\}/g, a.key).replace(/\{id\}/g, a.id);
    }
    if (mode === "bundled") { const b = assetSrc("agents", a.key); if (b) return b; } // newer agents fall back to online
    if (!a.img || !a.img.circle || platform.inArtifact) return null; // claude.ai blocks remote images
    const url = ZZZ.D.game.meta.imageBase.enka + a.img.circle;
    if (probe === "unknown") { startProbe(url); return null; }
    return probe === "ok" ? url : null;
  }
  function initials(name) {
    const w = String(name).split(/[\s.-]+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase();
  }

  function Avatar({ k, size = 44, off }) {
    const app = useApp();
    const a = agentOf(k);
    const [bad, setBad] = useState(false);
    const [, force] = useState(0);
    useEffect(() => {
      if (probe !== "unknown") return;
      const f = () => force((x) => x + 1);
      waiters.add(f);
      return () => waiters.delete(f);
    }, []);
    if (!a) return null;
    const src = bad ? null : avatarSrc(a, app.user.settings);
    const style = `width:${size}px;height:${size}px;font-size:${size}px;--el:${elOf(a.element).color}`;
    return html`<span class=${cls("av", off && "off")} style=${style} title=${a.name}>
      ${src ? html`<img src=${src} alt="" loading="lazy" onError=${() => setBad(true)} />` : html`<b>${initials(a.name)}</b>`}
    </span>`;
  }

  /** Attribute tag; `compact` shows only the icon (when there is one), with the name as its label. */
  function ElTag({ el, variant, compact }) {
    const app = useApp();
    const e = elOf(el);
    const src = picsOn(app) && ((variant && assetSrc("elements", akey(variant))) || assetSrc("elements", el));
    const name = variant ? e.name + " · " + variant : e.name;
    if (src && compact) return html`<span class="tag rk" title=${name}><${Pic} src=${src} size=${20} class="bd" alt=${name} /></span>`;
    return html`<span class=${cls("tag el", src && "has-pic")} style=${"--el:" + e.color} title=${variant ? name : undefined}>
      ${src && html`<${Pic} src=${src} size=${16} class="bd" />`}${e.name}</span>`;
  }
  /** Rarity as the game's rank badge (the letter when there is no picture). */
  function RankTag({ r, cat = "ranks", text }) {
    const app = useApp();
    const src = picsOn(app) && assetSrc(cat, r);
    return html`<span class=${cls("tag", src && "rk")} title=${r + "-Rank"}>${src ? html`<${Pic} src=${src} size=${18} alt=${r + "-Rank"} />` : text || r}</span>`;
  }
  /** A stat's icon: white artwork follows the text color; attribute damage uses the attribute icon. */
  function StatIcon({ s, size = 16 }) {
    const src = assetSrc("stats", s);
    if (!src) return null;
    return src.includes("elements/") ? html`<${Pic} src=${src} size=${size} class="bd" />` : html`<${Pic} src=${src} size=${size} glyph=${true} />`;
  }
  /** A select with the chosen item's picture beside it. */
  function WithPic({ src, size = 40, children }) {
    return html`<span class="withpic">${src ? html`<${Pic} src=${src} size=${size} />` : ""}${children}</span>`;
  }

  // ---------- Mindscape Cinema art ----------
  // assets.mindscape[key] = { "0": file, "3": file, "6": file }: the art changes at Mindscape 3 and 6.
  // Pyrois has one set per Proxy: { belle: {...}, wise: {...} }.
  const ART_STAGES = [["0", "M0", "Mindscape 0–2"], ["3", "M3", "Mindscape 3–5"], ["6", "M6", "Mindscape 6"]];
  const artStage = (m) => (m >= 6 ? "6" : m >= 3 ? "3" : "0");
  const title1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function mindscapeArt(key, proxy) {
    const all = window.ZZZ_ASSETS && window.ZZZ_ASSETS.mindscape;
    const e = all && all[key];
    if (!e) return null;
    if (e["0"] || e["3"] || e["6"]) return { set: e };
    const variants = Object.keys(e).sort();
    const pick = e[proxy] ? proxy : variants[0];
    return pick ? { set: e[pick], variants, pick } : null;
  }
  /** The agent's Mindscape Cinema art on its background, for the agent's own Mindscape (m). */
  function MindscapeArt({ k, m, name }) {
    const app = useApp();
    const [stage, setStage] = useState(null); // a stage picked to preview, else the agent's own
    useEffect(() => setStage(null), [k, m]);
    const art = picsOn(app) && mindscapeArt(k, app.user.settings.proxy);
    if (!art) return null;
    const own = artStage(m || 0);
    const cur = art.set[stage] ? stage : art.set[own] ? own : "0";
    if (!art.set[cur]) return null;
    const src = /^data:/.test(art.set[cur]) ? art.set[cur] : (window.ZZZ_ASSETS.base || "") + art.set[cur];
    const bg = assetSrc("ui", "mindscapeBg");
    return html`<figure class="msart" style=${bg ? `background-image:url("${bg}")` : ""}>
      <img src=${src} alt=${`${name}, Mindscape Cinema art (M${cur})`} decoding="async" draggable="false"
        onError=${(e) => (e.currentTarget.parentNode.style.display = "none")} />
      <div class="msctl">
        ${art.variants && art.variants.length > 1 ? html`<${Seg} label="Your Proxy" value=${art.pick} onChange=${(v) => app.update((u) => (u.settings.proxy = v))}
          options=${art.variants.map((v) => [v, title1(v), `You play as ${title1(v)}`])} />` : ""}
        <${Seg} label="Mindscape art" value=${cur} onChange=${(v) => setStage(v === own ? null : v)}
          options=${ART_STAGES.filter(([s]) => art.set[s]).map(([s, l, t]) => [s, l, `Art for ${t}${s === own ? " (yours)" : ""}`])} />
      </div>
    </figure>`;
  }

  // ---------- Drive Disc slots ----------
  // The game draws every disc of a set with the set's picture, plus its rarity and slot number.
  // The app keeps one 4-piece and one 2-piece set, shown in slots 1–4 and 5–6.
  const FIXED_MAIN = { 1: "hp", 2: "atk", 3: "def" };
  function DiscSlots({ discs }) {
    const app = useApp();
    const d = discs || {};
    const r = d.rarity || "S";
    const rk = picsOn(app) && assetSrc("ranks", r);
    return html`<div class="dslots" role="list" aria-label="Drive Discs by slot">
      ${[1, 2, 3, 4, 5, 6].map((slot) => {
        const id = slot <= 4 ? d.four : d.two;
        const set = id && ZZZ.D.discById[id];
        const main = FIXED_MAIN[slot] || d["m" + slot];
        return html`<div class="dslot" role="listitem" title=${`Slot ${slot}: ${set ? set.name : "any set"}, ${r}-Rank, main stat ${main ? statLabel(main) : "not set"}`}>
          <span class="dpic">${set && picsOn(app) && assetSrc("discs", id) ? html`<${Pic} cat="discs" k=${id} size=${44} />` : html`<span class="dnone">${set ? set.name.slice(0, 2) : "?"}</span>`}
            ${rk ? html`<img class="drk" src=${rk} alt="" draggable="false" />` : html`<b class="drk">${r}</b>`}<b class="dno">${slot}</b></span>
          <small>${main ? html`<${StatIcon} s=${main} size=${13} />` : ""}${main ? statLabel(main) : "—"}</small>
        </div>`;
      })}
    </div>`;
  }
  function Tier({ t }) {
    const lv = ZZZ.TIER_ORDER[t] || 0;
    return html`<span class=${cls("tier", lv >= 5 && "t5", lv === 4 && "t4")} title="Current meta tier">${t}</span>`;
  }
  function AgentTags({ k }) {
    const a = agentOf(k);
    return html`<span class="row" style="gap:6px">
      <${RankTag} r=${a.rarity} />
      <${ElTag} el=${a.element} variant=${a.elementVariant} />
      <span class="tag"><${Pic} cat="specialties" k=${a.specialty} size=${16} class="bd" />${specName(a.specialty)}</span>
    </span>`;
  }

  // ---------- controls ----------
  function Num({ value, min = 0, max = 99, step = 1, onChange, label, width }) {
    const [txt, setTxt] = useState(String(value));
    useEffect(() => setTxt(String(value)), [value]);
    const commit = (v) => {
      const n = Math.round(Number(v));
      if (Number.isFinite(n)) onChange(U.clamp(n, min, max));
      else setTxt(String(value));
    };
    return html`<span class="num" role="group" aria-label=${label}>
      <button type="button" aria-label=${"Decrease " + (label || "")} disabled=${value <= min} onClick=${() => onChange(U.clamp(value - step, min, max))}>−</button>
      <input type="number" inputmode="numeric" min=${min} max=${max} value=${txt} aria-label=${label}
        style=${width ? `width:${width}px` : ""}
        onInput=${(e) => { setTxt(e.currentTarget.value); const n = Number(e.currentTarget.value); if (e.currentTarget.value !== "" && Number.isFinite(n) && n >= min && n <= max) onChange(Math.round(n)); }}
        onBlur=${(e) => commit(e.currentTarget.value)} />
      <button type="button" aria-label=${"Increase " + (label || "")} disabled=${value >= max} onClick=${() => onChange(U.clamp(value + step, min, max))}>+</button>
    </span>`;
  }

  /** Segmented single choice. options: [[value, label, title?], ...] */
  function Seg({ options, value, onChange, label }) {
    return html`<span class="seg" role="group" aria-label=${label}>
      ${options.map(([v, l, t]) => html`<button type="button" aria-pressed=${String(v === value)} title=${t || ""} onClick=${() => onChange(v)}>${l}</button>`)}
    </span>`;
  }

  function Check({ checked, onChange, children }) {
    return html`<label class="chk"><input type="checkbox" checked=${!!checked} onChange=${(e) => onChange(e.currentTarget.checked)} />${children}</label>`;
  }

  function Bar({ v, ink }) {
    return html`<div class=${cls("bar", ink && "ink")}><i style=${`width:${Math.round(100 * U.clamp(v, 0, 1))}%`}></i></div>`;
  }

  function AgentSelect({ value, onChange, keys, placeholder = "Choose an agent", label }) {
    const D = ZZZ.D;
    const list = (keys || D.agents.map((a) => a.key)).map(agentOf).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    return html`<select value=${value || ""} aria-label=${label || placeholder} onChange=${(e) => onChange(e.currentTarget.value || null)}>
      <option value="">${placeholder}</option>
      ${list.map((a) => html`<option value=${a.key}>${a.name}</option>`)}
    </select>`;
  }

  // ---------- costs ----------
  function CostTable({ cost, compact }) {
    const rows = ZZZ.costs.rows(cost);
    if (!rows.length) return html`<p class="mute">Nothing to spend.</p>`;
    if (compact) {
      const d = rows.find((r) => r.name === "Dennies");
      const rest = rows.filter((r) => r.name !== "Dennies");
      return html`<span class="mute">${d ? html`<${Pic} src=${matSrc("Dennies")} size=${18} class="inl" />` : ""}${d ? fmt(d.count) + " Dennies" : "No Dennies"}${rest.length ? ` · ${rest.length} other item${rest.length > 1 ? "s" : ""}` : ""}</span>`;
    }
    return html`<table class="cost">
      <tbody>${rows.map((r) => html`<tr><td><span class="mat"><${Pic} src=${matPic(r.name)} size=${26} title=${matSrc(r.name) ? undefined : "No picture yet"} /><span>${r.name}${r.note ? html` <small>(${r.note})</small>` : ""}</span></span></td><td class="n">${fmt(r.count)}</td></tr>`)}</tbody>
    </table>`;
  }

  // ---------- teams ----------
  function MemberList({ members, carry, size = 40, owned }) {
    return html`<span class="members">
      ${members.map((k) => {
        const a = agentOf(k);
        const missing = owned && !owned.has(k);
        return html`<span class=${cls("member", k === carry && "carry", missing && "missing")}>
          <${Avatar} k=${k} size=${size} off=${missing} /><span class="nmx">${a ? a.name : k}</span>
        </span>`;
      })}
    </span>`;
  }

  function multLabel(m) { return (m >= 1 ? "+" : "−") + Math.abs(Math.round((m - 1) * 100)) + "%"; }

  /** A team result from ZZZ.team.evaluate(), expandable. */
  function TeamCard({ ev, rank, owned, extra, open: open0, bangboo }) {
    const app = useApp();
    const [open, setOpen] = useState(!!open0);
    const bb = bangboo || (ev.bangboo && ev.bangboo[0]);
    const ownsBangboo = ZZZ.store.ownedBangboo(app.user).length > 0;
    return html`<div class="team">
      <div class="line" role="button" tabindex="0" aria-expanded=${String(open)}
        onClick=${() => setOpen(!open)} onKeyDown=${(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(!open); } }}>
        <span class="rank">${rank != null ? "#" + rank : ""}</span>
        <div>
          <${MemberList} members=${ev.members} carry=${ev.carry} owned=${owned} />
          <div class="mute" style="margin-top:4px">
            ${ev.dtype ? ZZZ.DTYPE_LABEL[ev.dtype] : "No damage dealer"} · team fit ${pct(ev.fit || 0)}
            ${bb ? html` · Bangboo: <${Pic} cat="bangboo" k=${bb.id} size=${20} class="inl" />${bb.name}${ownsBangboo && !bb.owned ? " (not owned)" : ""}` : ""}
            ${ev.warnings.length ? html` · <span class="warn">${ev.warnings.length} warning${ev.warnings.length > 1 ? "s" : ""}</span>` : ""}
          </div>
          ${extra || ""}
        </div>
        <span class="score" title="Team score (100 ≈ a fully built top team)">${Math.round(ev.score)}</span>
      </div>
      ${open && html`<${TeamDetails} ev=${ev} />`}
    </div>`;
  }

  function TeamDetails({ ev }) {
    return html`<div class="explain">
      ${ev.lines.map((l) => html`<div class="l">
        <span>${l.label}${l.detail ? html` <small>— ${l.detail}</small>` : ""}</span>
        <b>${l.kind === "carry" || l.kind === "sec" ? Math.round(l.value) : l.kind === "fit" ? pct(l.mult) : l.mult != null ? multLabel(l.mult) : ""}</b>
      </div>`)}
      ${ev.warnings.map((w) => html`<div class="warn">⚠ ${w}</div>`)}
      ${ev.bangboo && ev.bangboo.length ? html`<div class="bb"><b>Bangboo picks:</b> ${ev.bangboo.slice(0, 3).map((b, i) => html`${i ? ", " : ""}<${Pic} cat="bangboo" k=${b.id} size=${20} class="inl" />${b.name}${b.why ? html` <small>(${b.why}${b.owned ? ", owned" : ""})</small>` : ""}`)}</div>` : ""}
    </div>`;
  }

  // ---------- deferred, cached computations ----------
  const cache = new Map();
  /**
   * Run fn() after the current paint (so a spinner can show) and cache the result by key.
   * Returns { loading, data, error }; data from the previous key is kept while loading.
   */
  function useCompute(key, fn) {
    const [st, setSt] = useState(() => (cache.has(key) ? { loading: false, data: cache.get(key), key } : { loading: true, data: null, key: null }));
    const fnRef = useRef(fn);
    fnRef.current = fn;
    useEffect(() => {
      if (cache.has(key)) { setSt({ loading: false, data: cache.get(key), key }); return; }
      let alive = true;
      setSt((s) => ({ loading: true, data: s.data, key: s.key }));
      const t = setTimeout(() => {
        try {
          const data = fnRef.current();
          cache.set(key, data);
          if (cache.size > 12) cache.delete(cache.keys().next().value);
          if (alive) setSt({ loading: false, data, key });
        } catch (e) {
          console.error(e);
          if (alive) setSt({ loading: false, data: null, error: e, key });
        }
      }, 20);
      return () => { alive = false; clearTimeout(t); };
    }, [key]);
    // `fresh`: the data belongs to the current key (not a previous result shown while loading)
    return Object.assign({}, st, { fresh: st.key === key && !st.loading });
  }

  function Loading({ text }) {
    return html`<p class="mute" role="status"><span class="spin"></span> ${text || "Crunching team combinations…"}</p>`;
  }
  function ErrorNote({ error }) {
    return html`<div class="note" role="alert"><b>Something went wrong.</b> <span class="mute">${String((error && error.message) || error)}</span></div>`;
  }

  /** Copy text to the clipboard, falling back to selecting a textarea. */
  async function copyText(text, ta) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
    if (ta) { ta.focus(); ta.select(); try { return document.execCommand("copy"); } catch (e) { return false; } }
    return false;
  }

  /** The claude.ai artifact runtime (window.claude), or null when the page runs anywhere else. */
  const hasClaude = () => !!(window.claude && typeof window.claude.use === "function");
  let claudeP = null;
  function claudeReady() {
    if (!claudeP) claudeP = new Promise((resolve) => {
      let tries = 0;
      const check = () => {
        if (hasClaude()) resolve(window.claude);
        else if (++tries > 20) resolve(null);
        else setTimeout(check, 250);
      };
      check();
    });
    return claudeP;
  }

  /** Platform features of a claude.ai artifact, resolved in the background (null elsewhere). */
  const platform = { inArtifact: hasClaude(), downloads: null, downloadsReady: null };
  platform.downloadsReady = claudeReady().then((c) => {
    if (!c) return null;
    platform.inArtifact = true;
    return Promise.resolve(c.use("downloads")).then((d) => (platform.downloads = d || null), () => null);
  });

  /**
   * Offer a text file: the artifact's downloads capability, else a normal browser download.
   * Returns "saved", "declined", "busy" (a save prompt is already open) or "failed".
   */
  async function saveFile(filename, text) {
    let d = platform.downloads;
    if (!d && platform.inArtifact) d = await Promise.race([platform.downloadsReady, new Promise((r) => setTimeout(() => r(null), 3000))]);
    if (d) {
      try { await d.save({ filename, data: text }); return "saved"; }
      catch (e) { const c = e && e.code; return c === "declined" ? "declined" : c === "rate_limited" ? "busy" : "failed"; }
    }
    if (platform.inArtifact) return "failed"; // the artifact frame ignores ordinary downloads
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return "saved";
    } catch (e) { return "failed"; }
  }

  Object.assign(ZUI, { akey, assetSrc, matSrc, matPic, picsOn, Pic,
    platform, claudeReady, saveFile,
    AppCtx, useApp, fmt, pct, signed, elOf, specName, agentOf, statLabel, cls, avatarSrc, initials,
    Avatar, ElTag, RankTag, StatIcon, WithPic, MindscapeArt, DiscSlots, Tier, AgentTags, Num, Seg, Check, Bar, AgentSelect, CostTable, MemberList, TeamCard, TeamDetails,
    useCompute, Loading, ErrorNote, copyText, multLabel,
  });
})();
