/*
 * Roster: which agents you own and how they're built. Quick-add mode for first-time setup,
 * and a full editor (drawer) per agent: mindscape, level, skills, core, potential, W-Engine,
 * Drive Discs, build score breakdown, exact cost to finish, kit text and personal rating tweaks.
 */
(function () {
  "use strict";
  const { html, useState, useEffect, useRef, useMemo } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, Avatar, ElTag, RankTag, AgentTags, StatIcon, WithPic, MindscapeArt, DiscSlots, Pic, Tier, Num, Seg, Check, Bar, CostTable, cls, fmt, pct, elOf, specName, agentOf, statLabel, akey, assetSrc, picsOn } = ZUI;

  const SORTS = [["owned", "Owned first"], ["tier", "Meta tier"], ["build", "Build"], ["new", "Newest"], ["name", "Name"]];

  function statusText(k, user) {
    const a = agentOf(k);
    const m = ZZZ.D.agentMeta[k];
    const today = ZZZ.pulls.todayStr();
    if (m.free && m.free.until >= today) return "Free until " + m.free.until;
    if (a.banner === "upcoming") return "Coming soon";
    if (a.banner === "standard") return "Standard pool";
    if (a.banner === "free") return "Free agent";
    return "Not owned";
  }

  function RosterTab() {
    const app = useApp();
    const { user, update } = app;
    const D = ZZZ.D;
    const [q, setQ] = useState("");
    const [els, setEls] = useState([]);
    const [specs, setSpecs] = useState([]);
    const [show, setShow] = useState("all");
    const [sort, setSort] = useState("owned");
    const [quick, setQuick] = useState(() => ZZZ.store.owned(user).length === 0);
    const [preset, setPreset] = useState("built");

    const ownedKeys = ZZZ.store.owned(user);
    const factors = useMemo(() => {
      const out = {};
      for (const k of ownedKeys) out[k] = ZZZ.build.factor(k, user.agents[k]);
      return out;
    }, [app.ver]);

    const nq = ZZZ.util.norm(q);
    let list = D.agents.filter((a) => {
      const b = user.agents[a.key];
      const own = !!(b && b.owned);
      if (show === "owned" && !own) return false;
      if (show === "missing" && own) return false;
      if (user.settings.hideUnreleased && a.banner === "upcoming" && !own) return false;
      if (els.length && !els.includes(a.element)) return false;
      if (specs.length && !specs.includes(a.specialty)) return false;
      if (nq && !ZZZ.util.norm(a.name + " " + a.fullName + " " + (a.faction || "")).includes(nq)) return false;
      return true;
    });
    const tierV = (a) => ZZZ.TIER_ORDER[D.agentMeta[a.key].t] || 0;
    const ownV = (a) => (user.agents[a.key] && user.agents[a.key].owned ? 1 : 0);
    const by = {
      owned: (a, b) => ownV(b) - ownV(a) || tierV(b) - tierV(a) || a.name.localeCompare(b.name),
      tier: (a, b) => tierV(b) - tierV(a) || (D.agentMeta[b.key].dps + D.agentMeta[b.key].stun) - (D.agentMeta[a.key].dps + D.agentMeta[a.key].stun),
      build: (a, b) => ((factors[b.key] || {}).B || -1) - ((factors[a.key] || {}).B || -1),
      new: (a, b) => String(b.release).localeCompare(String(a.release), undefined, { numeric: true }) || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    list = list.slice().sort(by[sort]);

    const toggleOwned = (k) => update((u) => {
      const cur = u.agents[k];
      if (cur && cur.owned) cur.owned = false;
      else if (cur && cur.level && JSON.stringify(cur.skills) !== JSON.stringify(ZZZ.store.defaultAgent().skills)) cur.owned = true;
      else {
        const b = ZZZ.store.applyPreset(k, preset, cur);
        if (preset !== "unbuilt" && !(b.engine && b.engine.id)) { const e = ZZZ.pulls.defaultEngine(u, k); if (e) b.engine = Object.assign(e, { level: ZZZ.store.PRESETS[preset].engineLevel }); }
        u.agents[k] = b;
      }
    });
    const toggleIn = (arr, set, v) => set(arr.includes(v) ? arr.filter((x) => x !== v) : arr.concat(v));

    return html`<section>
      <div class="head">
        <div>
          <h2>Your agents</h2>
          <p class="mute">You own ${ownedKeys.length} of ${D.agents.length}. ${quick ? "Tap agents to mark them as owned; refine builds afterwards." : "Tap an agent to edit their build."}</p>
        </div>
        <div class="row">
          <${Check} checked=${quick} onChange=${setQuick}>Quick add</${Check}>
          ${quick && html`<label class="row mute">new agents start as
            <select value=${preset} onChange=${(e) => setPreset(e.currentTarget.value)} aria-label="Preset for newly added agents">
              ${Object.entries(ZZZ.store.PRESETS).map(([k, p]) => html`<option value=${k}>${p.label}</option>`)}
            </select></label>`}
        </div>
      </div>
      ${ownedKeys.length === 0 && html`<div class="note" style="margin-bottom:14px">
        <b>Start here.</b> Turn on Quick add (it's on), tap every agent you own, then open each one to set mindscape, skills, W-Engine and discs.
        Prefer to paste a list? Use <a href="#data">Data → Import</a>.
      </div>`}
      <div class="filters">
        <div class="row">
          <input type="search" placeholder="Search name or faction" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} aria-label="Search agents" style="flex:1;min-width:180px" />
          <${Seg} label="Show" value=${show} onChange=${setShow} options=${[["all", "All"], ["owned", "Owned"], ["missing", "Not owned"]]} />
          <select value=${sort} onChange=${(e) => setSort(e.currentTarget.value)} aria-label="Sort agents">
            ${SORTS.map(([v, l]) => html`<option value=${v}>Sort: ${l}</option>`)}
          </select>
        </div>
        <div class="chips" aria-label="Filter by attribute">
          ${Object.entries(D.elements).map(([k, e]) => html`<button type="button" class="chip el" style=${"--el:" + e.color} aria-pressed=${String(els.includes(k))} onClick=${() => toggleIn(els, setEls, k)}><${Pic} cat="elements" k=${k} size=${18} class="bd" />${e.name}</button>`)}
        </div>
        <div class="chips" aria-label="Filter by specialty">
          ${Object.entries(D.specialties).map(([k, s]) => html`<button type="button" class="chip" aria-pressed=${String(specs.includes(k))} onClick=${() => toggleIn(specs, setSpecs, k)}><${Pic} cat="specialties" k=${k} size=${18} class="bd" />${s.name}</button>`)}
        </div>
      </div>
      <div class="roster">
        ${list.map((a) => {
          const b = user.agents[a.key];
          const own = !!(b && b.owned);
          const f = factors[a.key];
          return html`<button type="button" key=${a.key} class=${cls("acard", !own && "un")} aria-pressed=${quick ? String(own) : undefined}
            onClick=${() => (quick ? toggleOwned(a.key) : app.openAgent(a.key))}>
            <${Avatar} k=${a.key} size=${48} off=${!own} />
            <span>
              <span class="nm">${a.name}</span>
              <span class="row" style="gap:4px;margin-top:3px"><${Tier} t=${D.agentMeta[a.key].t} /><${RankTag} r=${a.rarity} /><${ElTag} el=${a.element} variant=${a.elementVariant} compact=${true} /><${Pic} cat="specialties" k=${a.specialty} size=${20} class="bd" title=${specName(a.specialty)} alt=${specName(a.specialty)} /></span>
            </span>
            <span class="sub">
              ${own && f ? html`<b style="font-size:14px">M${b.m}</b><${Bar} v=${Math.min(1, f.B)} /><small>${Math.round(100 * f.B)}%</small>`
                : html`<small>${specName(a.specialty)} · ${statusText(a.key, user)}</small>`}
            </span>
          </button>`;
        })}
      </div>
      ${list.length === 0 && html`<div class="empty"><h3>No agents match</h3><p class="mute">Clear the search or filters.</p></div>`}
    </section>`;
  }

  // ---------------------------------------------------------------- editor

  function recTarget(a, b, maxed) {
    const sp = a.skillPriority || {};
    const skills = {};
    for (const s of ZZZ.SKILLS) {
      const want = maxed ? 12 : (sp.first || []).includes(s) ? 12 : (sp.second || []).includes(s) ? 10 : 8;
      skills[s] = Math.max(b.skills[s] || 1, want);
    }
    return {
      level: 60, skills, core: 6,
      engineLevel: b.engine && b.engine.id ? 60 : null,
      potential: maxed && a.kit && a.kit.potential && a.kit.potential.length ? 6 : null,
    };
  }

  function engineGroups(k, user) {
    const D = ZZZ.D;
    const a = agentOf(k);
    const inv = ZZZ.store.ownedEngines(user);
    const rows = D.engines.map((e) => ({ e, fit: ZZZ.build.engineFit(e.id, k).fit, own: inv.has(e.id) }));
    const rank = { S: 3, A: 2, B: 1 };
    const byFit = (x, y) => y.fit - x.fit || rank[y.e.rarity] - rank[x.e.rarity] || x.e.name.localeCompare(y.e.name);
    const sig = rows.filter((r) => r.e.id === a.signature);
    const owned = rows.filter((r) => r.own && r.e.id !== a.signature).sort(byFit);
    const same = rows.filter((r) => !r.own && r.e.id !== a.signature && r.e.specialty === a.specialty).sort(byFit);
    const other = rows.filter((r) => !r.own && r.e.id !== a.signature && r.e.specialty !== a.specialty).sort((x, y) => x.e.name.localeCompare(y.e.name));
    return [["Signature", sig], ["In your inventory", owned], [`Other ${specName(a.specialty)} W-Engines`, same], ["Other Specialties", other]].filter(([, r]) => r.length);
  }

  function discOptions(a, which) {
    const D = ZZZ.D;
    const rb = a.recBuild || {};
    const pairs = rb.pairs || [];
    const rec = new Set(which === "four" ? pairs.map((p) => p[0]).concat(rb.four ? [rb.four] : []) : pairs.map((p) => p[1]).concat([rb.two, rb.twoAlt].filter(Boolean)));
    const recList = [...rec].map((id) => D.discById[id]).filter(Boolean);
    const rest = D.discSets.filter((d) => !rec.has(d.id)).sort((x, y) => x.name.localeCompare(y.name));
    return { recList, rest };
  }

  function AgentEditor({ k, onClose }) {
    const app = useApp();
    const { user, update } = app;
    const D = ZZZ.D;
    const a = agentOf(k);
    const m = D.agentMeta[k];
    const b = ZZZ.store.getAgent(user, k);
    const closeRef = useRef(null);
    const [target, setTarget] = useState("rec");

    useEffect(() => {
      const prev = document.activeElement;
      closeRef.current && closeRef.current.focus();
      const onKey = (e) => { if (e.key === "Escape") onClose(); };
      document.addEventListener("keydown", onKey);
      document.body.style.overflow = "hidden";
      return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev && prev.focus && prev.focus(); };
    }, [k]);

    if (!a) return null;
    const set = (mut) => update((u) => { if (!u.agents[k]) u.agents[k] = ZZZ.store.defaultAgent(); mut(u.agents[k]); });
    const f = ZZZ.build.factor(k, b);
    const gaps = b.owned ? ZZZ.build.gaps(k, b) : [];
    const limited = ZZZ.isLimitedS(a);
    const sp = a.skillPriority || {};
    const rb = a.recBuild || {};
    const hasPot = !!(a.kit && a.kit.potential && a.kit.potential.length);
    const cost = ZZZ.costs.upgrade(k, b.owned ? b : Object.assign(ZZZ.store.defaultAgent(), { level: 1 }), recTarget(a, b.owned ? b : ZZZ.store.defaultAgent(), target === "max"));
    const av = ZZZ.pulls.availability(k);
    const ov = user.metaOverrides[k] || {};
    const setOv = (field, v) => update((u) => {
      const o = Object.assign({}, u.metaOverrides[k] || {});
      if (v === null || v === "") delete o[field]; else o[field] = v;
      if (Object.keys(o).length) u.metaOverrides[k] = o; else delete u.metaOverrides[k];
    });
    const disc = b.discs || {};
    const four = discOptions(a, "four"), two = discOptions(a, "two");
    const mains = (slot) => (D.validMains[slot] || []);
    const recMain = (slot) => (rb.mains && rb.mains[slot]) || [];
    const partners = Object.entries(m.syn || {}).sort((x, y) => y[1] - x[1]);

    return html`<div class="overlay" onClick=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="drawer" role="dialog" aria-modal="true" aria-label=${"Edit " + a.name}>
        <div class="ehead">
          <${Avatar} k=${k} size=${68} off=${!b.owned} />
          <div class="t">
            <h2>${a.name}</h2>
            <div class="row" style="gap:6px;margin-top:6px">
              <${Tier} t=${m.t} /><${AgentTags} k=${k} />
              ${(a.hitTypes || []).map((h) => html`<span class="tag" title="Hit type"><${Pic} cat="hit" k=${h} size=${18} />${h}</span>`)}
              ${a.faction && html`<span class="tag"><${Pic} cat="factions" k=${akey(a.faction)} size=${18} class="bd" />${a.faction}</span>`}
            </div>
          </div>
          <button type="button" class="btn" ref=${closeRef} onClick=${onClose}>Close</button>
        </div>

        <${MindscapeArt} k=${k} m=${b.owned ? b.m : 0} name=${a.name} />

        <div class="row" style="margin-bottom:14px;gap:14px">
          <${Check} checked=${b.owned} onChange=${(v) => (v && !user.agents[k]
            ? update((u) => { const nb = ZZZ.store.applyPreset(k, "built", null); const e = ZZZ.pulls.defaultEngine(u, k); if (e) nb.engine = e; u.agents[k] = nb; })
            : set((x) => (x.owned = v)))}>
            <b>I own ${a.name}</b>
          </${Check}>
          <span class="mute">${av.label}</span>
        </div>

        ${!b.owned ? html`<div class="note">Mark ${a.name} as owned to enter a build. Their kit and the cost of a full build are below.</div>`
        : html`<div class="grid2">
          <div class="fields">
            <div>
              <div class="mute" style="margin-bottom:6px"><b>Quick fill</b> (keeps mindscape and W-Engine)</div>
              <div class="row">${Object.entries(ZZZ.store.PRESETS).map(([pk, p]) => html`<button type="button" class="btn sm" onClick=${() => update((u) => (u.agents[k] = ZZZ.store.applyPreset(k, pk, u.agents[k])))}>${p.label}</button>`)}</div>
            </div>
            <div class="f"><span>Mindscape</span>
              <${Seg} label="Mindscape" value=${b.m} onChange=${(v) => set((x) => (x.m = v))} options=${[0, 1, 2, 3, 4, 5, 6].map((i) => [i, "M" + i])} />
              ${limited && user.settings.noLimitedDupes && html`<small>Limited S-Rank: you don't plan to pull dupes, so the app never suggests them. Set this only if you got one anyway.</small>`}
            </div>
            <div class="f"><span>Level</span><${Num} label="Level" value=${b.level} min=${1} max=${60} onChange=${(v) => set((x) => (x.level = v))} /></div>
            <div class="f">
              <span style="font-weight:600;color:var(--mute);font-size:14px">Skills (1–12, without Mindscape bonus levels)</span>
              ${ZZZ.SKILLS.map((s) => html`<div class="skillrow">
                <span class="sk"><${Pic} cat="skills" k=${s} size=${24} />${s === "chain" ? html`<${Pic} cat="skills" k="ultimate" size=${24} />` : ""}${ZZZ.SKILL_LABEL[s]} ${(sp.first || []).includes(s) ? html`<span class="tag" title="Level these first">key</span>` : (sp.second || []).includes(s) ? html`<small>next</small>` : ""}</span>
                <${Num} label=${ZZZ.SKILL_LABEL[s]} value=${b.skills[s] || 1} min=${1} max=${12} onChange=${(v) => set((x) => (x.skills[s] = v))} />
              </div>`)}
            </div>
            <div class="f"><span class="sk"><${Pic} cat="skills" k="core" size=${24} />Core Skill</span>
              <${Seg} label="Core Skill" value=${b.core} onChange=${(v) => set((x) => (x.core = v))}
                options=${ZZZ.CORE_LETTERS.map((l, i) => [i, l === "0" ? "–" : picsOn(app) && assetSrc("core", l) ? html`<${Pic} cat="core" k=${l} size=${24} alt=${l} />` : l])} />
            </div>
            ${hasPot && html`<div class="f"><span>Potential Awakening</span>
              <${Seg} label="Potential" value=${b.potential || 0} onChange=${(v) => set((x) => (x.potential = v))} options=${[0, 1, 2, 3, 4, 5, 6].map((i) => [i, String(i)])} />
            </div>`}
          </div>

          <div class="fields">
            <label class="f"><span>W-Engine</span>
              <${WithPic} src=${b.engine && b.engine.id && assetSrc("engines", b.engine.id)} size=${44}>
              <select value=${b.engine && b.engine.id ? String(b.engine.id) : ""} onChange=${(e) => set((x) => (x.engine = Object.assign({}, x.engine, { id: e.currentTarget.value ? Number(e.currentTarget.value) : null })))}>
                <option value="">None</option>
                ${engineGroups(k, user).map(([label, rows]) => html`<optgroup label=${label}>
                  ${rows.map((r) => html`<option value=${String(r.e.id)}>${r.e.name} (${r.e.rarity}) · fit ${pct(r.fit)}${r.own ? " · owned" : ""}</option>`)}
                </optgroup>`)}
              </select></${WithPic}>
              ${f && html`<small>${f.engine.why}</small>`}
            </label>
            ${b.engine && b.engine.id ? html`<div class="pair">
              <div class="f"><span>W-Engine level</span><${Num} label="W-Engine level" value=${b.engine.level || 60} min=${1} max=${60} onChange=${(v) => set((x) => (x.engine.level = v))} /></div>
              <div class="f"><span>Refinement (phase)</span><${Seg} label="Refinement" value=${b.engine.phase || 1} onChange=${(v) => set((x) => (x.engine.phase = v))} options=${[1, 2, 3, 4, 5].map((i) => [i, String(i)])} /></div>
            </div>` : ""}
            <div class="pair">
              <label class="f"><span>4-piece set</span>
                <${WithPic} src=${disc.four && assetSrc("discs", disc.four)} size=${36}>
                <select value=${disc.four ? String(disc.four) : ""} onChange=${(e) => set((x) => (x.discs.four = e.currentTarget.value ? Number(e.currentTarget.value) : null))}>
                  <option value="">None / mixed</option>
                  ${four.recList.length ? html`<optgroup label="Recommended">${four.recList.map((d) => html`<option value=${String(d.id)}>★ ${d.name}</option>`)}</optgroup>` : ""}
                  <optgroup label="All sets">${four.rest.map((d) => html`<option value=${String(d.id)}>${d.name}</option>`)}</optgroup>
                </select></${WithPic}>
              </label>
              <label class="f"><span>2-piece set</span>
                <${WithPic} src=${disc.two && assetSrc("discs", disc.two)} size=${36}>
                <select value=${disc.two ? String(disc.two) : ""} onChange=${(e) => set((x) => (x.discs.two = e.currentTarget.value ? Number(e.currentTarget.value) : null))}>
                  <option value="">None / mixed</option>
                  ${two.recList.length ? html`<optgroup label="Recommended">${two.recList.map((d) => html`<option value=${String(d.id)}>★ ${d.name}</option>`)}</optgroup>` : ""}
                  <optgroup label="All sets">${two.rest.map((d) => html`<option value=${String(d.id)}>${d.name}</option>`)}</optgroup>
                </select></${WithPic}>
              </label>
            </div>
            <div class="f"><span>Discs by slot</span>
              <${DiscSlots} discs=${disc} />
              <small>Slots 1–4 show the 4-piece set and 5–6 the 2-piece set; in the game any slots can hold either.</small>
            </div>
            <div class="pair">
              ${[4, 5, 6].map((slot) => html`<label class="f"><span class="sk">Disc ${slot} main stat${disc["m" + slot] ? html` <${StatIcon} s=${disc["m" + slot]} size=${16} />` : ""}</span>
                <select value=${disc["m" + slot] || ""} onChange=${(e) => set((x) => (x.discs["m" + slot] = e.currentTarget.value || null))}>
                  <option value="">Not set</option>
                  ${mains(slot).map((st) => html`<option value=${st}>${recMain(slot).includes(st) ? "★ " : ""}${statLabel(st)}</option>`)}
                </select>
              </label>`)}
            </div>
            <div class="pair">
              <div class="f"><span>Disc level</span><${Num} label="Disc level" value=${disc.level == null ? 15 : disc.level} min=${0} max=${15} onChange=${(v) => set((x) => (x.discs.level = v))} /></div>
              <div class="f"><span>Disc rarity</span><${Seg} label="Disc rarity" value=${disc.rarity || "S"} onChange=${(v) => set((x) => (x.discs.rarity = v))} options=${[["S", "S"], ["A", "A"], ["B", "B"]]} /></div>
            </div>
            <div class="f"><span>Substat quality</span>
              <${Seg} label="Substat quality" value=${disc.subs || 3} onChange=${(v) => set((x) => (x.discs.subs = v))}
                options=${[[1, "Poor"], [2, "Okay"], [3, "Good"], [4, "Great"], [5, "Godly"]]} />
              ${rb.subs && rb.subs.length ? html`<small>Wanted substats: ${rb.subs.map((st) => html`<span class="st"><${StatIcon} s=${st} size=${14} />${statLabel(st)}</span>`)}</small>` : ""}
            </div>
          </div>
        </div>`}

        ${b.owned && f && html`<div class="grid2" style="margin-top:18px">
          <div class="card">
            <div class="head" style="margin-bottom:6px"><h3>Build score</h3><span class="big">${Math.round(100 * f.B)}%</span></div>
            <div class="parts">
              ${[["Level", f.parts.level], ["Skills", f.parts.skills], ["Core", f.parts.core], ["W-Engine", f.parts.engine], ["Discs", f.parts.discs]].map(([l, v]) => html`<div class="p"><span>${l}</span><${Bar} v=${Math.min(1, v)} /><small>${Math.round(100 * v)}%</small></div>`)}
            </div>
            ${(f.msPct > 0 || f.potPct > 0) && html`<p class="mute">${f.msPct > 0 ? `Mindscape bonus +${Math.round(f.msPct)}%` : ""}${f.msPct > 0 && f.potPct > 0 ? " · " : ""}${f.potPct > 0 ? `Potential +${Math.round(f.potPct)}%` : ""}</p>`}
            ${gaps.length ? html`<p style="margin-top:10px"><b>Biggest gaps</b></p><ul style="margin:4px 0 0;padding-left:20px">${gaps.slice(0, 5).map((g) => html`<li>${g.text}</li>`)}</ul>` : html`<p class="ok" style="margin-top:8px">Fully built.</p>`}
          </div>
          <div class="card">
            <div class="head" style="margin-bottom:6px"><h3>Cost to finish</h3>
              <${Seg} label="Target" value=${target} onChange=${setTarget} options=${[["rec", "Recommended", "Level 60, key skills 12, next 10, others 8, Core F"], ["max", "Everything", "All skills 12, Core F" + (hasPot ? ", Potential 6" : "")]]} />
            </div>
            <${CostTable} cost=${cost} />
          </div>
        </div>`}

        ${!b.owned && html`<div class="card" style="margin-top:14px">
          <h3>Full build cost (Lv 1 → 60, ${target === "max" ? "all skills 12" : "recommended skills"}, Core F)</h3>
          <div style="margin:8px 0"><${Seg} label="Target" value=${target} onChange=${setTarget} options=${[["rec", "Recommended"], ["max", "Everything"]]} /></div>
          <${CostTable} cost=${cost} />
        </div>`}

        <details open=${!b.owned}>
          <summary>Role, partners and kit</summary>
          <div class="kit">
            ${m.note && html`<p><b>Role:</b> ${m.note}</p>`}
            ${partners.length ? html`<p><b>Works especially well with:</b> ${partners.map(([pk, v], i) => html`${i ? ", " : ""}<a href="#roster" onClick=${(e) => { e.preventDefault(); app.openAgent(pk); }}>${ZZZ.agentName(pk)}</a>`)}</p>` : ""}
            ${a.kit && a.kit.additional && a.kit.additional.title && html`<p><b>Additional Ability — ${a.kit.additional.title}:</b> ${a.kit.additional.desc}</p>`}
            ${a.kit && a.kit.core && a.kit.core.title && html`<p><b>Core Passive — ${a.kit.core.title}:</b> ${String(a.kit.core.desc || "").replace(/ {2,}/g, " ")}</p>`}
            ${a.kit && (a.kit.strategy || []).length ? html`<p><b>Playstyle:</b> ${a.kit.strategy.join("; ")}</p>` : ""}
            ${(a.kit && a.kit.mindscapes || []).map((ms, i) => html`<p class=${b.owned && b.m > i ? "" : "mute"}><b>M${i + 1} ${ms.title}:</b> ${String(ms.desc || "").replace(/ {2,}/g, " ")}</p>`)}
            ${hasPot ? (() => {
              const withDesc = a.kit.potential.map((p, i) => Object.assign({ lv: i + 1 }, p)).filter((p) => p.desc);
              const cur = withDesc.filter((p) => p.lv <= (b.potential || 0)).pop();
              const max = withDesc[withDesc.length - 1];
              return html`${cur && cur !== max ? html`<p><b>Your Potential (${cur.lv}) — ${cur.title.replace(/^Potential Awakening: /, "")}:</b> ${cur.desc}</p>` : ""}
                ${max ? html`<p class=${(b.potential || 0) >= max.lv ? "" : "mute"}><b>Potential ${max.lv} — ${max.title.replace(/^Potential Awakening: /, "")}:</b> ${max.desc}</p>` : ""}`;
            })() : ""}
          </div>
        </details>

        <details>
          <summary>My rating for ${a.name} (optional)</summary>
          <p class="mute">The app ranks teams with curated ratings (0–100). If you disagree, change them here; they only affect your own results. Blank = default.</p>
          <div class="pair" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">
            <label class="f"><span>Meta tier</span>
              <select value=${ov.t || ""} onChange=${(e) => setOv("t", e.currentTarget.value || null)}>
                <option value="">Default (${(ZZZ.D.meta.agents[k] || {}).t || m.t})</option>
                ${["S+", "S", "A", "B", "C"].map((t) => html`<option value=${t}>${t}</option>`)}
              </select></label>
            ${[["dps", "Main damage"], ["sub", "Off-field damage"], ["stun", "Stun"], ["sus", "Survivability"]].map(([fk, lbl]) => html`<div class="f"><span>${lbl} (${ov[fk] != null ? "yours" : "default " + (m[fk] || 0)})</span>
              <${Num} label=${lbl} value=${ov[fk] != null ? ov[fk] : m[fk] || 0} min=${0} max=${100} step=${2} onChange=${(v) => setOv(fk, v)} /></div>`)}
          </div>
          ${Object.keys(ov).length ? html`<button type="button" class="btn sm" style="margin-top:8px" onClick=${() => update((u) => delete u.metaOverrides[k])}>Reset to default ratings</button>` : ""}
        </details>

        ${b.owned && html`<label class="f" style="margin-top:10px"><span>Notes</span>
          <textarea style="min-height:70px;font-family:inherit;font-size:16px" value=${b.note || ""} onInput=${(e) => set((x) => (x.note = e.currentTarget.value.slice(0, 500)))}></textarea></label>`}
      </div>
    </div>`;
  }

  Object.assign(ZUI, { RosterTab, AgentEditor, recTarget });
})();
