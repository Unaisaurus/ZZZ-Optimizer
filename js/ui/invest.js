/*
 * Invest: which upgrades improve your line-up the most, with exact material costs, a plan
 * (shopping list) that merges overlapping steps, and a free-form cost calculator.
 */
(function () {
  "use strict";
  const { html, useState } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, useCompute, Loading, ErrorNote, Avatar, AgentSelect, CostTable, Num, Seg, Pic, cls, fmt, signed } = ZUI;

  /** The picture for a step: its skill, the W-Engine or the disc set. */
  function stepPic(it) {
    const nb = it.build || {};
    if (String(it.id).startsWith("skill-")) return html`<${Pic} cat="skills" k=${it.id.slice(6)} size=${22} class="inl" />`;
    if (it.kind === "core") return html`<${Pic} cat="skills" k="core" size=${22} class="inl" />`;
    if (it.kind === "engine" && nb.engine && nb.engine.id) return html`<${Pic} cat="engines" k=${nb.engine.id} size=${28} class="inl" />`;
    if (it.kind === "discs" && nb.discs && nb.discs.four) return html`<${Pic} cat="discs" k=${nb.discs.four} size=${26} class="inl" />`;
    return "";
  }

  const KINDS = [["", "Everything"], ["level", "Level"], ["skills", "Skills"], ["core", "Core"], ["engine", "W-Engine"], ["discs", "Discs"], ["potential", "Potential"]];

  /** Total cost of the planned steps, merging overlapping targets per agent (no double counting). */
  function planCost(user, goals) {
    let total = ZZZ.costs.empty();
    const byKey = {};
    for (const g of goals) (byKey[g.key] = byKey[g.key] || []).push(g.id);
    const lines = [], done = [];
    for (const [key, ids] of Object.entries(byKey)) {
      const b = ZZZ.store.getAgent(user, key);
      const all = b.owned ? ZZZ.planner.steps(user, key) : [];
      const st = all.filter((s) => ids.includes(s.id));
      for (const id of ids) if (!st.some((s) => s.id === id)) done.push({ key, id });
      if (!st.length) continue;
      const target = { level: b.level, skills: Object.assign({}, b.skills), core: b.core, potential: b.potential || 0 };
      for (const s of st) {
        target.level = Math.max(target.level, s.build.level);
        for (const sk of ZZZ.SKILLS) target.skills[sk] = Math.max(target.skills[sk] || 1, s.build.skills[sk] || 1);
        target.core = Math.max(target.core, s.build.core);
        target.potential = Math.max(target.potential, s.build.potential || 0);
        if (s.id === "engine-level") target.engineLevel = 60;
      }
      const c = ZZZ.costs.upgrade(key, b, target);
      total = ZZZ.costs.add(total, c);
      lines.push({ key, steps: st, cost: c });
    }
    return { total, lines, done };
  }

  function StepRow({ it, inPlan, onToggle }) {
    const [open, setOpen] = useState(false);
    return html`<div class="team">
      <div class="line av3" role="button" tabindex="0" aria-expanded=${String(open)} onClick=${() => setOpen(!open)}
        onKeyDown=${(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(!open); } }}>
        <${Avatar} k=${it.key} size=${40} />
        <div>
          <b>${ZZZ.agentName(it.key)}</b> — ${stepPic(it)}${it.label}
          <div><${CostTable} cost=${it.cost} compact=${true} />${it.note ? html` <small>· ${it.note}</small>` : ""}</div>
        </div>
        <span class="score" title="Points added to your line-up (team score scale)">${signed(it.gain)}</span>
      </div>
      ${open && html`<div class="explain">
        <p class="mute">Line-up ${signed(it.dV)} · ${ZZZ.agentName(it.key)}'s best team ${signed(it.dBest)}${it.perM != null ? ` · ${it.perM.toFixed(1)} points per million Dennies` : ""}</p>
        <${CostTable} cost=${it.cost} />
      </div>`}
      <div class="row" style="justify-content:flex-end;margin-top:6px">
        <button type="button" class=${cls("btn sm", inPlan && "pri")} aria-pressed=${String(inPlan)} onClick=${onToggle}>${inPlan ? "In plan ✓" : "Add to plan"}</button>
      </div>
    </div>`;
  }

  function InvestTab() {
    const app = useApp();
    const { user, update } = app;
    const [mode, setMode] = useState("general");
    const [sort, setSort] = useState("gain");
    const [kind, setKind] = useState("");
    const [who, setWho] = useState(null);
    const [shown, setShown] = useState(15);
    const owned = ZZZ.store.owned(user);
    const lineup = user.settings.lineup || 3;
    const res = useCompute(`invest|${app.ver}|${mode}|${lineup}`, () =>
      owned.length >= 3 ? ZZZ.planner.recommend(user, { teams: Math.max(1, Math.min(lineup, Math.floor(owned.length / 3))), mode }) : null);

    const goals = user.goals || [];
    const inPlan = (it) => goals.some((g) => g.key === it.key && g.id === it.id);
    const togglePlan = (it) => update((u) => {
      const g = u.goals || (u.goals = []);
      const i = g.findIndex((x) => x.key === it.key && x.id === it.id);
      if (i >= 0) g.splice(i, 1); else g.push({ key: it.key, id: it.id, label: it.label });
    });

    let items = res.data ? res.data.items.filter((it) => (!kind || it.kind === kind) && (!who || it.key === who)) : [];
    if (sort === "value") items = items.slice().sort((a, b) => (b.perM == null ? 1e9 : b.perM) - (a.perM == null ? 1e9 : a.perM) || b.gain - a.gain);
    const plan = planCost(user, goals);

    return html`<section>
      <div class="head">
        <div>
          <h2>What to invest in</h2>
          <p class="mute">Each upgrade is priced exactly and scored by how much it raises your best ${lineup}-team line-up (plus that agent's own best team).</p>
        </div>
        <${Seg} label="Content" value=${mode} onChange=${setMode} options=${ZUI.MODE_OPTS} />
      </div>

      ${owned.length < 3 ? html`<div class="empty"><h3>Add your agents first</h3><p class="mute">The planner needs at least 3 owned agents in the <a href="#roster">Roster</a>.</p></div>`
      : html`<div class="grid2" style="align-items:start">
        <div>
          <div class="filters">
            <div class="row">
              <${Seg} label="Sort" value=${sort} onChange=${setSort} options=${[["gain", "Biggest impact"], ["value", "Best value"]]} />
              <${AgentSelect} value=${who} keys=${owned} placeholder="All agents" label="Only this agent" onChange=${(v) => { setWho(v); setShown(15); }} />
            </div>
            <div class="chips">${KINDS.map(([v, l]) => html`<button type="button" class="chip" aria-pressed=${String(kind === v)} onClick=${() => setKind(v)}>${l}</button>`)}</div>
          </div>
          ${res.error ? html`<${ErrorNote} error=${res.error} />`
          : !res.data ? html`<${Loading} text="Testing every upgrade against your line-up…" />`
          : html`<div class="teams">
              ${res.loading && html`<${Loading} text="Updating…" />`}
              ${items.slice(0, shown).map((it) => html`<${StepRow} key=${it.key + it.id} it=${it} inPlan=${inPlan(it)} onToggle=${() => togglePlan(it)} />`)}
              ${items.length === 0 && html`<div class="empty"><h3>Nothing to suggest here</h3><p class="mute">Either everything is built or no upgrade changes your teams.</p></div>`}
              ${items.length > shown && html`<button type="button" class="btn" onClick=${() => setShown(shown + 15)}>Show more (${items.length - shown} left)</button>`}
            </div>`}
        </div>

        <div style="display:grid;gap:18px">
          <div class="card">
            <div class="head" style="margin-bottom:6px"><h3>Your plan</h3>
              ${goals.length ? html`<button type="button" class="btn sm ghost" onClick=${() => update((u) => (u.goals = []))}>Clear</button>` : ""}</div>
            ${!goals.length ? html`<p class="mute">Add upgrades to get one combined shopping list. Overlapping steps (e.g. a level that two steps need) are only counted once.</p>`
            : html`<div>
              ${plan.lines.map((l) => html`<p><b>${ZZZ.agentName(l.key)}:</b> ${l.steps.map((s) => s.label).join("; ")}</p>`)}
              ${plan.done.length ? html`<p class="ok">Done or no longer needed: ${plan.done.map((d) => ZZZ.agentName(d.key) + " " + (goals.find((g) => g.key === d.key && g.id === d.id) || {}).label).join("; ")}
                <button type="button" class="btn sm ghost" onClick=${() => update((u) => (u.goals = u.goals.filter((g) => !plan.done.some((d) => d.key === g.key && d.id === g.id))))}>Remove</button></p>` : ""}
              <h3 style="margin-top:10px">Total</h3>
              <${CostTable} cost=${plan.total} />
            </div>`}
          </div>
          <${Calculator} />
        </div>
      </div>`}
    </section>`;
  }

  function Calculator() {
    const app = useApp();
    const { user } = app;
    const owned = ZZZ.store.owned(user);
    const [key, setKey] = useState(null);
    const [target, setTarget] = useState("rec");
    const [custom, setCustom] = useState(null);
    const k = key && owned.includes(key) ? key : null;
    const a = k && ZZZ.D.agentByKey[k];
    const b = k && ZZZ.store.getAgent(user, k);
    let t = null;
    if (a) {
      if (target === "custom") {
        const c = custom && custom.key === k ? custom : { key: k, level: b.level, core: b.core, skills: Object.assign({}, b.skills) };
        t = c;
      } else t = ZUI.recTarget(a, b, target === "max");
    }
    const setC = (mut) => { const c = custom && custom.key === k ? ZZZ.util.clone(custom) : { key: k, level: b.level, core: b.core, skills: Object.assign({}, b.skills) }; mut(c); setCustom(c); };
    const cost = a ? ZZZ.costs.upgrade(k, b, { level: Math.max(b.level, t.level), skills: t.skills, core: Math.max(b.core, t.core), engineLevel: t.engineLevel, potential: t.potential }) : null;
    return html`<div class="card">
      <h3>Cost calculator</h3>
      <p class="mute">From an agent's current build to a target.</p>
      <div class="row" style="margin:8px 0">
        <${AgentSelect} value=${k} keys=${owned} label="Agent to price" onChange=${setKey} />
        ${a && html`<${Seg} label="Target" value=${target} onChange=${setTarget} options=${[["rec", "Recommended"], ["max", "Everything"], ["custom", "Custom"]]} />`}
      </div>
      ${a && target === "custom" && html`<div class="fields" style="margin-bottom:10px">
        <div class="f"><span>Level</span><${Num} label="Target level" value=${t.level} min=${b.level} max=${60} onChange=${(v) => setC((c) => (c.level = v))} /></div>
        ${ZZZ.SKILLS.map((s) => html`<div class="skillrow"><span>${ZZZ.SKILL_LABEL[s]} <small>(now ${b.skills[s]})</small></span>
          <${Num} label=${"Target " + ZZZ.SKILL_LABEL[s]} value=${t.skills[s]} min=${b.skills[s]} max=${12} onChange=${(v) => setC((c) => (c.skills[s] = v))} /></div>`)}
        <div class="f"><span>Core Skill</span><${Seg} label="Target core" value=${t.core} onChange=${(v) => setC((c) => (c.core = Math.max(v, b.core)))} options=${ZZZ.CORE_LETTERS.map((l, i) => [i, l === "0" ? "–" : l])} /></div>
      </div>`}
      ${a && html`<${CostTable} cost=${cost} />`}
    </div>`;
  }

  Object.assign(ZUI, { InvestTab, planCost });
})();
