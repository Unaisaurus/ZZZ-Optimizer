/*
 * Gear: W-Engine inventory (spare copies matter for swaps and for new agents) and Bangboo.
 */
(function () {
  "use strict";
  const { html, useState } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, Num, Seg, Check, Pic, RankTag, cls, specName } = ZUI;

  function GearTab() {
    const [view, setView] = useState("engines");
    return html`<section>
      <div class="head">
        <h2>W-Engines and Bangboo</h2>
        <${Seg} label="View" value=${view} onChange=${setView} options=${[["engines", "W-Engines"], ["bangboo", "Bangboo"]]} />
      </div>
      ${view === "engines" ? html`<${Engines} />` : html`<${Bangboo} />`}
    </section>`;
  }

  function Engines() {
    const { user, update } = useApp();
    const D = ZZZ.D;
    const [q, setQ] = useState("");
    const [rar, setRar] = useState("SA");
    const [spec, setSpec] = useState("");
    const [ownedOnly, setOwnedOnly] = useState(false);
    const equipped = {};
    for (const [k, b] of Object.entries(user.agents)) if (b.owned && b.engine && b.engine.id) (equipped[b.engine.id] = equipped[b.engine.id] || []).push(k);
    const nq = ZZZ.util.norm(q);
    const rank = { S: 3, A: 2, B: 1 };
    const list = D.engines.filter((e) => {
      const inv = user.engines[e.id];
      const have = Math.max((inv && inv.count) || 0, (equipped[e.id] || []).length);
      if (ownedOnly && !have) return false;
      if (rar !== "all" && !rar.includes(e.rarity)) return false;
      if (spec && e.specialty !== spec) return false;
      if (nq && !ZZZ.util.norm(e.name + " " + (e.signatureOf ? ZZZ.agentName(D.signatureOf[e.id] || "") : "")).includes(nq)) return false;
      return true;
    }).sort((a, b) => rank[b.rarity] - rank[a.rarity] || a.specialty.localeCompare(b.specialty) || a.name.localeCompare(b.name));

    const setCount = (id, v) => update((u) => {
      const cur = u.engines[id] || { count: 0, phase: 1 };
      if (v <= 0) delete u.engines[id]; else u.engines[id] = { count: v, phase: cur.phase || 1 };
    });
    const setPhase = (id, v) => update((u) => { u.engines[id] = Object.assign({ count: 1 }, u.engines[id] || {}, { phase: v }); });

    return html`<div>
      <p class="mute" style="max-width:70ch">Optional. Engines you equip in the roster count automatically. Add <b>spare copies</b> here so the
        Invest tab can suggest swaps and the Pulls tab can assume a new agent gets your best spare engine.</p>
      <div class="filters">
        <div class="row">
          <input type="search" placeholder="Search W-Engine or agent" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} aria-label="Search W-Engines" style="flex:1;min-width:180px" />
          <${Seg} label="Rarity" value=${rar} onChange=${setRar} options=${[["SA", "S + A"], ["S", "S"], ["A", "A"], ["B", "B"], ["all", "All"]]} />
          <${Check} checked=${ownedOnly} onChange=${setOwnedOnly}>Owned only</${Check}>
        </div>
        <div class="chips">
          <button type="button" class="chip" aria-pressed=${String(!spec)} onClick=${() => setSpec("")}>All Specialties</button>
          ${Object.entries(D.specialties).map(([k, s]) => html`<button type="button" class="chip" aria-pressed=${String(spec === k)} onClick=${() => setSpec(spec === k ? "" : k)}><${Pic} cat="specialties" k=${k} size=${18} class="bd" />${s.name}</button>`)}
        </div>
      </div>
      <div class="scroll"><table class="stack">
        <thead><tr><th>W-Engine</th><th>Rarity</th><th>Specialty</th><th>Copies</th><th>Refinement</th><th>Equipped by</th></tr></thead>
        <tbody>
          ${list.map((e) => {
            const inv = user.engines[e.id];
            const eq = equipped[e.id] || [];
            const count = Math.max((inv && inv.count) || 0, eq.length);
            const sigKey = D.signatureOf[e.id];
            return html`<tr key=${e.id}>
              <td data-l="W-Engine"><span class="mat"><${Pic} cat="engines" k=${e.id} size=${40} /><span><b>${e.name}</b>${sigKey ? html`<br /><small>Signature of ${ZZZ.agentName(sigKey)}</small>` : ""}</span></span></td>
              <td data-l="Rarity"><${RankTag} r=${e.rarity} /></td>
              <td data-l="Specialty"><span class="mat" style="gap:6px"><${Pic} cat="specialties" k=${e.specialty} size=${18} class="bd" />${specName(e.specialty)}</span></td>
              <td data-l="Copies"><${Num} label=${"Copies of " + e.name} value=${count} min=${0} max=${9} onChange=${(v) => setCount(e.id, Math.max(v, 0))} /></td>
              <td data-l="Refinement">${count > 0 ? html`<${Seg} label="Refinement" value=${(inv && inv.phase) || 1} onChange=${(v) => setPhase(e.id, v)} options=${[1, 2, 3, 4, 5].map((i) => [i, String(i)])} />` : ""}</td>
              <td data-l="Equipped by">${eq.map((k) => ZZZ.agentName(k)).join(", ")}</td>
            </tr>`;
          })}
        </tbody>
      </table></div>
      ${list.length === 0 && html`<div class="empty"><h3>No W-Engines match</h3></div>`}
    </div>`;
  }

  function Bangboo() {
    const { user, update } = useApp();
    const D = ZZZ.D;
    const [ownedOnly, setOwnedOnly] = useState(false);
    const list = D.bangboo.filter((b) => !ownedOnly || (user.bangboo[b.id] && user.bangboo[b.id].owned))
      .sort((a, b) => (a.rarity === b.rarity ? a.name.localeCompare(b.name) : a.rarity === "S" ? -1 : 1));
    const ownedN = ZZZ.store.ownedBangboo(user).length;
    const set = (id, patch) => update((u) => { u.bangboo[id] = Object.assign({ owned: false, rank: 1 }, u.bangboo[id] || {}, patch); });
    return html`<div>
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <p class="mute">You own ${ownedN} Bangboo. Team cards recommend from the ones you own (or from all of them if you haven't marked any).</p>
        <${Check} checked=${ownedOnly} onChange=${setOwnedOnly}>Owned only</${Check}>
      </div>
      <div class="roster">
        ${list.map((b) => {
          const st = user.bangboo[b.id] || {};
          const rule = b.rule && b.rule.text ? b.rule.text.replace(/^Additional Ability\s*/i, "") : "No Additional Ability condition";
          return html`<div class=${cls("card")} key=${b.id} style="display:grid;gap:6px">
            <div class="row" style="justify-content:space-between;flex-wrap:nowrap">
              <span class="mat"><${Pic} cat="bangboo" k=${b.id} size=${48} /><b>${b.name}</b></span><${RankTag} r=${b.rarity} cat="bangbooRanks" text=${b.rarity + "-Rank"} />
            </div>
            <small class="mute">${rule}</small>
            <${Check} checked=${!!st.owned} onChange=${(v) => set(b.id, { owned: v })}>Owned</${Check}>
            ${st.owned && html`<div class="f"><span>Rank</span><${Seg} label=${b.name + " rank"} value=${st.rank || 1} onChange=${(v) => set(b.id, { rank: v })} options=${[1, 2, 3, 4, 5].map((i) => [i, String(i)])} /></div>`}
          </div>`;
        })}
      </div>
    </div>`;
  }

  Object.assign(ZUI, { GearTab });
})();
