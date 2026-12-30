// App shell: hash routing, chain switch, refresh loop, detail drawer, "my votes" and alerts settings.
(function (root) {
  "use strict";
  const F = root.TG_FMT, G = root.TG_GOV, D = root.TG_DATA, V = root.TG_VIEWS, CFG = root.TG_CONFIG, MD = root.TG_MD;
  const esc = F.esc;
  // Tab registry: add a tab by adding an entry here, a nav link and a <section class="tab">.
  const TABS = {
    overview: { render: (c) => V.overviewChain(c) },
    proposals: { render: (c) => V.proposalsChain(c) },
    validators: { render: (c) => V.validatorsChain(c) },
    history: { render: (c) => V.historyChain(c) },
    constitution: { render: null },
    myvotes: { render: null },
    alerts: { render: null }
  };
  const state = { tab: "overview", chain: "both", loaded: false };
  try { const s = localStorage.getItem("tg_chain"); if (s) state.chain = s; } catch (e) {}
  try { const t = localStorage.getItem("tg_tab"); if (t && TABS[t]) state.tab = t; } catch (e) {}

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  function chainKeys() { return state.chain === "both" ? ["luna", "lunc"] : [state.chain]; }

  function parseHash() {
    const h = (location.hash || "").replace(/^#/, "");
    const parts = h.split("/").filter(Boolean);
    let open = null;
    if (parts[0] === "proposal" && parts[1] && parts[2]) { open = { chain: parts[1], id: Number(parts[2]) }; }
    else if (parts[0] && TABS[parts[0]]) { state.tab = parts[0]; if (parts[1] && ["both", "luna", "lunc"].includes(parts[1])) state.chain = parts[1]; }
    else if (parts[0]) {
      // old-style anchors: find element
      const el = document.getElementById(parts[0]);
      if (el) el.scrollIntoView();
    }
    return open;
  }

  function render() {
    if (!state.loaded) return;
    $$(".tab").forEach((s) => { s.hidden = s.dataset.tab !== state.tab; });
    $$(".tabbar a[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === state.tab));
    $$("#chainSwitch button").forEach((b) => { const on = b.dataset.chain === state.chain; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    const keys = chainKeys();
    const sec = $("#tab-" + state.tab);
    const def = TABS[state.tab];
    if (def.render) {
      sec.innerHTML = '<div class="chain-grid' + (keys.length > 1 ? " two" : "") + '">' + keys.map((k) => def.render(D.chains[k])).join("") + "</div>";
    } else if (state.tab === "myvotes") {
      sec.innerHTML = renderMyVotes();
    } else if (state.tab === "alerts") {
      sec.innerHTML = renderAlerts();
    } else if (state.tab === "constitution") {
      sec.innerHTML = root.TG_CONST.render(keys);
    }
    renderStatus();
    document.dispatchEvent(new CustomEvent("tg-tab"));
  }

  function chainHealth(c) {
    if (c.live.ok) return "live";
    if (c.snapshot) return "snapshot";
    return "none";
  }

  function renderStatus() {
    const cs = Object.values(D.chains);
    const liveOk = cs.filter((c) => c.live.ok).length;
    const anyData = cs.some((c) => c.proposals.length);
    const el = $("#topStatus");
    const txt = $("#topStatusText");
    el.classList.remove("stale", "err");
    const lastLive = cs.map((c) => c.live.at).filter(Boolean).sort().pop();
    if (liveOk === cs.length) txt.textContent = "Live · " + F.utc(lastLive);
    else if (liveOk > 0) { el.classList.add("stale"); txt.textContent = "Partly live · " + F.utc(lastLive); }
    else if (anyData) { el.classList.add("stale"); txt.textContent = "Snapshot · " + F.utc(cs.map((c) => c.snapshotAt).filter(Boolean).sort().pop()); }
    else { el.classList.add("err"); txt.textContent = "No data"; }

    const banner = $("#banner");
    const problems = cs.filter((c) => c.live.ok === false);
    if (problems.length && anyData) {
      banner.hidden = false;
      banner.className = "banner";
      banner.textContent = "Live chain queries failed for " + problems.map((c) => c.cfg.label).join(" and ") + ". Showing the latest hourly snapshot" + (problems[0].snapshotAt ? " from " + F.utc(problems[0].snapshotAt) : "") + ". Retrying every minute.";
    } else if (!anyData && problems.length) {
      banner.hidden = false; banner.className = "banner err";
      banner.textContent = "Could not load governance data from the chain or the snapshot. Retrying every minute.";
    } else banner.hidden = true;

    $("#footerSources").innerHTML = "Sources: " + cs.map((c) => esc(c.cfg.label) + " " + esc((c.live.lcd || c.cfg.lcds[0]).replace("https://", "")) + (c.live.ok ? " (live)" : " (snapshot)")).join(" · ") + " · snapshots hourly via GitHub Actions · prices CoinGecko";
    const snapAt = cs.map((c) => c.snapshotAt).filter(Boolean).sort().pop();
    $("#footerUpdated").textContent = "Last updated " + F.utc(lastLive || snapAt, { seconds: true }) + (snapAt ? " · snapshot " + F.utc(snapAt) : "");
  }

  // ---------- Drawer ----------
  let drawerOpen = null;
  async function openDrawer(chain, id, push) {
    const c = D.chains[chain];
    if (!c) return;
    drawerOpen = { chain, id };
    $("#drawer").hidden = false;
    $("#drawerBackdrop").hidden = false;
    document.body.style.overflow = "hidden";
    if (push) history.replaceState(null, "", "#proposal/" + chain + "/" + id);
    $("#drawerHead").innerHTML = '<span class="pid">#' + id + '</span> <span class="chip">' + esc(c.cfg.label) + '</span><h2 id="drawerTitle">Loading…</h2>';
    $("#drawerBody").innerHTML = '<div class="empty small">Loading proposal…</div>';
    if (!c.params) {
      // Opened by link before data arrived: wait for the first load.
      for (let i = 0; i < 60 && !c.params; i++) await new Promise((r) => setTimeout(r, 250));
      if (!c.params) { $("#drawerBody").innerHTML = '<div class="empty">Governance data is not available yet.</div>'; return; }
      if (!drawerOpen || drawerOpen.id !== id) return;
    }
    let p;
    try { p = await D.proposalDetail(chain, id); }
    catch (e) { $("#drawerBody").innerHTML = '<div class="empty">Could not load this proposal.</div>'; return; }
    if (!drawerOpen || drawerOpen.id !== id || drawerOpen.chain !== chain) return;
    const listed = c.proposals.find((q) => q.id === Number(id));
    if (listed && listed.liveTally) p.liveTally = listed.liveTally;
    const t = c.turnout[id];
    const a = G.analyse(p, c.params, p.status === "voting" ? c.bonded : (t && t.bonded ? t.bonded : null));
    const explorer = c.cfg.explorerProposal + id;
    $("#drawerHead").innerHTML = '<div><span class="pid">#' + id + '</span> <span class="chip ' + c.key + '"><i class="dot ' + c.key + '"></i> ' + esc(c.cfg.label) + " · " + esc(c.cfg.chainId) + '</span><h2 id="drawerTitle">' + esc(p.title) + '</h2><div class="pmeta">' + V.statusChip(p, a) + V.typeChips(p) +
      (p.status === "voting" ? '<span class="chip sig-' + a.signal + '">' + V.SIGNAL_LABEL[a.signal] + '</span><span class="countdown" data-countdown="' + esc(p.voteEnd) + '">' + F.countdown(a.msLeft) + "</span>" : "") + "</div></div>";
    const dep = (p.deposit || []).map((x) => F.tokens(x.amount, 2) + " " + (x.denom === "uluna" ? c.cfg.denom : x.denom)).join(", ") || "—";
    const msgs = p.messages || [];
    const tally = a.tally;
    const body = [];
    if (p.status !== "deposit") body.push('<div class="card">' + V.tallyBar(p, a, c.params) + V.turnoutRow(a, c.params, p.status === "voting" ? "Turnout now" : "Turnout") +
      '<div class="tally-legend"><span>Yes ' + F.tokens(tally.yes) + "</span><span>No " + F.tokens(tally.no) + "</span><span>Veto " + F.tokens(tally.veto) + "</span><span>Abstain " + F.tokens(tally.abstain) + "</span><span class=\"r\">" + c.cfg.denom + "</span></div></div>");
    if (p.status === "deposit") { const d = G.depositProgress(p, c.params); body.push('<div class="card"><div class="progress"><i style="width:' + d.pct.toFixed(1) + '%"></i></div><div class="turnout-row"><span>Deposit</span><span class="val">' + F.tokens(d.have) + " / " + F.tokens(d.need) + " " + c.cfg.denom + "</span></div></div>"); }
    body.push('<div class="kv">' +
      kv("Submitted", F.utc(p.submit)) +
      kv(p.status === "deposit" ? "Deposit ends" : "Voting start", F.utc(p.status === "deposit" ? p.depositEnd : p.voteStart)) +
      kv("Voting end", p.voteEnd && !p.voteEnd.startsWith("0001") ? F.utc(p.voteEnd) : "—") +
      kv("Deposit", dep) +
      kv("Proposer", p.proposer ? '<a class="mono" href="' + c.cfg.explorerAccount + esc(p.proposer) + '" target="_blank" rel="noopener">' + esc(F.shortAddr(p.proposer)) + '</a> <button type="button" class="copy" data-copy="' + esc(p.proposer) + '" title="Copy">⧉</button>' : "—") +
      kv("Explorer", '<a href="' + explorer + '" target="_blank" rel="noopener">' + esc(c.cfg.explorerName) + " ↗</a>") +
      (p.failedReason ? kv("Result note", esc(p.failedReason)) : "") +
      "</div>");
    body.push('<h3 class="muted small" style="text-transform:uppercase;letter-spacing:.06em">Description</h3><div class="md">' + MD.render(p.summary) + "</div>");
    body.push('<h3 class="muted small" style="text-transform:uppercase;letter-spacing:.06em;margin-top:16px">Messages · ' + msgs.length + "</h3>");
    if (!msgs.length) body.push('<div class="note">Legacy text proposal with no on-chain messages' + (p.metadata && /^https?:/.test(p.metadata) ? ' · <a href="' + esc(p.metadata) + '" target="_blank" rel="noopener">metadata link ↗</a>' : "") + ".</div>");
    for (const m of msgs) {
      const isLegacy = m["@type"] === "/cosmos.gov.v1.MsgExecLegacyContent";
      const inner = isLegacy && m.content ? m.content : m;
      const label = G.typeLabel(inner["@type"]);
      const clean = Object.assign({}, inner);
      if (isLegacy && clean.description && clean.description.length > 0) clean.description = clean.description.length > 300 ? clean.description.slice(0, 300) + "…" : clean.description;
      body.push('<div class="msg"><div class="t">' + esc(label) + ' <span class="muted small mono">' + esc(inner["@type"]) + '</span></div><pre>' + esc(JSON.stringify(clean, null, 1)) + "</pre></div>");
    }
    // validator votes if captured
    const snap = c.votes[id];
    if (snap) {
      body.push('<div class="note"><a href="#validators">Validator votes captured ' + F.utc(snap.capturedAt) + " → see Validators tab</a></div>");
    }
    body.push('<div class="note">Detail source: ' + esc(p.detailSource || "chain") + "</div>");
    $("#drawerBody").innerHTML = body.join("");
  }
  function kv(k, v) { return "<div><div class=\"k\">" + esc(k) + '</div><div class="v">' + v + "</div></div>"; }
  function closeDrawer(updateHash) {
    if (!drawerOpen) return;
    drawerOpen = null;
    $("#drawer").hidden = true;
    $("#drawerBackdrop").hidden = true;
    document.body.style.overflow = "";
    if (updateHash && location.hash.startsWith("#proposal/")) history.replaceState(null, "", "#" + state.tab);
  }

  // ---------- My votes ----------
  const ADDR_KEY = "tg_watch_address";
  let myVotesResult = null;
  function getAddr() { try { return localStorage.getItem(ADDR_KEY) || ""; } catch (e) { return ""; } }
  function renderMyVotes() {
    const addr = getAddr();
    let html = '<div class="section-title"><h2>Check an address\'s votes</h2></div><div class="card" style="margin-top:10px"><div class="form-row"><input type="text" id="addrInput" placeholder="terra1…" value="' + esc(addr) + '" autocomplete="off" spellcheck="false"><button type="button" class="btn primary" id="addrCheck">Check</button>' + (addr ? '<button type="button" class="btn" id="addrClear">Clear</button>' : "") + '</div><div class="note">Stays in this browser only (localStorage). Nothing is pre-filled. Read-only lookup.</div><div id="addrMsg" class="note"></div></div>';
    if (myVotesResult) html += myVotesResult;
    return html;
  }
  async function checkAddress(addr) {
    addr = (addr || "").trim();
    if (!root.TG_BECH32.isTerraAccount(addr)) { myVotesResult = '<div class="banner err" style="margin-top:10px">That does not look like a terra1… account address.</div>'; render(); return; }
    try { localStorage.setItem(ADDR_KEY, addr); } catch (e) {}
    myVotesResult = '<div class="empty small" style="margin-top:10px">Checking…</div>';
    render();
    const cols = [];
    for (const key of chainKeys()) {
      const c = D.chains[key];
      const voting = c.proposals.filter((p) => p.status === "voting");
      const rows = [];
      for (const p of voting) {
        let v = null;
        try { v = await D.voterVote(key, p.id, addr); } catch (e) { v = "error"; }
        rows.push({ p, v, src: "live" });
      }
      for (const id of Object.keys(c.votes || {}).map(Number).sort((a, b) => b - a)) {
        if (voting.some((p) => p.id === id)) continue;
        const p = c.proposals.find((q) => q.id === id);
        if (!p) continue;
        const raw = c.votes[id].validators && c.votes[id].validators[addr];
        rows.push({ p, v: raw == null ? null : typeof raw === "string" ? raw : raw.c, src: "captured" });
      }
      const recentDone = c.proposals.filter((p) => p.status !== "voting" && p.status !== "deposit" && !rows.some((r) => r.p.id === p.id)).slice(0, 10);
      cols.push('<div class="chain-col ' + key + '">' + '<div class="chain-head"><i class="dot ' + key + '"></i><h2>' + esc(c.cfg.label) + '</h2></div><div class="card"><h3>Active & captured votes</h3>' +
        (rows.length ? '<div class="table-wrap"><table><thead><tr><th>#</th><th>Title</th><th>Vote</th><th>Source</th></tr></thead><tbody>' + rows.map((r) => '<tr class="clickable" data-open="' + key + ":" + r.p.id + '"><td class="pid">#' + r.p.id + '</td><td class="title-cell">' + esc(r.p.title) + '</td><td><span class="vote-cell ' + (r.v && r.v !== "error" ? r.v : "none") + '">' + (r.v === "error" ? "error" : r.v ? r.v.toUpperCase() : "not voted") + "</span></td><td>" + r.src + "</td></tr>").join("") + "</tbody></table></div>"
          : '<div class="empty small">No proposal is in voting, and no votes were captured yet.</div>') +
        '</div><div class="card"><h3>Recent finished proposals</h3><div class="note" style="margin-top:0">Individual votes are deleted by the chain when voting ends, so past votes only show if they were captured while open.</div><div class="outcomes" style="margin-top:8px">' + recentDone.map((p) => '<a href="#proposal/' + key + "/" + p.id + '" class="' + V.outcomeOf(c, p).outcome + '" title="#' + p.id + " " + esc(p.title) + '">#' + p.id + "</a>").join("") + "</div></div></div>");
    }
    myVotesResult = '<div class="chain-grid' + (chainKeys().length > 1 ? " two" : "") + '" style="margin-top:14px">' + cols.join("") + "</div>";
    render();
  }

  // ---------- Alerts ----------
  function renderAlerts() {
    const s = root.TG_ALERTS.settings;
    const perm = "Notification" in root ? Notification.permission : "unsupported";
    return '<div class="section-title"><h2>Browser alerts</h2></div><div class="card" style="margin-top:10px">' +
      '<label class="switch"><input type="checkbox" id="alertOn"' + (s.on ? " checked" : "") + "> Enable alerts</label>" +
      '<div class="form-row" style="margin-top:12px"><label class="switch"><input type="checkbox" id="alertNew"' + (s.newProposals ? " checked" : "") + '> New proposals</label><label class="switch"><input type="checkbox" id="alertEnd"' + (s.ending ? " checked" : "") + "> Voting ends in under 24h</label></div>" +
      '<div class="form-row" style="margin-top:12px"><label class="switch"><input type="checkbox" data-alertchain="luna"' + (s.chains.luna ? " checked" : "") + '> <i class="dot luna"></i> LUNA</label><label class="switch"><input type="checkbox" data-alertchain="lunc"' + (s.chains.lunc ? " checked" : "") + '> <i class="dot lunc"></i> LUNC</label></div>' +
      '<div class="note">Checked every minute while this tab is open. Notification permission: ' + esc(perm) + ". Settings stay in this browser only.</div>" +
      '<div class="note"><button type="button" class="btn" id="alertTest">Send test alert</button></div></div>';
  }

  // ---------- Events ----------
  document.addEventListener("click", (e) => {
    const t = e.target;
    const open = t.closest("[data-open]");
    if (open && !t.closest("[data-copy]")) { const [ch, id] = open.dataset.open.split(":"); openDrawer(ch, Number(id), true); return; }
    const cb = t.closest("[data-chain]");
    if (cb && cb.closest("#chainSwitch")) { state.chain = cb.dataset.chain; try { localStorage.setItem("tg_chain", state.chain); } catch (x) {} render(); return; }
    const cp = t.closest("[data-copy]");
    if (cp) { navigator.clipboard && navigator.clipboard.writeText(cp.dataset.copy).then(() => { cp.textContent = "✓"; setTimeout(() => (cp.textContent = "⧉"), 1200); }); return; }
    const hf = t.closest("[data-hfilter]");
    if (hf) { const [k, v] = hf.dataset.hfilter.split(":"); V.ui.histFilter[k] = v; render(); return; }
    const hr = t.closest("[data-hrange]");
    if (hr) { const [k, v] = hr.dataset.hrange.split(":"); V.ui.histRange[k] = v; render(); return; }
    const hm = t.closest("[data-hmore]");
    if (hm) { V.ui.histLimit[hm.dataset.hmore] += 50; render(); return; }
    const ms = t.closest("[data-msort]");
    if (ms) { const k = ms.dataset.msort; if (V.ui.matrixSort.key === k) V.ui.matrixSort.dir *= -1; else V.ui.matrixSort = { key: k, dir: 1 }; render(); return; }
    const mm = t.closest("[data-mmore]");
    if (mm) { V.ui.matrixLimit += 40; render(); return; }
    if (t.id === "addrCheck") { checkAddress($("#addrInput").value); return; }
    if (t.id === "addrClear") { try { localStorage.removeItem(ADDR_KEY); } catch (x) {} myVotesResult = null; render(); return; }
    if (t.id === "alertTest") { root.TG_ALERTS.notify("Terra Governance", "Test alert · alerts are working"); return; }
    if (t.id === "drawerClose" || t.id === "drawerBackdrop") closeDrawer(true);
  });
  document.addEventListener("input", (e) => {
    const hs = e.target.closest("[data-hsearch]");
    if (hs) { const k = hs.dataset.hsearch; V.ui.histSearch[k] = hs.value; const pos = hs.selectionStart; render(); const again = $('[data-hsearch="' + k + '"]'); if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (x) {} } }
  });
  document.addEventListener("change", async (e) => {
    const t = e.target;
    const A = root.TG_ALERTS;
    if (t.id === "alertOn") { if (t.checked) await A.enable(); else A.disable(); render(); }
    if (t.id === "alertNew") { A.settings.newProposals = t.checked; A.save(); }
    if (t.id === "alertEnd") { A.settings.ending = t.checked; A.save(); }
    if (t.dataset && t.dataset.alertchain) { A.settings.chains[t.dataset.alertchain] = t.checked; A.save(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer(true);
    if (e.key === "Enter" && e.target.matches && e.target.matches(".pcard")) { const [ch, id] = e.target.dataset.open.split(":"); openDrawer(ch, Number(id), true); }
    if (e.key === "Enter" && e.target.id === "addrInput") checkAddress(e.target.value);
  });
  $$(".tabbar a[data-tab]").forEach((a) => a.addEventListener("click", () => { state.tab = a.dataset.tab; try { localStorage.setItem("tg_tab", state.tab); } catch (x) {} closeDrawer(false); setTimeout(render, 0); }));

  function onHash() {
    const open = parseHash();
    render();
    if (open) openDrawer(open.chain, open.id, false);
    else closeDrawer(false);
  }
  window.addEventListener("hashchange", onHash);

  function tickCountdowns() {
    $$("[data-countdown]").forEach((el) => { el.textContent = F.countdown(Date.parse(el.dataset.countdown) - Date.now()); });
  }

  async function cycle() {
    await D.refreshLive();
    root.TG_ALERTS.check(D.chains);
    const y = window.scrollY;
    const active = document.activeElement;
    const keepSearch = active && active.dataset && active.dataset.hsearch;
    if (!keepSearch && active && active.id !== "addrInput") render();
    else if (!keepSearch) render();
    window.scrollTo(0, y);
    if (drawerOpen) { /* keep drawer content */ }
  }

  async function start() {
    const open = parseHash();
    await D.loadSnapshots();
    state.loaded = true;
    if (root.TG_CONST) root.TG_CONST.onReady(() => render());
    render();
    if (open) openDrawer(open.chain, open.id, false);
    await D.refreshLive();
    root.TG_ALERTS.check(D.chains);
    render();
    if (state.tab === "myvotes" && getAddr()) checkAddress(getAddr());
    setInterval(cycle, CFG.refreshMs);
    setInterval(tickCountdowns, 30000);
  }
  start();
  root.TG_APP = { state, render, TABS };
})(typeof window !== "undefined" ? window : this);
