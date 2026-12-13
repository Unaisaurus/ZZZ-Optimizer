/*
 * Data: settings (personal pull rules), backup / import, custom agents for patches the data
 * file doesn't know yet, a demo roster, and notes on how the scores work and where data comes from.
 */
(function () {
  "use strict";
  const { html, useState, useRef } = htmPreact;
  const ZUI = window.ZUI;
  const { useApp, Num, Seg, Check, Pic, copyText, assetSrc, akey, matSrc } = ZUI;

  /** What the built-in pictures cover (tools/import-images.py writes the same list to assets/MISSING.md). */
  function pictureCoverage() {
    const D = ZZZ.D, T = D.costs;
    const agents = D.agents.filter((a) => !a.custom);
    const rows = [];
    const add = (label, names, has) => { const uniq = [...new Set(names)]; rows.push({ label, total: uniq.length, missing: uniq.filter((n) => !has(n)) }); };
    add("Agent portraits", agents.map((a) => a.name), (n) => assetSrc("agents", agents.find((a) => a.name === n).key));
    add("W-Engines", D.engines.map((e) => e.name), (n) => assetSrc("engines", D.engines.find((e) => e.name === n).id));
    add("Drive Disc sets", D.discSets.map((d) => d.name), (n) => assetSrc("discs", D.discSets.find((d) => d.name === n).id));
    add("Bangboo", D.bangboo.map((b) => b.name), (n) => assetSrc("bangboo", D.bangboo.find((b) => b.name === n).id));
    add("Factions", agents.map((a) => a.faction).filter(Boolean), (n) => assetSrc("factions", akey(n)));
    // every material a cost table can show, with the agents that need the agent-specific ones
    const who = new Map();
    const need = (name, agent) => { if (!name) return; if (!who.has(name)) who.set(name, []); if (agent) who.get(name).push(agent); };
    ["Dennies", "Hamster Cage Pass", "Polychrome", "Master Tape", "Encrypted Master Tape"].forEach((n) => need(n));
    Object.values(T.expItems || {}).forEach((list) => list.forEach(([n]) => need(n)));
    [T.chipNames, T.sealNames, T.componentNames].forEach((g) => Object.values(g || {}).forEach((names) => names.forEach((n) => need(n))));
    agents.forEach((a) => a.mats && ["expert", "boss", "potential"].forEach((f) => need(a.mats[f], a.name)));
    const mats = { label: "Materials and currencies", total: who.size, missing: [] };
    for (const [n, list] of who) if (!matSrc(n)) mats.missing.push(n + (list.length ? ` (${list.join(", ")})` : ""));
    rows.push(mats);
    const isBoss = (e) => e.tier === "boss" || (e.tags || []).includes("Boss");
    add("Boss portraits", D.enemies.filter(isBoss).map((e) => e.name), (n) => assetSrc("bosses", akey(n)));
    add("Other enemy portraits", D.enemies.filter((e) => !isBoss(e)).map((e) => e.name), (n) => assetSrc("bosses", akey(n)));
    // Mindscape Cinema art: all three pictures (M0, M3, M6); Pyrois has a set for each Proxy
    const MS = (window.ZZZ_ASSETS && window.ZZZ_ASSETS.mindscape) || {};
    const all3 = (s) => !!s && ["0", "3", "6"].every((x) => s[x]);
    const hasArt = (e) => !!e && (all3(e) || (Object.keys(e).length > 0 && Object.values(e).every((v) => typeof v === "object" && all3(v))));
    add("Mindscape Cinema art", agents.map((a) => a.name), (n) => hasArt(MS[agents.find((a) => a.name === n).key]));
    return rows;
  }

  function PictureReport() {
    const rows = pictureCoverage();
    return html`<div class="picrep">
      <p class="mute">The built-in pictures come from your "ZZZ Useful pngs" folder, made small (WebP) so the app stays fast.
        To add or replace some, put the files in that folder (same names as the others), download it, and run${" "}
        <code>python3 tools/import-images.py "path/to/ZZZ Useful pngs"</code>${" "}in the app folder. It rebuilds the pictures
        and writes this list to <code>assets/MISSING.md</code>. Materials without a picture show the game's "?" icon;
        anything else without one just shows its name.</p>
      <table class="cost"><tbody>${rows.map((r) => html`<tr><td>${r.label}</td><td class="n">${r.total - r.missing.length} / ${r.total}</td></tr>`)}</tbody></table>
      ${rows.filter((r) => r.missing.length).map((r) => html`<p><b>Missing ${r.label.toLowerCase()} (${r.missing.length}):</b> ${r.missing.join(", ")}</p>`)}
      <p>Each agent's Mindscape Cinema art shows at the top of their editor, for the Mindscape you set (the picture changes at M3 and M6; the buttons on it preview the others).
        Enemy portraits sit on the game's card for their class: Notorious Hunt, Boss (Expert Challenge bosses included) or Elite.</p>
      <p><b>Not used yet:</b> agent splash arts and skins, W-Engine splash arts (the app has no full-size art view), enemy type icons, key icons and the web font.</p>
    </div>`;
  }

  const CUSTOM_TEMPLATE = [{
    key: "new-agent", name: "New Agent", rarity: "S", element: "fire", specialty: "attack", faction: "", banner: "limited",
    kit: { additional: { title: "", desc: "", rule: { text: "When another character in your squad is a Stun or Support character", specialties: ["stun", "support"], sameAttribute: false, sameFaction: false, defensiveAssist: false } } },
    skillPriority: { first: ["basic", "special"], second: ["chain"], third: ["dodge", "assist"] },
    meta: { t: "S", dps: 85, field: "on", aoe: 0.5, note: "Ratings: dps/sub/stun 0-100, buf [crit, anomaly, sheer, sharp] for supports" },
  }];

  /** A plausible mid-game account, for trying the app out. */
  function demoUser() {
    const u = ZZZ.store.blank();
    const pick = {
      built: ["miyabi", "yanagi", "lycaon", "astra-yao", "ellen", "soukaku", "qingyi", "zhu-yuan", "nicole", "anby", "jane", "seth", "caesar", "burnice", "lighter",
        "yixuan", "ju-fufu", "pan-yinhu", "trigger", "vivian", "pulchra", "lucy", "piper", "rina", "grace", "koleda", "ben", "billy", "nekomata", "soldier-11", "corin", "anton"],
      partial: ["evelyn", "pyrois", "manato"],
    };
    const m = { anby: 6, nicole: 6, ben: 4, soukaku: 5, lucy: 6, piper: 3, seth: 3, billy: 6, corin: 4, anton: 3, pulchra: 2, "pan-yinhu": 2, koleda: 1, grace: 1, rina: 1 };
    for (const [preset, keys] of Object.entries(pick))
      for (const k of keys) if (ZZZ.D.agentByKey[k]) { const b = ZZZ.store.applyPreset(k, preset, null); b.m = m[k] || 0; u.agents[k] = b; }
    const sig = (k) => { const a = ZZZ.D.agentByKey[k]; if (a && a.signature && u.agents[k]) u.agents[k].engine = { id: a.signature, level: 60, phase: 1 }; };
    ["miyabi", "astra-yao", "yixuan"].forEach(sig);
    for (const k of Object.keys(u.agents)) if (!u.agents[k].engine.id) { const e = ZZZ.pulls.defaultEngine(u, k); if (e) u.agents[k].engine = e; }
    u.settings = Object.assign(u.settings, { noLimitedDupes: true, sigEngines: "low" });
    return u;
  }

  function DataTab() {
    const app = useApp();
    const { user, update, replaceUser, toast } = app;
    const s = user.settings;
    const setS = (k, v) => update((u) => (u.settings[k] = v));
    const exportRef = useRef(null);
    const [imp, setImp] = useState("");
    const [msg, setMsg] = useState(null);
    const [customTxt, setCustomTxt] = useState(() => JSON.stringify(user.customAgents.length ? user.customAgents : CUSTOM_TEMPLATE, null, 2));
    const [customMsg, setCustomMsg] = useState(null);
    const [confirmReset, setConfirmReset] = useState(false);
    const [picsOpen, setPicsOpen] = useState(false);
    const exportTxt = ZZZ.store.exportJSON(user);
    const meta = ZZZ.D.game.meta;

    const doImport = (mode) => {
      try {
        const { user: got, warnings } = ZZZ.store.importJSON(imp);
        const nAgents = Object.values(got.agents).filter((a) => a.owned).length;
        if (mode === "replace") {
          if (!imp.includes('"settings"')) got.settings = Object.assign({}, user.settings);
          replaceUser(got);
        } else {
          update((u) => {
            Object.assign(u.agents, got.agents);
            Object.assign(u.engines, got.engines);
            Object.assign(u.bangboo, got.bangboo);
          });
        }
        setMsg({ ok: true, text: `Imported ${nAgents} owned agent${nAgents === 1 ? "" : "s"}.`, warnings });
      } catch (e) {
        setMsg({ ok: false, text: e.message, warnings: [] });
      }
    };
    const onFile = (e) => {
      const f = e.currentTarget.files && e.currentTarget.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => setImp(String(r.result || ""));
      r.readAsText(f);
    };
    const download = async () => {
      const r = await ZUI.saveFile("zzz-roster-" + new Date().toISOString().slice(0, 10) + ".json", exportTxt);
      if (r === "failed") toast("Download isn't available here; use Copy instead.");
      else if (r === "busy") toast("A save prompt is already open.");
    };
    const applyCustom = () => {
      try {
        const arr = JSON.parse(customTxt);
        if (!Array.isArray(arr)) throw new Error("Expected a list: [ { ... } ]");
        const bad = arr.find((c) => !c || typeof c.key !== "string" || !c.name || !ZZZ.D.elements[c.element] || !ZZZ.D.specialties[c.specialty]);
        if (bad) throw new Error("Each agent needs key, name, a valid element (" + Object.keys(ZZZ.D.elements).join(", ") + ") and specialty (" + Object.keys(ZZZ.D.specialties).join(", ") + ").");
        const clash = arr.find((c) => ZZZ.D.game.agents.some((a) => a.key === c.key));
        if (clash) throw new Error(`"${clash.key}" already exists in the data file; use another key or edit its ratings in the agent editor.`);
        update((u) => (u.customAgents = arr));
        setCustomMsg({ ok: true, text: `Saved ${arr.length} custom agent${arr.length === 1 ? "" : "s"}. They appear in the Roster.` });
      } catch (e) { setCustomMsg({ ok: false, text: e.message }); }
    };

    return html`<section>
      <h2>Settings and data</h2>

      <div class="grid2" style="margin-top:16px;align-items:start">
        <div class="card fields">
          <h3>Your pull rules</h3>
          <${Check} checked=${s.noLimitedDupes} onChange=${(v) => setS("noLimitedDupes", v)}>
            <span><b>I don't pull for limited S-Rank dupes.</b> <span class="mute">You can still enter mindscapes you got anyway; they're never suggested.</span></span>
          </${Check}>
          <div class="f"><span>Signature W-Engines</span>
            <${Seg} label="Signature W-Engines" value=${s.sigEngines} onChange=${(v) => setS("sigEngines", v)}
              options=${[["never", "Never suggest"], ["low", "Low priority"], ["normal", "Normal"]]} />
            <small>Low priority lists them separately, only for spare Encrypted Master Tapes.</small>
          </div>
          <div class="f"><span>Assume a newly pulled agent will be</span>
            <${Seg} label="Assumed build" value=${s.assumeBuild} onChange=${(v) => setS("assumeBuild", v)} options=${[["partial", "Half-built"], ["built", "Built"], ["maxed", "Maxed"]]} />
          </div>
          <div class="f"><span>Teams in your line-up</span>
            <${Num} label="Teams in your line-up" value=${s.lineup || 3} min=${1} max=${5} onChange=${(v) => setS("lineup", v)} />
            <small>Used by Teams, Invest and Pulls (3 fits Deadly Assault; Shiyu Defense uses 2).</small>
          </div>
          <${Check} checked=${s.hideUnreleased} onChange=${(v) => setS("hideUnreleased", v)}>Hide agents that aren't released yet</${Check}>
        </div>

        <div class="card fields">
          <h3>Display</h3>
          <div class="f"><span>Theme</span>
            <${Seg} label="Theme" value=${s.theme || "auto"} onChange=${(v) => setS("theme", v)} options=${[["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]]} />
          </div>
          <div class="f"><span>Pictures</span>
            <${Seg} label="Pictures" value=${s.imageMode} onChange=${(v) => setS("imageMode", v)}
              options=${[["bundled", "Built-in"], ["online", "Online portraits"], ["local", "My own portraits"], ["off", "Off"]]} />
            <small>${s.imageMode === "off" ? "No pictures: agents show initials and everything else just its name."
              : s.imageMode === "online" ? (ZUI.platform.inArtifact ? "Online portraits can't load inside claude.ai, so initials are shown here. Icons still use the built-in set."
                : "Agent portraits load from enka.network (initials where they can't). Icons still use the built-in set.")
              : s.imageMode === "local" ? "Agent portraits come from files in the app folder (pattern below). Icons still use the built-in set."
              : "Pictures that come with the app (from your Drive folder). They work everywhere, claude.ai included."}</small>
          </div>
          ${s.imageMode === "local" && html`<label class="f"><span>File name pattern</span>
            <input type="text" value=${s.localImagePattern} onChange=${(e) => setS("localImagePattern", e.currentTarget.value)} />
            <small>Relative to the app folder. Placeholders: {name} (e.g. Miyabi), {fullName}, {key}, {id}. Example: assets/agents/{name}.png</small>
          </label>`}
        </div>
      </div>

      <div class="grid2" style="margin-top:18px;align-items:start">
        <div class="card fields">
          <h3>Back up</h3>
          <p class="mute">Your data is saved in this browser only${app.saveOk ? "" : html` <b class="warn">(saving is blocked here, so copy a backup)</b>`}. Keep a copy, or move it to another device.</p>
          <textarea ref=${exportRef} readonly value=${exportTxt} aria-label="Your data as JSON"></textarea>
          <div class="row">
            <button type="button" class="btn pri" onClick=${async () => toast((await copyText(exportTxt, exportRef.current)) ? "Copied" : "Select the text and copy it")}>Copy</button>
            <button type="button" class="btn" onClick=${download}>Download file</button>
          </div>
        </div>
        <div class="card fields">
          <h3>Import</h3>
          <p class="mute">Paste a backup, or a simple list like the example below (names work for agents, W-Engines, disc sets and stats).</p>
          <textarea value=${imp} onInput=${(e) => setImp(e.currentTarget.value)} aria-label="JSON to import"
            placeholder=${'{"agents": [\n  {"name": "Miyabi", "m": 0, "level": 60, "skills": [12, 8, 8, 11, 12], "core": "F",\n   "engine": {"name": "Hailstorm Shrine", "level": 60, "phase": 1},\n   "discs": {"four": "Branch & Blade Song", "two": "Woodpecker Electro", "m4": "CRIT Rate", "m5": "Ice DMG%", "m6": "ATK%", "level": 15, "subs": 4}}\n]}'}></textarea>
          <div class="row">
            <input type="file" accept=".json,application/json,text/plain" onChange=${onFile} aria-label="Import from a file" />
          </div>
          <div class="row">
            <button type="button" class="btn pri" disabled=${!imp.trim()} onClick=${() => doImport("merge")}>Import agents (keep the rest)</button>
            <button type="button" class="btn" disabled=${!imp.trim()} onClick=${() => doImport("replace")}>Replace everything</button>
          </div>
          ${msg && html`<div class=${msg.ok ? "ok" : "warn"} role="status">${msg.text}${msg.warnings.length ? html`<ul>${msg.warnings.map((w) => html`<li>${w}</li>`)}</ul>` : ""}</div>`}
          <small>Skills in a list are: Basic, Dodge, Assist, Special, Chain. Substat quality "subs" is 1–5 (Poor → Godly).</small>
        </div>
      </div>

      <details style="margin-top:18px" onToggle=${(e) => setPicsOpen(e.currentTarget.open)}>
        <summary>Pictures: what's included and what's missing</summary>
        ${picsOpen && html`<${PictureReport} />`}
      </details>

      <details>
        <summary>Custom agents (for a new patch before the data file is updated)</summary>
        <p class="mute">Add agents the data file doesn't have yet. The proper fix is updating <code>data/game-data.js</code> (see the README); this is the quick in-app way.</p>
        <textarea style="min-height:260px" value=${customTxt} onInput=${(e) => setCustomTxt(e.currentTarget.value)} aria-label="Custom agents JSON"></textarea>
        <div class="row" style="margin-top:8px">
          <button type="button" class="btn pri" onClick=${applyCustom}>Save custom agents</button>
          ${user.customAgents.length ? html`<button type="button" class="btn" onClick=${() => { update((u) => (u.customAgents = [])); setCustomTxt(JSON.stringify(CUSTOM_TEMPLATE, null, 2)); setCustomMsg({ ok: true, text: "Removed custom agents." }); }}>Remove all</button>` : ""}
        </div>
        ${customMsg && html`<p class=${customMsg.ok ? "ok" : "warn"} role="status">${customMsg.text}</p>`}
      </details>

      <details>
        <summary>How the scores work</summary>
        <div class="kit">
          <p><b>Build score</b> (per agent) combines level, skills (key skills weigh more), Core Skill, W-Engine fit and level/refinement, and Drive Discs (set, main stats, level, substats, rarity). 100% ≈ fully built at M0 with a signature-level engine.</p>
          <p><b>Team score</b> picks the best damage dealer of the three and multiplies their output by what the team gives them: buffs, Daze/Stun, synergy pairs, survivability, Additional Ability conditions, off-field damage, and a penalty for two on-field carries. It's relative to that carry's best possible team, so 100 ≈ a fully built top team.</p>
          <p><b>Ratings</b> (each agent's damage, support, stun values, synergies and tier) are curated from current guides for patch ${meta.gameVersion}; you can override them per agent in the editor. It's a ranking heuristic, not a damage simulator.</p>
          <p><b>Line-up value</b> (Invest, Pulls) = the sum of your best non-overlapping teams. An upgrade's value is how much it raises that, plus 30% of how much it raises that agent's own best team.</p>
          <p><b>Costs</b> come from the game's tables: EXP, promotions, skills (incl. Hamster Cage Passes), Core Skill materials and W-Engine levels.</p>
        </div>
      </details>

      <details>
        <summary>Data version and sources</summary>
        <div class="kit">
          <p>Game data: version ${meta.gameVersion} "${meta.patchTitle}", generated ${meta.generatedAt}. Ratings and teams: ${ZZZ.D.meta.version}.</p>
          <ul>${Object.entries(meta.sources).map(([k, v]) => html`<li>${k}: ${v}</li>`)}</ul>
          <p class="mute">Not affiliated with HoYoverse. Game names and images belong to their owners. Uses Preact (MIT) and htm (Apache-2.0); licenses in vendor/.</p>
        </div>
      </details>

      <div class="card" style="margin-top:18px">
        <h3>Start over</h3>
        <div class="row" style="margin-top:8px">
          <button type="button" class="btn" onClick=${() => { replaceUser(demoUser()); toast("Loaded a demo roster"); location.hash = "#teams"; }}>Load demo roster</button>
          ${!confirmReset ? html`<button type="button" class="btn" onClick=${() => setConfirmReset(true)}>Delete all my data…</button>`
          : html`<button type="button" class="btn pri" onClick=${() => { replaceUser(ZZZ.store.blank()); setConfirmReset(false); toast("All data deleted"); }}>Yes, delete everything</button>
              <button type="button" class="btn ghost" onClick=${() => setConfirmReset(false)}>Cancel</button>`}
        </div>
        <p class="mute">Both replace your current data; copy a backup first.</p>
      </div>
    </section>`;
  }

  Object.assign(ZUI, { DataTab, demoUser });
})();
