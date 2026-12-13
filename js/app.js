/*
 * App shell: state, saving, routing (#roster, #teams, ...), theme and layout.
 * Saving: always to this browser (localStorage, when allowed). When the page runs as a
 * claude.ai artifact, it also syncs to the viewer's private store there.
 */
(function () {
  "use strict";
  const { html, render, useState, useEffect, useCallback, useRef, useErrorBoundary } = htmPreact;
  const ZUI = window.ZUI;
  const G = window.ZZZ_GAME, M = window.ZZZ_META;

  const TABS = [["roster", "Roster"], ["gear", "Gear"], ["teams", "Teams"], ["challenges", "Challenges"], ["invest", "Invest"], ["pulls", "Pulls"], ["data", "Data"]];
  const hashTab = () => { const h = (location.hash || "").replace(/^#/, ""); return TABS.some(([k]) => k === h) ? h : null; };
  const hostTheme = document.documentElement.getAttribute("data-theme");
  let dataKey = null;
  const sig = (u) => JSON.stringify(Object.assign({}, u, { updated: null }));

  function trySave(u) {
    try { return ZZZ.store.save(u); } catch (e) { return false; }
  }

  /*
   * Sync with the viewer's private claude.ai store when available (artifact only).
   * The store holds one document, data/users/<id>/roster = { v, savedAt, user }.
   * This browser also remembers a hash of the last state it knew to be in sync, so on load:
   *  - store empty: upload what this browser has (never blank starter data);
   *  - only this browser changed since the last sync: upload it;
   *  - otherwise (store changed, or no local record): the stored copy wins.
   */
  const SYNC_KEY = "zzz-optimizer:synced";
  function hash(str) { // cyrb53
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  const syncMark = {
    get() { try { return localStorage.getItem(SYNC_KEY); } catch (e) { return null; } },
    set(s) { try { localStorage.setItem(SYNC_KEY, hash(s)); } catch (e) { /* no local storage */ } },
  };

  function useCloudSync(user, replaceUser) {
    const [cloud, setCloud] = useState({ state: "off" });
    const ref = useRef(null);
    const ready = useRef(false);      // a definitive read has answered
    const lastSig = useRef(null);     // what the store holds, as far as we know
    const pendingSig = useRef(null);  // what is being written right now
    const writing = useRef(false);
    const dirty = useRef(false);
    const userRef = useRef(user);
    userRef.current = user;

    const push = useCallback(async (retried) => {
      if (!ref.current || !ready.current) return;
      if (writing.current) { dirty.current = true; return; }
      const u = userRef.current;
      const s = sig(u);
      if (s === lastSig.current) return;
      writing.current = true;
      pendingSig.current = s;
      setCloud({ state: "saving" });
      let retry = false;
      try {
        await ref.current.set({ v: 1, savedAt: new Date().toISOString(), user: ZZZ.util.clone(u) });
        lastSig.current = s;
        syncMark.set(s);
        setCloud({ state: "saved" });
      } catch (e) {
        const code = (e && e.code) || "unavailable";
        retry = code === "unavailable" && retried !== true;
        setCloud({ state: "error", code });
      } finally {
        writing.current = false;
        pendingSig.current = null;
        if (retry || dirty.current) {
          dirty.current = false;
          setTimeout(() => push(retry), retry ? 1500 + Math.random() * 1500 : 300);
        }
      }
    }, []);

    useEffect(() => {
      let alive = true, unsub = null, timer = null;
      const onSnap = (snap) => {
        if (snap.metadata.hasPendingWrites) return; // our own write, not confirmed yet
        const definitive = !snap.metadata.fromCache;
        const body = snap.exists ? snap.data() : null;
        const remote = body && body.user ? ZZZ.store.migrate(ZZZ.util.clone(body.user)) : null;
        const rs = remote && sig(remote);
        const local = userRef.current, ls = sig(local);
        if (!ready.current) {
          if (!definitive) {
            // A copy kept from an earlier visit: show it only if this browser has nothing of its own.
            if (remote && rs !== ls && !ZZZ.store.owned(local).length) replaceUser(remote, true);
            return;
          }
          clearTimeout(timer);
          ready.current = true;
          setCloud({ state: "saved" });
          if (!remote) { if (ZZZ.store.owned(local).length) setTimeout(push, 0); return; }
          lastSig.current = rs;
          if (rs === ls) { syncMark.set(rs); return; }
          const mark = syncMark.get();
          if (mark && mark === hash(rs) && mark !== hash(ls)) { setTimeout(push, 0); return; }
          syncMark.set(rs);
          replaceUser(remote, true);
          return;
        }
        // Live: another device (or tab) saved. Ignore echoes of our own writes.
        if (!remote || rs === lastSig.current || rs === pendingSig.current) return;
        lastSig.current = rs;
        syncMark.set(rs);
        if (rs !== ls) replaceUser(remote, true);
        setCloud({ state: "saved" });
      };
      (async () => {
        const c = await ZUI.claudeReady();
        if (!alive || !c) return;
        let db = null, usr = null, id = null;
        try { [db, usr] = await Promise.all([c.use("db"), c.use("user")]); } catch (e) { return; }
        if (!alive || !db || !usr) return;
        try { id = await usr.id(); } catch (e) { id = null; }
        if (!alive || !id) return;
        try { ref.current = db.doc("data/users/" + id + "/roster"); } catch (e) { return; }
        setCloud({ state: "loading" });
        timer = setTimeout(() => setCloud((s) => (s.state === "loading" ? { state: "slow" } : s)), 10000);
        unsub = ref.current.onSnapshot((snap) => {
          try { onSnap(snap); }
          catch (e) { console.error(e); clearTimeout(timer); setCloud({ state: "error", code: "bad_data" }); }
        }, (err) => { clearTimeout(timer); setCloud({ state: "error", code: (err && err.code) || "unavailable" }); });
      })();
      return () => { alive = false; clearTimeout(timer); if (unsub) unsub(); };
    }, []);

    useEffect(() => {
      if (!ready.current) return;
      const t = setTimeout(push, 1200);
      return () => clearTimeout(t);
    }, [user]);

    return cloud;
  }

  /** Keeps one broken view from blanking the whole app. Remounted (and so reset) per tab. */
  function Boundary({ children }) {
    const [err, reset] = useErrorBoundary((e) => console.error(e));
    if (err) return html`<div class="note" role="alert"><b>Something went wrong in this view.</b>
      <span class="mute"> ${String((err && err.message) || err)}</span>
      <button type="button" class="btn sm" style="margin-left:8px" onClick=${reset}>Try again</button></div>`;
    return children;
  }

  function SaveBadge({ local, cloud }) {
    let text, warn = false;
    if (cloud.state === "saving") text = "Saving…";
    else if (cloud.state === "saved") text = "Saved to your Claude account";
    else if (cloud.state === "loading") text = "Loading your saved roster…";
    else if (cloud.state === "slow") { text = "Can't reach your saved roster yet"; warn = true; }
    else if (cloud.state === "error") { text = local ? "Saved in this browser only" : "Not saved: copy a backup (Data)"; warn = !local; }
    else if (local) text = "Saved in this browser";
    else { text = "Not saved: copy a backup (Data)"; warn = true; }
    return html`<span class="meta" style=${warn ? "color:#f0a542" : ""} role="status">${text}</span>`;
  }

  function App({ initial }) {
    const [user, setUser] = useState(initial);
    const [ver, setVer] = useState(0);
    const [, setPics] = useState(0); // a picture pack arrived (claude.ai copy): draw again
    useEffect(() => {
      const on = () => setPics((n) => n + 1);
      window.addEventListener("zzz-pictures", on);
      return () => window.removeEventListener("zzz-pictures", on);
    }, []);
    const [tab, setTab] = useState(() => hashTab() || (ZZZ.store.owned(initial).length ? "teams" : "roster"));
    const [editing, setEditing] = useState(null);
    const [toastMsg, setToastMsg] = useState(null);
    const [saveOk, setSaveOk] = useState(true);
    const toastTimer = useRef(null);

    // Re-index the engine when custom agents or rating overrides change (before children render).
    const dk = JSON.stringify([user.customAgents, user.metaOverrides]);
    if (dk !== dataKey) { ZZZ.init(G, M, user); dataKey = dk; }

    const update = useCallback((mut) => {
      setUser((prev) => { const u = ZZZ.util.clone(prev); mut(u); return u; });
      setVer((v) => v + 1);
    }, []);
    const replaceUser = useCallback((u, quiet) => {
      setUser(ZZZ.store.migrate(u));
      setVer((v) => v + 1);
      if (!quiet) setEditing(null);
    }, []);
    const toast = useCallback((msg) => {
      setToastMsg(msg);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToastMsg(null), 2400);
    }, []);

    const cloud = useCloudSync(user, replaceUser);

    useEffect(() => {
      const t = setTimeout(() => setSaveOk(trySave(user)), 300);
      return () => clearTimeout(t);
    }, [user]);

    useEffect(() => {
      const t = user.settings.theme;
      const el = document.documentElement;
      if (t === "light" || t === "dark") el.setAttribute("data-theme", t);
      else if (hostTheme) el.setAttribute("data-theme", hostTheme);
      else el.removeAttribute("data-theme");
    }, [user.settings.theme]);

    // The site background from the pictures folder: behind the header, and the page in dark mode (CSS).
    const siteBg = user.settings.imageMode !== "off" && ZUI.assetSrc("ui", "siteBg");
    useEffect(() => {
      const st = document.documentElement.style;
      // absolute: a relative url() in a CSS variable resolves against the stylesheet's folder (css/)
      if (siteBg) st.setProperty("--site-bg", `url("${new URL(siteBg, document.baseURI).href}")`); else st.removeProperty("--site-bg");
    }, [siteBg]);

    useEffect(() => {
      const on = () => { const t = hashTab(); if (t) { setTab(t); setEditing(null); window.scrollTo(0, 0); } };
      window.addEventListener("hashchange", on);
      return () => window.removeEventListener("hashchange", on);
    }, []);

    const app = { user, ver, update, replaceUser, toast, saveOk, cloud, openAgent: setEditing, tab };
    const lastPatch = (G.patches || []).slice(-1)[0];
    const stale = lastPatch && lastPatch.end < ZZZ.pulls.todayStr() ? lastPatch : null;
    const owned = ZZZ.store.owned(user).length;
    const Tab = { roster: ZUI.RosterTab, gear: ZUI.GearTab, teams: ZUI.TeamsTab, challenges: ZUI.ChallengesTab, invest: ZUI.InvestTab, pulls: ZUI.PullsTab, data: ZUI.DataTab }[tab];

    return html`<${ZUI.AppCtx.Provider} value=${app}>
      <header class="top">
        <div class="brand">
          <h1><${ZUI.Pic} cat="ui" k="favicon" size=${34} class="logo" />ZZZ <b>Team</b> Optimizer</h1>
          <span class="meta">Unofficial fan tool · Patch ${G.meta.gameVersion} data${stale ? html` <b class="stale" title=${`The data covers patches up to ${stale.version}, which ended on ${stale.end}. Run tools/update-data.sh (see the README), or ask Claude to update the app.`}>(probably outdated)</b>` : ""} · ${owned} of ${ZZZ.D.agents.length} agents owned</span>
          <${SaveBadge} local=${saveOk} cloud=${cloud} />
          <span style="margin-left:auto"><claude-share></claude-share></span>
        </div>
        <nav class="tabs" aria-label="Sections">
          ${TABS.map(([k, l]) => html`<a href=${"#" + k} aria-current=${tab === k ? "page" : undefined}
            onClick=${(e) => { if (tab === k) { e.preventDefault(); setEditing(null); } }}><${ZUI.Pic} cat="menu" k=${k} size=${18} glyph=${true} />${l}</a>`)}
        </nav>
      </header>
      <main>
        <${Boundary} key=${tab}><${Tab} /></${Boundary}>
      </main>
      ${editing && html`<${Boundary} key=${editing}><${ZUI.AgentEditor} k=${editing} onClose=${() => setEditing(null)} /></${Boundary}>`}
      ${toastMsg && html`<div class="toast" role="status">${toastMsg}</div>`}
    </${ZUI.AppCtx.Provider}>`;
  }

  /** The game's web font from the pictures folder, for headings and numbers (the CSS falls back to Archivo). */
  function loadFont() {
    const src = ZUI.assetSrc("ui", "font");
    if (!src || typeof FontFace === "undefined" || !document.fonts) return;
    try {
      const url = /^data:/.test(src) ? src : new URL(src, document.baseURI).href;
      const face = new FontFace("ZZZ", `url("${url}")`, { weight: "100 900", display: "swap" });
      document.fonts.add(face);
      face.load().catch(() => {}); // a missing file just keeps the fallback font
    } catch (e) { /* old browser */ }
  }

  function boot() {
    const root = document.getElementById("app");
    if (!G || !M || !window.ZZZ || !window.htmPreact) {
      root.textContent = "Couldn't load the app files. Open index.html from the project folder (all files together).";
      return;
    }
    loadFont();
    const user = ZZZ.store.load();
    ZZZ.init(G, M, user);
    dataKey = JSON.stringify([user.customAgents, user.metaOverrides]);
    root.textContent = ""; // the "Loading…" placeholder (Preact would keep it beside the app)
    render(html`<${App} initial=${user} />`, root);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
