/*
 * Teams: your best non-overlapping line-up, the top teams overall (optionally containing a
 * given agent), the best team for each agent, curated meta teams vs. your roster, and a
 * free-form team checker.
 */
(function () {
  "use strict";
  const { html, useState, useMemo } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, useCompute, Loading, ErrorNote, TeamCard, MemberList, Avatar, AgentSelect, Num, Seg, Tier, cls } = ZUI;

  const MODE_OPTS = [["general", "General"], ["deadly", "Deadly Assault"], ["shiyu", "Shiyu Defense"]];

  /** States for every agent; unowned agents get the "assumed build" (for meta teams / builder). */
  function statesWithAssumed(user, keys) {
    const states = ZZZ.build.states(user);
    for (const k of keys) if (!states[k] || !states[k].owned) states[k] = ZZZ.build.state(k, ZZZ.pulls.assumedBuild(user, k));
    return states;
  }

  function evalCtx(user, mode, extra) {
    return Object.assign({ states: ZZZ.build.states(user), mode, bangbooOwned: ZZZ.store.ownedBangboo(user), bangbooRanks: user.bangboo }, extra || {});
  }

  function TeamsTab() {
    const app = useApp();
    const { user, update } = app;
    const [mode, setMode] = useState("general");
    const [must, setMust] = useState(null);
    const [shown, setShown] = useState(8);
    const owned = ZZZ.store.owned(user);
    const ownedSet = new Set(owned);
    const lineup = user.settings.lineup || 3;

    const res = useCompute(`teams|${app.ver}|${mode}|${lineup}`, () => {
      if (owned.length < 3) return null;
      const states = ZZZ.build.states(user);
      const I = ZZZ.opt.buildIndex(owned, { states, mode });
      const m = ZZZ.opt.mask(I, () => true);
      const cands = ZZZ.opt.top(I, m, 300);
      const n = Math.max(1, Math.min(lineup, Math.floor(owned.length / 3)));
      const set = ZZZ.opt.bestSet(Array.from({ length: n }, () => ({ cands })), { unique: true });
      const perAgent = owned.map((k) => {
        const x = I.pos[k];
        let bt = -1, bp = -1;
        for (const t of I.byAgent[x]) if (I.pw[t] > bp) { bp = I.pw[t]; bt = t; }
        return { key: k, team: bt >= 0 ? ZZZ.opt.team(I, bt) : null };
      }).filter((r) => r.team).sort((a, b) => b.team.power - a.team.power);
      return { I, m, set, perAgent, n };
    });

    const ctx = evalCtx(user, mode);
    const data = res.data;

    return html`<section>
      <div class="head">
        <div>
          <h2>Best teams with your agents</h2>
          <p class="mute">Scores: 100 ≈ a fully built top-meta team. Tap a team for the breakdown.</p>
        </div>
        <div class="row">
          <${Seg} label="Content" value=${mode} onChange=${setMode} options=${MODE_OPTS} />
        </div>
      </div>

      ${owned.length < 3 ? html`<div class="empty"><h3>Add at least 3 agents first</h3><p class="mute">Mark the agents you own in the <a href="#roster">Roster</a>.</p></div>`
      : res.error ? html`<${ErrorNote} error=${res.error} />`
      : !data ? html`<${Loading} />`
      : html`
        <section>
          <div class="head">
            <h3>Your best line-up: ${data.n} team${data.n > 1 ? "s" : ""} without overlap ${res.loading ? html`<span class="spin"></span>` : ""}</h3>
            <label class="row mute">Teams <${Num} label="Number of teams in the line-up" value=${lineup} min=${1} max=${5} onChange=${(v) => update((u) => (u.settings.lineup = v))} /></label>
          </div>
          ${data.n < lineup && html`<p class="warn">You own ${owned.length} agents: enough for ${data.n} full team${data.n > 1 ? "s" : ""}.</p>`}
          <div class="teams">
            ${data.set.teams.filter(Boolean).map((t, i) => html`<${TeamCard} key=${t.members.join()} rank=${i + 1} ev=${ZZZ.team.evaluate(t.members, ctx)} open=${i === 0} />`)}
          </div>
        </section>

        <section>
          <div class="head">
            <h3>Top teams${must ? " with " + ZZZ.agentName(must) : ""}</h3>
            <div class="row">
              <${AgentSelect} value=${must} keys=${owned} onChange=${(v) => { setMust(v); setShown(8); }} placeholder="Any agent" label="Only teams with this agent" />
            </div>
          </div>
          <div class="teams">
            ${ZZZ.opt.top(data.I, data.m, shown, must ? [must] : null).map((t, i) => html`<${TeamCard} key=${t.members.join()} rank=${i + 1} ev=${ZZZ.team.evaluate(t.members, ctx)} />`)}
          </div>
          <div class="row" style="margin-top:8px">
            <button type="button" class="btn" onClick=${() => setShown(shown + 10)}>Show more</button>
          </div>
        </section>

        <details>
          <summary>Best team for each of your agents</summary>
          <div class="scroll"><table class="stack">
            <thead><tr><th>Agent</th><th>Best team</th><th class="n">Score</th></tr></thead>
            <tbody>${data.perAgent.map((r) => html`<tr key=${r.key}>
              <td data-l="Agent"><span class="row" style="gap:8px"><${Avatar} k=${r.key} size=${32} /><b>${ZZZ.agentName(r.key)}</b></span></td>
              <td data-l="Best team">${r.team.members.filter((k) => k !== r.key).map((k) => ZZZ.agentName(k)).join(" + ")}${r.team.carry && r.team.carry !== r.key ? html` <small>(carry: ${ZZZ.agentName(r.team.carry)})</small>` : ""}</td>
              <td data-l="Score" class="n"><b>${Math.round(r.team.score)}</b></td>
            </tr>`)}</tbody>
          </table></div>
        </details>
      `}

      <${MetaTeams} mode=${mode} ownedSet=${ownedSet} />
      <${TeamBuilder} mode=${mode} ownedSet=${ownedSet} />
    </section>`;
  }

  function MetaTeams({ mode, ownedSet }) {
    const app = useApp();
    const { user } = app;
    const [filter, setFilter] = useState("near");
    const [tag, setTag] = useState("");
    const rows = useMemo(() => {
      const D = ZZZ.D;
      const teams = (D.meta.teams || []).filter((t) => t.members.every((k) => D.agentByKey[k]));
      const all = new Set(teams.flatMap((t) => t.members));
      const states = statesWithAssumed(user, [...all]);
      const ctx = { states, mode, bangbooOwned: ZZZ.store.ownedBangboo(user), bangbooRanks: user.bangboo };
      return teams.map((t) => {
        const missing = t.members.filter((k) => !ownedSet.has(k));
        const ev = ZZZ.team.evaluate(t.members, Object.assign({}, ctx));
        ev.warnings = ev.warnings.filter((w) => !/isn't owned/.test(w));
        return { t, missing, ev };
      }).sort((a, b) => a.missing.length - b.missing.length || b.ev.score - a.ev.score);
    }, [app.ver, mode]);
    const list = rows.filter((r) => (filter === "ready" ? r.missing.length === 0 : filter === "near" ? r.missing.length <= 1 : true) && (!tag || (r.t.tags || []).includes(tag)));
    return html`<section style="margin-top:28px">
      <div class="head">
        <div>
          <h3>Meta teams vs. your roster</h3>
          <p class="mute">Curated teams from current guides. Agents you don't own are scored as "${(ZZZ.store.PRESETS[user.settings.assumeBuild] || {}).label || "Built"}" (change in Data → Settings).</p>
        </div>
        <div class="row">
          <${Seg} label="Show" value=${filter} onChange=${setFilter} options=${[["ready", "Ready"], ["near", "≤ 1 missing"], ["all", "All"]]} />
          <select value=${tag} onChange=${(e) => setTag(e.currentTarget.value)} aria-label="Filter by content">
            <option value="">Any content</option><option value="deadly">Deadly Assault</option><option value="shiyu">Shiyu Defense</option><option value="budget">Budget</option>
          </select>
        </div>
      </div>
      <div class="teams">
        ${list.map((r) => html`<${TeamCard} key=${r.t.name + r.t.members.join()} ev=${r.ev} owned=${ownedSet}
          extra=${html`<div class="row" style="gap:6px;margin-top:4px">
            <${Tier} t=${r.t.tier} /><b>${r.t.name}</b>
            ${r.missing.length ? html`<span class="warn">Missing: ${r.missing.map((k) => ZZZ.agentName(k)).join(", ")}</span>` : html`<span class="ok">Ready</span>`}
            ${r.t.bangboo ? html`<small>Bangboo: ${r.t.bangboo}</small>` : ""}
            ${r.t.note ? html`<small>${r.t.note}</small>` : ""}
          </div>`} />`)}
      </div>
      ${list.length === 0 && html`<div class="empty"><h3>No meta teams here yet</h3><p class="mute">Try "≤ 1 missing" or "All".</p></div>`}
    </section>`;
  }

  function TeamBuilder({ mode, ownedSet }) {
    const app = useApp();
    const { user } = app;
    const [pick, setPick] = useState([null, null, null]);
    const chosen = pick.filter(Boolean);
    const ready = chosen.length === 3 && new Set(chosen).size === 3;
    const ev = useMemo(() => {
      if (!ready) return null;
      const ctx = { states: statesWithAssumed(user, chosen), mode, bangbooOwned: ZZZ.store.ownedBangboo(user), bangbooRanks: user.bangboo };
      const e = ZZZ.team.evaluate(chosen, ctx);
      e.warnings = e.warnings.filter((w) => !/isn't owned/.test(w));
      return e;
    }, [app.ver, mode, pick.join()]);
    return html`<section style="margin-top:28px">
      <h3>Check any team</h3>
      <p class="mute">Pick three agents (owned or not) to see how they'd score together.</p>
      <div class="row" style="margin:10px 0">
        ${[0, 1, 2].map((i) => html`<${AgentSelect} value=${pick[i]} label=${"Team member " + (i + 1)} placeholder=${"Member " + (i + 1)}
          onChange=${(v) => setPick(pick.map((x, j) => (j === i ? v : x)))} />`)}
      </div>
      ${chosen.length === 3 && !ready && html`<p class="warn">Pick three different agents.</p>`}
      ${ev && html`<${TeamCard} key=${chosen.join()} ev=${ev} owned=${ownedSet} open=${true} />`}
    </section>`;
  }

  Object.assign(ZUI, { TeamsTab, statesWithAssumed, evalCtx, MODE_OPTS });
})();
