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

  /** Sync with the viewer's private claude.ai store when available (artifact only). */
  function useCloudSync(user, replaceUser) {
    const [cloud, setCloud] = useState({ state: "off" });
    const ref = useRef(null);
    const ready = useRef(false);
    const lastSig = useRef(null);
    const writing = useRef(false);
    const dirty = useRef(false);
    const userRef = useRef(user);
    userRef.current = user;

    const push = useCallback(async () => {
      if (!ref.current || !ready.current) return;
      if (writing.current) { dirty.current = true; return; }
      const u = userRef.current;
      const s = sig(u);
      if (s === lastSig.current) return;
      writing.current = true;
      setCloud({ state: "saving" });
      try {
        await ref.current.set({ v: 1, savedAt: new Date().toISOString(), user: JSON.parse(JSON.stringify(u)) });
        lastSig.current = s;
        setCloud({ state: "saved" });
      } catch (e) {
        setCloud({ state: "error", code: (e && e.code) || "unavailable" });
      } finally {
        writing.current = false;
        if (dirty.current) { dirty.current = false; setTimeout(push, 300); }
      }
    }, []);

    useEffect(() => {
      let alive = true, unsub = null, timer = null;
      (async () => {
        const c = window.claude;
        if (!c || typeof c.use !== "function") return;
        let db, usr, id;
        try { [db, usr] = await Promise.all([c.use("db"), c.use("user")]); } catch (e) { return; }
        if (!alive || !db || !usr) return;
        try { id = await usr.id(); } catch (e) { id = null; }
        if (!alive || !id) return;
        ref.current = db.doc("data/users/" + id + "/roster");
        setCloud({ state: "loading" });
        timer = setTimeout(() => setCloud((s) => (s.state === "loading" ? { state: "slow" } : s)), 10000);
        unsub = ref.current.onSnapshot((snap) => {
          if (snap.metadata.hasPendingWrites) return;
          if (snap.metadata.fromCache && !snap.exists) return; // can't tell yet
          const body = snap.exists ? snap.data() : null;
          const first = !ready.current;
          if (!snap.metadata.fromCache) { clearTimeout(timer); ready.current = true; }
          if (body && body.user) {
            const remote = ZZZ.store.migrate(body.user);
            const s = sig(remote);
            if (s !== lastSig.current && s !== sig(userRef.current)) {
              lastSig.current = s;
              replaceUser(remote, true);
            } else lastSig.current = s;
            setCloud({ state: "saved" });
          } else if (ready.current) {
            setCloud({ state: "saved" });
            // nothing stored yet: upload what this browser already has (never blank starter data)
            if (first && ZZZ.store.owned(userRef.current).length) push();
          }
        }, (err) => { clearTimeout(timer); setCloud({ state: "error", code: err && err.code }); });
      })();
      return () => { alive = false; clearTimeout(timer); unsub && unsub(); };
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

    useEffect(() => {
      const on = () => { const t = hashTab(); if (t) { setTab(t); setEditing(null); window.scrollTo(0, 0); } };
      window.addEventListener("hashchange", on);
      return () => window.removeEventListener("hashchange", on);
    }, []);

    const app = { user, ver, update, replaceUser, toast, saveOk, cloud, openAgent: setEditing, tab };
    const owned = ZZZ.store.owned(user).length;
    const Tab = { roster: ZUI.RosterTab, gear: ZUI.GearTab, teams: ZUI.TeamsTab, challenges: ZUI.ChallengesTab, invest: ZUI.InvestTab, pulls: ZUI.PullsTab, data: ZUI.DataTab }[tab];

    return html`<${ZUI.AppCtx.Provider} value=${app}>
      <header class="top">
        <div class="brand">
          <h1>ZZZ <b>Team</b> Optimizer</h1>
          <span class="meta">Patch ${G.meta.gameVersion} data · ${owned} of ${ZZZ.D.agents.length} agents owned</span>
          <${SaveBadge} local=${saveOk} cloud=${cloud} />
          <span style="margin-left:auto"><claude-share></claude-share></span>
        </div>
        <nav class="tabs" aria-label="Sections">
          ${TABS.map(([k, l]) => html`<a href=${"#" + k} aria-current=${tab === k ? "page" : undefined}
            onClick=${(e) => { if (tab === k) { e.preventDefault(); setEditing(null); } }}>${l}</a>`)}
        </nav>
      </header>
      <main>
        <${Boundary} key=${tab}><${Tab} /></${Boundary}>
      </main>
      ${editing && html`<${Boundary} key=${editing}><${ZUI.AgentEditor} k=${editing} onClose=${() => setEditing(null)} /></${Boundary}>`}
      ${toastMsg && html`<div class="toast" role="status">${toastMsg}</div>`}
    </${ZUI.AppCtx.Provider}>`;
  }

  function boot() {
    const root = document.getElementById("app");
    if (!G || !M || !window.ZZZ || !window.htmPreact) {
      root.textContent = "Couldn't load the app files. Open index.html from the project folder (all files together).";
      return;
    }
    const user = ZZZ.store.load();
    ZZZ.init(G, M, user);
    dataKey = JSON.stringify([user.customAgents, user.metaOverrides]);
    render(html`<${App} initial=${user} />`, root);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
