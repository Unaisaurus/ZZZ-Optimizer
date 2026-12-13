/*
 * Challenges: several teams that can't share agents, each scored against its own enemy
 * (Deadly Assault: 3 bosses; Shiyu Defense: 2 sides; Custom: any number), with buffs,
 * locked/excluded agents, a "balanced" objective and unique Bangboo assignment.
 */
(function () {
  "use strict";
  const { html, useState } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, useCompute, Loading, ErrorNote, TeamCard, AgentSelect, Num, Seg, Check, Pic, cls, elOf, specName, akey, assetSrc } = ZUI;

  const TYPES = [["deadly", "Deadly Assault"], ["shiyu", "Shiyu Defense"], ["custom", "Custom"]];
  const SLOT_NAME = { deadly: "Boss", shiyu: "Side", custom: "Team" };
  const LOGO_W = { deadly: 93, shiyu: 56 }; // the logos are 44 px tall
  const bossPic = (name) => (name ? assetSrc("bosses", akey(name)) : null);

  function slotFor(name) {
    const e = name ? ZZZ.D.enemyByName[ZZZ.util.norm(name)] : null;
    return { enemy: e ? e.name : null, weak: e ? e.weak.slice() : [], resist: e ? e.resist.slice() : [], lock: null };
  }

  function defaults(type, keep) {
    const C = ZZZ.D.meta.challenges || {};
    const base = { type, exclude: (keep && keep.exclude) || [], objective: "sum", bangbooUnique: true, mode: "general" };
    if (type === "deadly") return Object.assign(base, { slots: ((C.deadly && C.deadly.current) || []).slice(0, 3).concat([null, null, null]).slice(0, 3).map(slotFor), mods: [] });
    if (type === "shiyu") return Object.assign(base, { slots: [slotFor(null), slotFor(null)], mods: ((C.shiyu && C.shiyu.modifiers) || []).map((m) => Object.assign({}, m)) });
    return Object.assign(base, { slots: [slotFor(null), slotFor(null), slotFor(null)], mods: [] });
  }

  function current(user) {
    const c = user.challenge;
    if (c && c.type && Array.isArray(c.slots) && c.slots.length) return c;
    return defaults("deadly");
  }

  function modeOf(ch) { return ch.type === "deadly" ? "deadly" : ch.type === "shiyu" ? "shiyu" : ch.mode || "general"; }

  /** Best assignment of distinct Bangboo to teams (small brute force over each team's top 5). */
  function assignBangboo(lists, unique) {
    if (!unique) return lists.map((l) => l[0] || null);
    let best = -Infinity, pick = lists.map(() => null);
    const cur = [];
    (function go(i, used, total) {
      if (i === lists.length) { if (total > best) { best = total; pick = cur.slice(); } return; }
      let any = false;
      for (const b of lists[i] || []) {
        if (used.has(b.id)) continue;
        any = true;
        cur[i] = b; used.add(b.id);
        go(i + 1, used, total + b.score);
        used.delete(b.id); cur[i] = null;
      }
      if (!any) { cur[i] = null; go(i + 1, used, total); }
    })(0, new Set(), 0);
    return pick;
  }

  function solve(user, ch) {
    const owned = ZZZ.store.owned(user).filter((k) => !(ch.exclude || []).includes(k));
    if (owned.length < 3) return { tooFew: true };
    const states = ZZZ.build.states(user);
    const mode = modeOf(ch);
    const idx = new Map(), candCache = new Map();
    const slots = ch.slots.map((s) => {
      const enemy = { weak: s.weak || [], resist: s.resist || [] };
      const ekey = JSON.stringify([enemy.weak.slice().sort(), enemy.resist.slice().sort()]);
      let I = idx.get(ekey);
      if (!I) { I = ZZZ.opt.buildIndex(owned, { states, mode, enemy, mods: ch.mods || [] }); idx.set(ekey, I); }
      const lock = s.lock && I.pos[s.lock] != null ? s.lock : null;
      const ckey = ekey + "|" + (lock || "");
      let cands = candCache.get(ckey);
      if (!cands) { cands = ZZZ.opt.top(I, ZZZ.opt.mask(I, () => true), 150, lock ? [lock] : null); candCache.set(ckey, cands); }
      return { I, cands, ctx: { states, mode, enemy, mods: ch.mods || [], bangbooOwned: ZZZ.store.ownedBangboo(user), bangbooRanks: user.bangboo } };
    });
    const set = ZZZ.opt.bestSet(slots.map((s) => ({ cands: s.cands })), { unique: true, objective: ch.objective });
    const evs = set.teams.map((t, i) => (t ? ZZZ.team.evaluate(t.members, slots[i].ctx) : null));
    const bb = assignBangboo(evs.map((e) => (e ? e.bangboo : [])), ch.bangbooUnique !== false);
    const usedAll = new Set(set.teams.filter(Boolean).flatMap((t) => t.members));
    const alts = set.teams.map((t, i) => {
      const others = new Set([...usedAll].filter((k) => !(t && t.members.includes(k))));
      return slots[i].cands.filter((c) => !c.members.some((k) => others.has(k)) && !(t && c.t === t.t)).slice(0, 3);
    });
    return { set, evs, bb, alts, total: 100 * set.total, owned: owned.length };
  }

  function ChallengesTab() {
    const app = useApp();
    const { user, update } = app;
    const ch = current(user);
    const setCh = (mut) => update((u) => { const c = ZZZ.util.clone(current(u)); mut(c); u.challenge = c; });
    const owned = ZZZ.store.owned(user);
    const res = useCompute(`challenge|${app.ver}|${JSON.stringify(ch)}`, () => solve(user, ch));
    const info = (ZZZ.D.meta.challenges || {})[ch.type] || {};
    const D = ZZZ.D;
    const daBosses = ((D.meta.challenges.deadly || {}).current || []).map((n) => D.enemyByName[ZZZ.util.norm(n)]).filter(Boolean);
    const unique = Object.values(D.enemyByName); // one per name
    const bosses = unique.filter((e) => e.tier === "boss").sort((a, b) => a.name.localeCompare(b.name));
    const elites = unique.filter((e) => e.tier !== "boss").sort((a, b) => a.name.localeCompare(b.name));
    const targets = [["all", "All agents"]].concat(ZZZ.DTYPES.map((d) => [d, ZZZ.DTYPE_LABEL[d] + " damage"]),
      Object.keys(D.specialties).map((s) => [s, specName(s) + " agents"]), Object.entries(D.elements).map(([k, e]) => [k, e.name + " agents"]));

    const toggle = (i, field, el) => setCh((c) => {
      const s = c.slots[i];
      const other = field === "weak" ? "resist" : "weak";
      s[field] = s[field].includes(el) ? s[field].filter((x) => x !== el) : s[field].concat(el);
      s[other] = s[other].filter((x) => x !== el);
    });

    return html`<section>
      <div class="head">
        <div class="row" style="flex-wrap:nowrap;gap:12px">
        ${LOGO_W[ch.type] ? html`<${Pic} cat="modes" k=${ch.type} size=${44} w=${LOGO_W[ch.type]} alt=${TYPES.find((t) => t[0] === ch.type)[1]} />` : ""}
        <div>
          <h2>Challenge planner</h2>
          <p class="mute">${info.note || "Teams can't share agents."}</p>
        </div>
        </div>
        <${Seg} label="Challenge" value=${ch.type} onChange=${(t) => update((u) => (u.challenge = defaults(t, current(u))))} options=${TYPES} />
      </div>

      <div class="grid2">
        ${ch.slots.map((s, i) => html`<div class="slot" key=${i}>
          <div class="row" style="justify-content:space-between">
            <h3>${SLOT_NAME[ch.type]} ${i + 1}</h3>
            ${ch.type === "custom" && ch.slots.length > 1 ? html`<button type="button" class="btn sm ghost" onClick=${() => setCh((c) => c.slots.splice(i, 1))}>Remove</button>` : ""}
          </div>
          <div class="withpic" style="align-items:flex-start">
          ${bossPic(s.enemy) ? html`<${Pic} src=${bossPic(s.enemy)} size=${100} w=${72} class="boss" alt=${s.enemy} />` : ""}
          <label class="f" style="flex:1"><span>Enemy</span>
            <select value=${s.enemy || ""} onChange=${(e) => setCh((c) => { const lock = c.slots[i].lock; c.slots[i] = slotFor(e.currentTarget.value || null); c.slots[i].lock = lock; })}>
              <option value="">Any / not sure</option>
              ${daBosses.length ? html`<optgroup label="Current Deadly Assault bosses">${daBosses.map((e) => html`<option value=${e.name}>${e.name}</option>`)}</optgroup>` : ""}
              <optgroup label="Bosses">${bosses.map((e) => html`<option value=${e.name}>${e.name}</option>`)}</optgroup>
              <optgroup label="Elites">${elites.map((e) => html`<option value=${e.name}>${e.name}</option>`)}</optgroup>
            </select>
          </label>
          </div>
          <div class="f"><span style="font-weight:600;color:var(--mute);font-size:14px">Weak to</span>
            <div class="chips">${Object.entries(D.elements).map(([k, e]) => html`<button type="button" class="chip el" style=${"--el:" + e.color} aria-pressed=${String(s.weak.includes(k))} onClick=${() => toggle(i, "weak", k)}><${Pic} cat="elements" k=${k} size=${18} class="bd" />${e.name}</button>`)}</div>
          </div>
          <div class="f"><span style="font-weight:600;color:var(--mute);font-size:14px">Resists</span>
            <div class="chips">${Object.entries(D.elements).map(([k, e]) => html`<button type="button" class="chip" aria-pressed=${String(s.resist.includes(k))} onClick=${() => toggle(i, "resist", k)}><${Pic} cat="elements" k=${k} size=${18} class="bd" />${e.name}</button>`)}</div>
          </div>
          <label class="f"><span>Must include</span>
            <${AgentSelect} value=${s.lock} keys=${owned} placeholder="Anyone" label=${"Agent that must be in " + SLOT_NAME[ch.type] + " " + (i + 1)} onChange=${(v) => setCh((c) => (c.slots[i].lock = v))} />
          </label>
        </div>`)}
      </div>
      ${ch.type === "custom" && html`<div class="row" style="margin-top:10px">
        <button type="button" class="btn" disabled=${ch.slots.length >= 6} onClick=${() => setCh((c) => c.slots.push(slotFor(null)))}>Add a team</button>
        <${Seg} label="Fight type" value=${ch.mode || "general"} onChange=${(v) => setCh((c) => (c.mode = v))} options=${ZUI.MODE_OPTS} />
      </div>`}

      <details style="margin-top:14px" open=${(ch.mods || []).length > 0}>
        <summary>Buffs, excluded agents and options</summary>
        <div class="fields" style="margin-top:8px">
          <div class="f">
            <span style="font-weight:600;color:var(--mute);font-size:14px">Challenge buffs (e.g. this period's Shiyu Defense or Deadly Assault buff)</span>
            ${(ch.mods || []).map((m, i) => html`<div class="row">
              <select value=${m.target} aria-label="Buff applies to" onChange=${(e) => setCh((c) => (c.mods[i].target = e.currentTarget.value))}>
                ${targets.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
              </select>
              <${Num} label="Damage bonus %" value=${Number(m.pct) || 0} min=${-90} max=${300} step=${5} onChange=${(v) => setCh((c) => (c.mods[i].pct = v))} /><span>%</span>
              <button type="button" class="btn sm ghost" onClick=${() => setCh((c) => c.mods.splice(i, 1))}>Remove</button>
              ${m.label ? html`<small>${m.label}</small>` : ""}
            </div>`)}
            <div class="row">
              <button type="button" class="btn sm" onClick=${() => setCh((c) => (c.mods = (c.mods || []).concat({ target: "all", pct: 20 })))}>Add a buff</button>
              ${((ZZZ.D.meta.challenges.shiyu || {}).modifiers || []).map((pm) => html`<button type="button" class="btn sm" onClick=${() => setCh((c) => (c.mods = (c.mods || []).concat(Object.assign({}, pm))))}>${pm.label}</button>`)}
            </div>
          </div>
          <div class="f">
            <span style="font-weight:600;color:var(--mute);font-size:14px">Don't use these agents</span>
            <div class="row">
              <${AgentSelect} value=${null} keys=${owned.filter((k) => !(ch.exclude || []).includes(k))} placeholder="Add an agent…" label="Exclude an agent"
                onChange=${(v) => v && setCh((c) => (c.exclude = (c.exclude || []).concat(v)))} />
              ${(ch.exclude || []).map((k) => html`<button type="button" class="chip" aria-pressed="true" title="Remove" onClick=${() => setCh((c) => (c.exclude = c.exclude.filter((x) => x !== k)))}>${ZZZ.agentName(k)} ✕</button>`)}
            </div>
          </div>
          <div class="row">
            <span class="mute">Optimize for</span>
            <${Seg} label="Objective" value=${ch.objective || "sum"} onChange=${(v) => setCh((c) => (c.objective = v))}
              options=${[["sum", "Highest total", "Maximize the sum of team scores"], ["balanced", "Balanced", "Prefer no weak team (good for Shiyu's two sides)"]]} />
            <${Check} checked=${ch.bangbooUnique !== false} onChange=${(v) => setCh((c) => (c.bangbooUnique = v))}>Each team gets a different Bangboo</${Check}>
          </div>
          <div><button type="button" class="btn sm ghost" onClick=${() => update((u) => (u.challenge = defaults(ch.type)))}>Reset this challenge</button></div>
        </div>
      </details>

      <section style="margin-top:20px">
        ${res.error ? html`<${ErrorNote} error=${res.error} />`
        : !res.data || !res.fresh ? html`<${Loading} text="Finding the best combination of teams…" />`
        : res.data.tooFew ? html`<div class="empty"><h3>Not enough agents</h3><p class="mute">You need at least 3 owned agents (excluding the ones you left out).</p></div>`
        : html`<div class="head">
            <h3>Recommended teams</h3>
            <span class="mute">Total <b class="big" style="font-size:22px">${Math.round(res.data.total)}</b></span>
          </div>
          ${res.data.owned < 3 * ch.slots.length && html`<p class="warn">You have ${res.data.owned} usable agents for ${ch.slots.length} teams of 3.</p>`}
          <div class="teams">
            ${res.data.set.teams.map((t, i) => html`<div key=${i}>
              <div class="mute" style="margin:10px 0 4px">${bossPic(ch.slots[i].enemy) ? html`<${Pic} src=${bossPic(ch.slots[i].enemy)} size=${36} w=${26} class="inl boss" />` : ""}<b>${SLOT_NAME[ch.type]} ${i + 1}</b>${ch.slots[i].enemy ? " · " + ch.slots[i].enemy : ""}
                ${ch.slots[i].weak.length ? " · weak: " + ch.slots[i].weak.map((e) => elOf(e).name).join(", ") : ""}
                ${ch.slots[i].resist.length ? " · resists: " + ch.slots[i].resist.map((e) => elOf(e).name).join(", ") : ""}</div>
              ${t ? html`<${TeamCard} ev=${res.data.evs[i]} bangboo=${res.data.bb[i]} open=${true} />` : html`<div class="empty"><p class="mute">No team left for this slot.</p></div>`}
              ${res.data.alts[i].length ? html`<p class="mute" style="margin:6px 2px 0">Alternatives: ${res.data.alts[i].map((c, j) => html`${j ? " · " : ""}${c.members.map((k) => ZZZ.agentName(k)).join(" + ")} (${Math.round(c.score)})`)}</p>` : ""}
            </div>`)}
          </div>`}
      </section>
    </section>`;
  }

  Object.assign(ZUI, { ChallengesTab, solveChallenge: solve, challengeDefaults: defaults });
})();
