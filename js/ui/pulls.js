/*
 * Pulls: which agents you don't own would add the most, current/upcoming banners, signature
 * W-Engines (low priority by default) and dupes you might get anyway. Personal rules from
 * Settings are applied: no limited S-Rank dupes, signature W-Engines never/low/normal.
 */
(function () {
  "use strict";
  const { html, useState } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, useCompute, Loading, ErrorNote, Avatar, ElTag, Tier, Seg, Pic, signed, specName, matSrc } = ZUI;

  const STATUS_LABEL = { free: "Free", now: "On banner now", soon: "Banner soon", standard: "Standard pool", "owned-free": "Free", wait: "Wait for rerun" };

  function GainCell({ v }) {
    return html`<b class=${v >= 5 ? "ok" : ""}>${signed(v)}</b>`;
  }

  function PullsTab() {
    const app = useApp();
    const { user } = app;
    const s = user.settings;
    const owned = ZZZ.store.owned(user);
    const lineup = user.settings.lineup || 3;
    const [mode, setMode] = useState("general");
    const [shown, setShown] = useState(12);
    const res = useCompute(`pulls|${app.ver}|${mode}|${lineup}`, () =>
      ZZZ.pulls.advise(user, { teams: Math.max(1, Math.min(lineup, Math.floor((owned.length + 3) / 3))), mode }));
    const bn = ZZZ.pulls.banners();
    const data = res.data;
    const byKey = {};
    if (data) for (const r of data.agents) byKey[r.key] = r;
    const dupeByKey = {};
    if (data) for (const r of data.dupes) dupeByKey[r.key] = r;
    const ownedSet = new Set(owned);
    const free = data ? data.agents.filter((r) => r.availability.status === "free") : [];

    const bannerAgent = (k, isS) => {
      const a = ZZZ.D.agentByKey[k];
      const r = byKey[k], d = dupeByKey[k];
      let txt;
      if (!ownedSet.has(k)) txt = r ? html`adds <${GainCell} v=${r.gain} />` : "";
      else if (ZZZ.isLimitedS(a) && s.noLimitedDupes) txt = html`<span class="mute">owned · dupes skipped (your rule)</span>`;
      else if (d) txt = html`<span class="mute">owned · M${d.nextM} adds</span> <${GainCell} v=${d.gain} />`;
      else txt = html`<span class="mute">owned</span>`;
      return html`<div class="row" style="gap:8px;margin:4px 0"><${Avatar} k=${k} size=${isS ? 40 : 32} off=${!ownedSet.has(k)} /><b>${a.name}</b> ${txt}</div>`;
    };

    return html`<section>
      <div class="head">
        <div>
          <h2>Who to pull for</h2>
          <p class="mute">"Adds" = points your best ${lineup}-team line-up would gain if you got that agent and built them (score scale: 100 ≈ a top team).</p>
        </div>
        <${Seg} label="Content" value=${mode} onChange=${setMode} options=${ZUI.MODE_OPTS} />
      </div>

      <div class="note" style="margin-bottom:18px">
        <b>Your rules: </b>${(s.noLimitedDupes ? "no limited S-Rank dupes (only new characters, A-Rank and Standard dupes count)" : "limited S-Rank dupes allowed")
          + " · signature W-Engines: " + (s.sigEngines === "never" ? "never" : s.sigEngines === "low" ? "low priority, only with spare Master Tapes" : "normal priority") + ". "}
        <a href="#data">Change</a>
      </div>

      ${res.error ? html`<${ErrorNote} error=${res.error} />` : !data ? html`<${Loading} text="Trying every agent in your line-up…" />` : html`
        ${free.length ? html`<div class="card" style="margin-bottom:18px">
          <h3>Free right now</h3>
          ${free.map((r) => html`<div class="row" style="gap:10px;margin-top:8px"><${Avatar} k=${r.key} size=${44} /><div><b>${ZZZ.agentName(r.key)}</b> — ${r.availability.label}<br /><span class="mute">Adds</span> <${GainCell} v=${r.gain} /></div></div>`)}
        </div>` : ""}

        <div class="grid2" style="margin-bottom:22px">
          ${[["Banners now", bn.now], ["Coming up", bn.soon]].map(([title, list]) => html`<div class="card">
            <h3 class="sk"><${Pic} src=${matSrc("Encrypted Master Tape")} size=${26} />${title}</h3>
            ${!list.length ? html`<p class="mute">No banner data. Update the data file to see new banners.</p>` : list.map((b) => html`<div style="margin-top:10px">
              <div class="mute">${b.version}${b.phase ? " phase " + b.phase : ""}${b.type === "COLLAB" ? " · collab" : ""} · ${b.start} → ${b.end}</div>
              ${b.sKeys.map((k) => bannerAgent(k, true))}
              ${b.aKeys.length ? html`<div class="mute" style="margin-top:4px">A-Rank: ${b.aKeys.map((k) => ZZZ.agentName(k)).join(", ")}</div>` : ""}
            </div>`)}
          </div>`)}
        </div>

        <h3>Agents you don't own, by value to you</h3>
        <div class="scroll"><table class="stack" style="margin-top:8px">
          <thead><tr><th>Agent</th><th>Availability</th><th class="n">Adds</th><th>Would join</th></tr></thead>
          <tbody>${data.agents.slice(0, shown).map((r) => {
            const a = ZZZ.D.agentByKey[r.key];
            return html`<tr key=${r.key}>
              <td data-l="Agent"><span class="row" style="gap:8px"><${Avatar} k=${r.key} size=${36} off=${true} /><span><b>${a.name}</b><br /><span class="row" style="gap:4px"><${Tier} t=${ZZZ.D.agentMeta[r.key].t} /><${ZUI.AgentTags} k=${r.key} /></span></span></span></td>
              <td data-l="Availability"><b>${STATUS_LABEL[r.availability.status] || ""}</b><br /><small>${r.availability.label}</small></td>
              <td data-l="Adds" class="n"><${GainCell} v=${r.gain} /></td>
              <td data-l="Would join">${r.newTeam ? r.newTeam.members.filter((k) => k !== r.key).map((k) => ZZZ.agentName(k)).join(" + ") + ` (${Math.round(r.newTeam.score)})` : html`<small>Best team ${Math.round(r.bestAfter)}</small>`}</td>
            </tr>`;
          })}</tbody>
        </table></div>
        ${data.agents.length > shown && html`<button type="button" class="btn" style="margin-top:8px" onClick=${() => setShown(shown + 20)}>Show more (${data.agents.length - shown} left)</button>`}

        ${s.sigEngines !== "never" && html`<section style="margin-top:26px">
          <h3 class="sk"><${Pic} src=${matSrc("Encrypted Master Tape")} size=${26} />Signature W-Engines${s.sigEngines === "low" ? " — low priority" : ""}</h3>
          <p class="mute">${s.sigEngines === "low" ? "Only worth Encrypted Master Tapes you don't need for new agents. Listed for when you have spare ones." : "Signature W-Engines for agents you own, by value."}</p>
          ${data.engines.length ? html`<div class="scroll"><table class="stack">
            <thead><tr><th>W-Engine</th><th>For</th><th class="n">Adds</th></tr></thead>
            <tbody>${data.engines.slice(0, 10).map((r) => html`<tr key=${r.engineId}>
              <td data-l="W-Engine"><span class="mat"><${Pic} cat="engines" k=${r.engineId} size=${40} /><b>${r.name}</b></span></td><td data-l="For"><span class="mat"><${Avatar} k=${r.key} size=${32} />${ZZZ.agentName(r.key)}</span></td><td data-l="Adds" class="n"><${GainCell} v=${r.gain} /></td>
            </tr>`)}</tbody></table></div>` : html`<p class="mute">Nothing worth it right now.</p>`}
        </section>`}

        <section style="margin-top:26px">
          <h3>Dupes you might get anyway</h3>
          <p class="mute">${s.noLimitedDupes ? "A-Rank and Standard S-Rank agents only (limited S-Rank dupes are off by your rule)." : "All owned agents below M6."} Informational: you get these from normal pulls.</p>
          ${data.dupes.length ? html`<div class="scroll"><table class="stack">
            <thead><tr><th>Agent</th><th>Next</th><th class="n">Adds</th></tr></thead>
            <tbody>${data.dupes.filter((d) => d.gain > 0.05).slice(0, 12).map((d) => html`<tr key=${d.key}>
              <td data-l="Agent"><span class="mat"><${Avatar} k=${d.key} size=${32} /><b>${ZZZ.agentName(d.key)}</b></span></td>
              <td data-l="Next">M${d.nextM}${d.text ? html` <small>${d.text}</small>` : ""}</td>
              <td data-l="Adds" class="n"><${GainCell} v=${d.gain} /></td>
            </tr>`)}</tbody></table></div>` : html`<p class="mute">No dupes to show.</p>`}
        </section>
      `}
    </section>`;
  }

  Object.assign(ZUI, { PullsTab });
})();
