// Views: renders each tab from the data layer. Pure rendering + small UI state (filters, sorts).
(function (root) {
  "use strict";
  const F = root.TG_FMT, G = root.TG_GOV, C = root.TG_CHARTS, CFG = root.TG_CONFIG;
  const esc = F.esc;
  const COLORS = { yes: "#3ecf8e", no: "#f0635f", veto: "#b06cf0", abstain: "#7d8799", passed: "#3ecf8e", rejected: "#f0635f", vetoed: "#b06cf0", "no-quorum": "#f0a43e", failed: "#f0a43e" };
  const ui = {
    histFilter: { luna: "all", lunc: "all" }, histSearch: { luna: "", lunc: "" }, histLimit: { luna: 25, lunc: 25 },
    histRange: { luna: "all", lunc: "all" },
    propFilter: { luna: "all", lunc: "all" },
    matrixSort: { key: "rank", dir: 1 }, matrixProposal: {}, matrixLimit: 40,
    address: ""
  };

  const chainName = (k) => CFG.chains[k].label;
  const now = () => Date.now();

  function outcomeOf(c, p) {
    const t = c.turnout[p.id];
    const a = G.analyse(p, c.params, t && t.bonded ? t.bonded : null, now());
    return a;
  }
  const OUTCOME_LABEL = { passed: "Passed", rejected: "Rejected", vetoed: "Vetoed", "no-quorum": "No quorum", failed: "Failed deposit", voting: "Voting", deposit: "Deposit", unknown: "Unknown" };
  function statusChip(p, a) {
    const o = p.status === "passed" || p.status === "rejected" || p.status === "failed" ? (a ? a.outcome : p.status) : p.status;
    return '<span class="chip ' + o + '">' + esc(OUTCOME_LABEL[o] || o) + "</span>";
  }
  const SIGNAL_LABEL = { pass: "On track to pass", fail: "On track to fail", "needs-quorum": "Leading · quorum short", "lean-pass": "Leaning pass", "lean-fail": "Leaning fail" };

  function typeChips(p) {
    const labels = p.typeLabels && p.typeLabels.length ? p.typeLabels : ["Text"];
    return labels.slice(0, 3).map((l) => '<span class="chip">' + esc(l) + "</span>").join("") + (p.expedited ? '<span class="chip expedited">⚡ Expedited</span>' : "");
  }

  // Stacked tally bar. Mode "share": segments as share of votes cast, threshold marker on yes share.
  // For active proposals we also show turnout vs quorum underneath.
  function tallyBar(p, a, params) {
    const t = a.tally;
    const tot = t.total || 0;
    const seg = (k) => tot ? '<div class="seg ' + k + (tot === t[k] ? " only" : "") + '" style="width:' + (t[k] / tot * 100).toFixed(2) + '%" title="' + k + " " + F.pct(t[k] / tot) + '"></div>' : "";
    const thr = a.threshold || params.threshold;
    return '<div class="tally"><div class="tally-bar">' + seg("yes") + seg("no") + seg("veto") + seg("abstain") +
      (tot ? '<div class="marker threshold" style="left:' + (thr * (t.yes + t.no + t.veto) / tot * 100).toFixed(1) + '%" title="Pass threshold: Yes above ' + F.pct(thr, 1) + ' of Yes+No+Veto"></div>' : "") +
      '</div><div class="tally-legend">' +
      ["yes", "no", "veto", "abstain"].map((k) => "<span><i style=\"background:" + COLORS[k] + '"></i>' + k[0].toUpperCase() + k.slice(1) + " " + (tot ? F.pct(t[k] / tot) : "—") + "</span>").join("") +
      '<span class="r">▏ threshold ' + F.pct(thr, 1) + "</span></div></div>";
  }

  function turnoutRow(a, params, label) {
    if (a.turnout == null) return '<div class="turnout-row"><span>' + (label || "Turnout") + '</span><span class="muted">bonded stake at vote end unknown</span></div>';
    const met = a.turnout >= params.quorum;
    const w = Math.min(100, a.turnout * 100);
    return '<div class="turnout-row"><span>' + (label || "Turnout") + '</span><div class="turnout-track"><i class="' + (met ? "met" : "") + '" style="width:' + w.toFixed(1) + '%"></i><b style="left:' + Math.min(100, params.quorum * 100).toFixed(1) + '%" title="Quorum ' + F.pct(params.quorum, 0) + '"></b></div><span class="val" style="color:' + (met ? "var(--yes)" : "var(--warn)") + '">' + F.pct(a.turnout) + '</span><span>/ quorum ' + F.pct(params.quorum, 0) + "</span></div>";
  }

  function proposalCard(c, p, opts) {
    opts = opts || {};
    const a = G.analyse(p, c.params, p.status === "voting" ? c.bonded : ((c.turnout[p.id] || {}).bonded || null), now());
    let right = "";
    if (p.status === "voting") {
      const soon = a.msLeft != null && a.msLeft < 86400e3;
      right = '<span class="chip sig-' + a.signal + '">' + SIGNAL_LABEL[a.signal] + '</span><span class="countdown' + (soon ? " soon" : "") + '" data-countdown="' + esc(p.voteEnd) + '">' + F.countdown(a.msLeft) + "</span>";
    } else if (p.status === "deposit") {
      right = '<span class="countdown" data-countdown="' + esc(p.depositEnd) + '">' + F.countdown(a.msLeft) + "</span>";
    } else {
      right = statusChip(p, a);
    }
    let body = "";
    if (p.status === "deposit") {
      const d = G.depositProgress(p, c.params);
      body = '<div class="progress"><i style="width:' + d.pct.toFixed(1) + '%"></i></div><div class="turnout-row"><span>Deposit</span><span class="val">' + F.tokens(d.have) + " / " + F.tokens(d.need) + " " + c.cfg.denom + "</span><span>" + d.pct.toFixed(0) + "%</span></div>";
    } else {
      body = tallyBar(p, a, c.params) + turnoutRow(a, c.params, p.status === "voting" ? "Turnout now" : "Turnout");
    }
    return '<article class="pcard" tabindex="0" role="button" data-open="' + c.key + ":" + p.id + '" aria-label="Open proposal ' + p.id + '">' +
      '<div class="pcard-top"><span class="pid">#' + p.id + '</span><span class="ptitle">' + esc(p.title) + "</span></div>" +
      '<div class="pmeta">' + (p.status === "voting" || p.status === "deposit" ? statusChip(p) : "") + typeChips(p) + right + "</div>" + body +
      '<div class="turnout-row"><span>' + (p.status === "voting" ? "Voting ends " : p.status === "deposit" ? "Deposit ends " : "Ended ") + F.utc(p.status === "deposit" ? p.depositEnd : p.voteEnd) + "</span></div>" +
      ((p.status === "voting" || p.status === "deposit") && root.TG_CONST ? root.TG_CONST.precedentHtml(c.key, p) : "") +
      "</article>";
  }

  function chainHead(c) {
    return '<div class="chain-head"><i class="dot ' + c.key + '"></i><h2>' + chainName(c.key) + '</h2><span class="cid">' + esc(c.cfg.name) + " · " + esc(c.cfg.chainId) + "</span></div>";
  }

  function stat(k, v, s, cls) {
    return '<div class="stat ' + (cls || "") + '"><div class="k">' + esc(k) + '</div><div class="v">' + v + '</div><div class="s">' + (s || "") + "</div></div>";
  }

  function recent(c, n) {
    return c.proposals.filter((p) => p.status !== "voting" && p.status !== "deposit").slice(0, n || 20);
  }

  function paramsCard(c) {
    const p = c.params;
    if (!p) return "";
    const minDep = (p.minDeposit || []).find((x) => x.denom === "uluna");
    const expDep = (p.expeditedMinDeposit || [])[0];
    const items = [
      ["Quorum", F.pct(p.quorum, 0), p.quorum],
      ["Pass threshold", F.pct(p.threshold, 0), p.threshold],
      ["Veto threshold", F.pct(p.vetoThreshold, 1), p.vetoThreshold],
      ["Voting period", F.duration(p.votingPeriod), null],
      ["Min deposit", minDep ? F.tokens(minDep.amount) + " " + c.cfg.denom : "—", null],
      ["Deposit period", F.duration(p.maxDepositPeriod), null],
      ["Bonded", F.tokens(c.bonded) + " " + c.cfg.denom, null]
    ];
    if (p.expeditedVotingPeriod) {
      items.push(["Expedited", F.duration(p.expeditedVotingPeriod) + " · " + F.pct(p.expeditedThreshold, 1), null]);
    }
    return '<div class="card"><h3>Governance params<span class="right">gov ' + esc(c.live.govVersion || (c.snapshot && c.snapshot.govVersion) || "v1") + '</span></h3><div class="params">' +
      items.map(([k, v, bar]) => '<div class="param"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div>" + (bar != null ? '<div class="bar"><i style="width:' + Math.min(100, bar * 100) + '%"></i></div>' : "") + "</div>").join("") +
      "</div>" + (expDep && expDep.denom !== "uluna" ? '<div class="note">Expedited min deposit is set in "' + esc(expDep.denom) + '", not ' + c.cfg.denom + ".</div>" : "") + "</div>";
  }

  const SYMBOLS = {
    uluna: null, uusd: "USTC", ukrw: "KRTC", uidr: "IDTC", umnt: "MNTC", ujpy: "JPTC", usek: "SETC", uthb: "THTC", umyr: "MYTC", ucny: "CNTC", uaud: "AUTC",
    uusdc: "USDC", usdt: "USDT", uusdt: "USDT", wbnb: "BNB", "wbnb-wei": "BNB", uwhale: "WHALE", uosmo: "OSMO", uatom: "ATOM"
  };
  const DECIMALS = { "wbnb-wei": 18 };
  function poolSymbol(c, x) {
    if (x.denom === "uluna") return c.cfg.denom;
    const s = x.symbol || x.denom;
    return SYMBOLS[s] || s.replace(/^u(?=[a-z]{2,5}$)/, "").toUpperCase();
  }
  function poolAmount(x) {
    const d = DECIMALS[x.symbol] != null ? DECIMALS[x.symbol] : 6;
    return Number(x.amount) / Math.pow(10, d);
  }
  function poolUsd(c, x) {
    if (!c.prices) return null;
    const sym = poolSymbol(c, x);
    const amt = poolAmount(x);
    const id = { LUNA: "terra-luna-2", LUNC: "terra-luna", USDC: "usd-coin", USDT: "tether", USTC: "terrausd", BNB: "binancecoin", OSMO: "osmosis" }[sym];
    if (!id || c.prices[id] == null) return null;
    return amt * c.prices[id];
  }
  function poolCard(c) {
    const rows = (c.communityPool || []).map((x) => ({ x, sym: poolSymbol(c, x), amt: poolAmount(x), usd: poolUsd(c, x) }));
    const native = rows.find((r) => r.x.denom === "uluna");
    const priced = rows.filter((r) => r.usd != null);
    const totalUsd = priced.reduce((s, r) => s + r.usd, 0);
    const others = rows.filter((r) => r.x.denom !== "uluna").sort((a, b) => (b.usd || 0) - (a.usd || 0) || b.amt - a.amt).slice(0, 5);
    const maxAmt = Math.max(1e-9, ...others.map((r) => r.usd || 0));
    const price = c.prices ? c.prices[c.cfg.priceId] : null;
    return '<div class="card"><h3>Community pool<span class="right">' + rows.length + " denoms</span></h3>" +
      '<div class="pool-total"><span class="big">' + (native ? F.num(native.amt, 0) : "—") + " " + c.cfg.denom + "</span>" +
      (native && native.usd != null ? '<span class="muted">≈ ' + F.usd(native.usd) + "</span>" : "") +
      (priced.length > 1 ? '<span class="chip">priced total ≈ ' + F.usd(totalUsd) + "</span>" : "") + "</div>" +
      (price ? '<div class="note">' + c.cfg.denom + " price " + F.usd(price) + " · CoinGecko</div>" : "") +
      (others.length ? '<div class="pool-list">' + others.map((r) => '<div class="pool-row"><span class="nm" title="' + esc(r.x.denom) + '">' + esc(r.sym) + '</span><div class="track"><i style="width:' + (maxAmt && r.usd ? Math.max(2, r.usd / maxAmt * 100) : 2) + '%"></i></div><span class="amt">' + F.num(r.amt, r.amt < 10 ? 2 : 0) + (r.usd != null ? ' <span class="muted">· ' + F.usd(r.usd) + "</span>" : "") + "</span></div>").join("") + "</div>" : "") +
      "</div>";
  }

  function ready(c) { return !!c.params; }
  function loading(c) {
    return '<div class="chain-col ' + c.key + '">' + chainHead(c) + '<div class="empty">Loading ' + c.cfg.label + ' governance data…</div></div>';
  }

  function overviewChain(c) {
    if (!ready(c)) return loading(c);
    const voting = c.proposals.filter((p) => p.status === "voting");
    const deposit = c.proposals.filter((p) => p.status === "deposit");
    const done = recent(c, 10000);
    const passed = done.filter((p) => p.status === "passed").length;
    const rejected = done.filter((p) => p.status === "rejected").length;
    const failed = done.filter((p) => p.status === "failed").length;
    const last = done[0];
    const lastA = last ? outcomeOf(c, last) : null;
    let turnoutStat = "—", turnoutSub = "no active vote";
    if (voting.length) {
      const ts = voting.map((p) => G.analyse(p, c.params, c.bonded, now()).turnout).filter((x) => x != null);
      if (ts.length) { turnoutStat = F.pct(Math.max(...ts)); turnoutSub = "highest active · quorum " + F.pct(c.params.quorum, 0); }
    } else if (last && lastA && lastA.turnout != null) {
      turnoutStat = F.pct(lastA.turnout); turnoutSub = "latest #" + last.id;
    } else if (last) {
      turnoutSub = "latest #" + last.id + " · bonded at end unknown";
    }
    const since = Date.now() - 90 * 86400e3;
    const recent90 = done.filter((p) => Date.parse(p.voteEnd) >= since);
    const html = [chainHead(c)];
    html.push('<div class="stats">' +
      stat("Voting now", voting.length, voting.length ? "in voting period" : "none active", voting.length ? "good" : "") +
      stat("Deposit period", deposit.length, deposit.length ? "gathering deposit" : "none") +
      stat("Passed", passed, "of " + done.length + " stored · " + recent90.filter((p) => p.status === "passed").length + " in 90d", "good") +
      stat("Rejected", rejected + failed, failed ? failed + " failed deposit" : recent90.filter((p) => p.status === "rejected").length + " in 90d", "bad") +
      "</div>");
    html.push('<div class="stats" style="grid-template-columns: 1fr 1fr">' +
      stat("Turnout", turnoutStat, turnoutSub) +
      stat("Latest result", last ? "#" + last.id : "—", last ? esc(OUTCOME_LABEL[lastA.outcome] || lastA.outcome) + " · " + F.utc(last.voteEnd, { dateOnly: true }) : "", last ? (last.status === "passed" ? "good" : "bad") : "") +
      "</div>");
    html.push('<div class="card"><h3>Active proposals<span class="right">' + voting.length + " voting · " + deposit.length + " deposit</span></h3>" +
      (voting.length || deposit.length ? '<div class="plist">' + voting.map((p) => proposalCard(c, p)).join("") + deposit.map((p) => proposalCard(c, p)).join("") + "</div>"
        : '<div class="empty"><b>No proposals in voting or deposit</b>Latest finished proposal below</div>' + (last ? '<div class="plist" style="margin-top:10px">' + proposalCard(c, last) + "</div>" : "")) + "</div>");
    html.push('<div class="card"><h3>Recent outcomes<span class="right">last 20 · click to open</span></h3><div class="outcomes">' +
      recent(c, 20).map((p) => { const a = outcomeOf(c, p); return '<a href="#proposal/' + c.key + "/" + p.id + '" class="' + a.outcome + '" title="#' + p.id + " " + esc(p.title) + " · " + esc(OUTCOME_LABEL[a.outcome]) + '">' + (a.outcome === "passed" ? "✓" : a.outcome === "failed" || a.outcome === "no-quorum" ? "!" : "✕") + "</a>"; }).join("") +
      "</div></div>");
    html.push(paramsCard(c));
    html.push(poolCard(c));
    return '<div class="chain-col ' + c.key + '">' + html.join("") + "</div>";
  }

  function proposalsChain(c) {
    if (!ready(c)) return loading(c);
    const f = ui.propFilter[c.key];
    const voting = c.proposals.filter((p) => p.status === "voting");
    const deposit = c.proposals.filter((p) => p.status === "deposit");
    const done = recent(c, 12);
    const html = [chainHead(c)];
    html.push('<div class="card"><h3>Voting now<span class="right">' + voting.length + "</span></h3>" + (voting.length ? '<div class="plist">' + voting.map((p) => proposalCard(c, p)).join("") + "</div>" : '<div class="empty small">No proposals in voting period.</div>') + "</div>");
    html.push('<div class="card"><h3>Deposit period<span class="right">' + deposit.length + "</span></h3>" + (deposit.length ? '<div class="plist">' + deposit.map((p) => proposalCard(c, p)).join("") + "</div>" : '<div class="empty small">No proposals in deposit period.</div>') + "</div>");
    html.push('<div class="card"><h3>Recently finished<span class="right">latest 12</span></h3><div class="plist">' + done.map((p) => proposalCard(c, p)).join("") + "</div></div>");
    return '<div class="chain-col ' + c.key + '">' + html.join("") + "</div>";
  }

  // ---------- Validators ----------
  function voteOf(c, pid, account) {
    const snap = c.votes[pid];
    if (!snap || !snap.validators) return undefined;
    const v = snap.validators[account];
    if (v == null) return null;
    return typeof v === "string" ? v : v.c;
  }

  function matrixFor(c, p, snap) {
    const vals = c.validators || [];
    const totalVP = vals.reduce((s, v) => s + v.tokens, 0) || c.bonded || 1;
    let rows = vals.map((v) => ({ v, vote: voteOf(c, p.id, v.account) }));
    const votedVP = rows.filter((r) => r.vote).reduce((s, r) => s + r.v.tokens, 0);
    const notVotedPct = totalVP ? 1 - votedVP / totalVP : 0;
    const counts = { yes: 0, no: 0, veto: 0, abstain: 0, split: 0, none: 0 };
    const vpBy = { yes: 0, no: 0, veto: 0, abstain: 0, split: 0, none: 0 };
    for (const r of rows) { const k = r.vote || "none"; counts[k] = (counts[k] || 0) + 1; vpBy[k] = (vpBy[k] || 0) + r.v.tokens; }
    const s = ui.matrixSort;
    rows.sort((a, b) => {
      let x, y;
      if (s.key === "vote") { const order = { yes: 0, no: 1, veto: 2, abstain: 3, split: 4 }; x = a.vote ? order[a.vote] : 5; y = b.vote ? order[b.vote] : 5; }
      else if (s.key === "moniker") { return s.dir * a.v.moniker.localeCompare(b.v.moniker); }
      else if (s.key === "vp") { x = a.v.tokens; y = b.v.tokens; }
      else { x = a.v.rank; y = b.v.rank; }
      return s.dir * (x - y) || a.v.rank - b.v.rank;
    });
    const limit = ui.matrixLimit;
    const shown = rows.slice(0, limit);
    const ds = CFG.deepstateValidator;
    if (c.key === "luna" && !shown.some((r) => r.v.oper === ds)) { const d = rows.find((r) => r.v.oper === ds); if (d) shown.push(d); }
    const arrow = (k) => s.key === k ? '<span class="arr">' + (s.dir > 0 ? "▲" : "▼") + "</span>" : "";
    const captured = snap ? (snap.live ? "live" : "snapshot " + F.utc(snap.capturedAt)) + (snap.final ? " · final" : "") : "";
    return '<div class="card matrix" data-chain="' + c.key + '"><h3>Validator votes · #' + p.id + '<span class="right">' + esc(captured) + "</span></h3>" +
      '<div class="ptitle" style="margin-bottom:8px">' + esc(p.title) + "</div>" +
      '<div class="stats" style="margin-bottom:10px">' +
      stat("VP not voted", F.pct(notVotedPct), "of bonded validators' power", notVotedPct > 0.5 ? "warn" : "") +
      stat("Validators voted", (vals.length - counts.none) + " / " + vals.length, "bonded set") +
      stat("Yes VP", F.pct(vpBy.yes / totalVP), counts.yes + " validators", "good") +
      stat("No + veto VP", F.pct((vpBy.no + vpBy.veto) / totalVP), (counts.no + counts.veto) + " validators", "bad") +
      "</div>" +
      '<div class="table-wrap matrix-scroll"><table><thead><tr><th class="sortable num" data-msort="rank">#' + arrow("rank") + '</th><th class="sortable" data-msort="moniker">Validator' + arrow("moniker") + '</th><th class="sortable num" data-msort="vp">Voting power' + arrow("vp") + '</th><th class="num">Share</th><th class="sortable" data-msort="vote">Vote' + arrow("vote") + "</th></tr></thead><tbody>" +
      shown.map((r) => '<tr class="' + (c.key === "luna" && r.v.oper === ds ? "deepstate" : "") + '"><td class="num">' + r.v.rank + '</td><td>' + esc(r.v.moniker) + (c.key === "luna" && r.v.oper === ds ? '<span class="tag-ds">DeepState</span>' : "") + '</td><td class="num">' + F.tokens(r.v.tokens) + '</td><td class="num">' + F.pct(r.v.tokens / totalVP, 2) + '</td><td><span class="vote-cell ' + (r.vote || "none") + '">' + (r.vote ? r.vote.toUpperCase() : "not voted") + "</span></td></tr>").join("") +
      "</tbody></table></div>" +
      (rows.length > limit ? '<div class="note"><button type="button" class="btn" data-mmore="' + c.key + '">Show more (' + (rows.length - limit) + " more)</button></div>" : "") +
      "</div>";
  }

  function validatorsChain(c) {
    if (!ready(c)) return loading(c);
    const voting = c.proposals.filter((p) => p.status === "voting");
    const html = [chainHead(c)];
    if (voting.length) {
      for (const p of voting) html.push(matrixFor(c, p, c.votes[p.id]));
    } else {
      const snaps = Object.keys(c.votes || {}).map(Number).sort((a, b) => b - a);
      if (snaps.length) {
        const p = c.proposals.find((q) => q.id === snaps[0]);
        if (p) html.push(matrixFor(c, p, c.votes[p.id]));
      } else {
        const last = recent(c, 1)[0];
        html.push('<div class="card"><h3>Validator votes</h3><div class="empty"><b>No proposal in voting</b>The chain deletes individual votes once voting ends, so the matrix fills in when the next proposal enters voting. Votes are captured hourly while voting is open and kept afterwards.</div>' +
          (last ? '<div class="note">Latest finished: <a href="#proposal/' + c.key + '/' + last.id + '">#' + last.id + ' ' + esc(last.title) + '</a> · final tally below</div><div style="margin-top:8px">' + tallyBar(last, outcomeOf(c, last), c.params) + '</div>' : '') + '</div>');
        html.push(validatorList(c));
      }
    }
    return '<div class="chain-col ' + c.key + '">' + html.join("") + "</div>";
  }

  function validatorList(c) {
    const vals = c.validators || [];
    const totalVP = vals.reduce((s, v) => s + v.tokens, 0) || 1;
    const ds = CFG.deepstateValidator;
    const top = vals.slice(0, 15);
    if (c.key === "luna" && !top.some((v) => v.oper === ds)) { const d = vals.find((v) => v.oper === ds); if (d) top.push(d); }
    let cum = 0;
    return '<div class="card"><h3>Bonded validators<span class="right">' + vals.length + ' bonded</span></h3><div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Validator</th><th class="num">Voting power</th><th class="num">Share</th><th class="num">Cumulative</th></tr></thead><tbody>' +
      top.map((v) => { cum = vals.slice(0, v.rank).reduce((s, x) => s + x.tokens, 0); return '<tr class="' + (c.key === "luna" && v.oper === ds ? "deepstate" : "") + '"><td class="num">' + v.rank + "</td><td>" + esc(v.moniker) + (c.key === "luna" && v.oper === ds ? '<span class="tag-ds">DeepState</span>' : "") + '</td><td class="num">' + F.tokens(v.tokens) + '</td><td class="num">' + F.pct(v.tokens / totalVP, 2) + '</td><td class="num">' + F.pct(cum / totalVP, 1) + "</td></tr>"; }).join("") +
      "</tbody></table></div></div>";
  }

  // ---------- History ----------
  function historyChain(c) {
    if (!ready(c)) return loading(c);
    const range = ui.histRange[c.key];
    let done = c.proposals.filter((p) => p.status !== "voting" && p.status !== "deposit");
    if (range !== "all") {
      const since = Date.now() - Number(range) * 86400e3;
      done = done.filter((p) => Date.parse(p.submit) >= since);
    }
    const withOutcome = done.map((p) => ({ p, a: outcomeOf(c, p) }));
    const cnt = { passed: 0, rejected: 0, vetoed: 0, "no-quorum": 0, failed: 0 };
    for (const x of withOutcome) cnt[x.a.outcome] = (cnt[x.a.outcome] || 0) + 1;
    const total = withOutcome.length;
    const passRate = total ? cnt.passed / total : 0;

    // per month
    const months = new Map();
    for (const x of withOutcome) {
      const d = new Date(x.p.submit);
      const ym = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
      if (!months.has(ym)) months.set(ym, { passed: 0, rejected: 0, vetoed: 0, "no-quorum": 0, failed: 0 });
      months.get(ym)[x.a.outcome] = (months.get(ym)[x.a.outcome] || 0) + 1;
    }
    let mkeys = Array.from(months.keys()).sort();
    if (mkeys.length) {
      // fill gaps
      const filled = [];
      let [y, m] = mkeys[0].split("-").map(Number);
      const lastK = mkeys[mkeys.length - 1];
      for (let i = 0; i < 400; i++) {
        const k = y + "-" + String(m).padStart(2, "0");
        filled.push(k);
        if (k === lastK) break;
        m++; if (m > 12) { m = 1; y++; }
      }
      mkeys = filled;
    }
    const rows = mkeys.map((k) => ({ label: F.monthLabel(k), title: k, values: months.get(k) || {} }));
    const series = [
      { key: "passed", color: COLORS.passed, label: "Passed" },
      { key: "rejected", color: COLORS.rejected, label: "Rejected" },
      { key: "vetoed", color: COLORS.vetoed, label: "Vetoed" },
      { key: "no-quorum", color: COLORS["no-quorum"], label: "No quorum" },
      { key: "failed", color: "#8a6a3a", label: "Failed deposit" }
    ];

    const turnoutPts = withOutcome.filter((x) => x.a.turnout != null && (x.p.status === "passed" || x.p.status === "rejected")).map((x) => ({
      x: Date.parse(x.p.voteEnd), y: x.a.turnout, color: COLORS[x.a.outcome] || "#8aa0c8",
      label: "#" + x.p.id + " " + x.p.title.slice(0, 60) + " · turnout " + F.pct(x.a.turnout) + " · " + OUTCOME_LABEL[x.a.outcome]
    }));

    // voting-period outcome breakdown
    const voted = withOutcome.filter((x) => x.p.status === "passed" || x.p.status === "rejected");
    const segs = [
      ["passed", cnt.passed], ["rejected", cnt.rejected - cnt.vetoed - cnt["no-quorum"]], ["vetoed", cnt.vetoed], ["no-quorum", cnt["no-quorum"]], ["failed", cnt.failed]
    ];
    const breakdown = '<div class="tally-bar" style="height:18px">' + segs.filter((s) => s[1] > 0).map((s) => '<div class="seg" style="background:' + COLORS[s[0]] + ";width:" + (s[1] / Math.max(1, total) * 100).toFixed(2) + '%" title="' + OUTCOME_LABEL[s[0]] + ": " + s[1] + '"></div>').join("") + "</div>" +
      '<div class="tally-legend">' + segs.map((s) => "<span><i style=\"background:" + COLORS[s[0]] + '"></i>' + OUTCOME_LABEL[s[0]] + " " + s[1] + " · " + (total ? F.pct(s[1] / total, 0) : "—") + "</span>").join("") + "</div>" +
      '<div class="note">' + voted.length + " reached voting" + (voted.length ? " · median Yes share " + F.pct(median(voted.map((x) => x.a.yesShare))) : "") + (cnt.rejected || cnt.vetoed || cnt["no-quorum"] ? "" : "") + "</div>";

    // list
    const filt = ui.histFilter[c.key], q = ui.histSearch[c.key].toLowerCase();
    let list = withOutcome;
    if (filt === "passed") list = list.filter((x) => x.a.outcome === "passed");
    else if (filt === "rejected") list = list.filter((x) => x.p.status === "rejected");
    else if (filt === "failed") list = list.filter((x) => x.p.status === "failed");
    if (q) list = list.filter((x) => x.p.title.toLowerCase().includes(q) || String(x.p.id) === q.replace("#", ""));
    const lim = ui.histLimit[c.key];

    const rangeBtns = [["all", "All"], ["365", "1y"], ["180", "6m"], ["90", "90d"]].map(([k, l]) => '<button type="button" data-hrange="' + c.key + ":" + k + '" class="' + (range === k ? "on" : "") + '">' + l + "</button>").join("");
    const filtBtns = [["all", "All"], ["passed", "Passed"], ["rejected", "Rejected"], ["failed", "Failed deposit"]].map(([k, l]) => '<button type="button" data-hfilter="' + c.key + ":" + k + '" class="' + (filt === k ? "on" : "") + '">' + l + "</button>").join("");

    const oldest = done.length ? done[done.length - 1] : null;
    const html = [chainHead(c)];
    html.push('<div class="filters">' + rangeBtns + '<span class="muted small" style="margin-left:auto">' + total + " proposals" + (oldest ? " · since " + F.utc(oldest.submit, { dateOnly: true }) : "") + "</span></div>");
    html.push('<div class="hist-grid">' +
      '<div class="card"><h3>Pass rate</h3><div class="chart-row">' + C.donut([{ label: "Passed", value: cnt.passed, color: COLORS.passed }, { label: "Not passed", value: total - cnt.passed, color: "#2a3244" }], { centre: F.pct(passRate, 0), sub: cnt.passed + " / " + total, aria: "Pass rate" }) +
      '<div class="legend"><span><i style="background:' + COLORS.passed + '"></i>Passed ' + cnt.passed + '</span><span><i style="background:' + COLORS.rejected + '"></i>Rejected ' + cnt.rejected + '</span><span><i style="background:' + COLORS.failed + '"></i>Failed deposit ' + cnt.failed + "</span></div></div></div>" +
      '<div class="card"><h3>Outcome breakdown</h3>' + breakdown + '<div class="legend-inline"><span>Vetoed = veto ≥ ' + F.pct(c.params.vetoThreshold, 1) + ' of votes</span><span>No quorum = turnout below ' + F.pct(c.params.quorum, 0) + "</span></div></div>" +
      '<div class="card wide"><h3>Proposals per month<span class="right">by submit month (UTC)</span></h3>' + C.stackedBars(rows, series, { aria: "Proposals per month" }) + '<div class="legend-inline">' + series.map((s) => "<span><i style=\"background:" + s.color + '"></i>' + s.label + "</span>").join("") + "</div></div>" +
      '<div class="card wide"><h3>Turnout trend<span class="right">' + turnoutPts.length + " proposals with known bonded stake</span></h3>" + C.trend(turnoutPts, { refs: [{ value: c.params.quorum, label: "quorum " + F.pct(c.params.quorum, 0), color: "#f2c14e" }], aria: "Turnout trend" }) +
      '<div class="legend-inline"><span>Turnout = votes cast ÷ bonded stake at voting end</span><span><i style="background:' + COLORS.passed + '"></i>Passed</span><span><i style="background:' + COLORS.rejected + '"></i>Rejected</span></div></div>' +
      "</div>");
    html.push('<div class="card"><h3>Past proposals<span class="right">' + list.length + "</span></h3>" +
      '<div class="filters">' + filtBtns + '<input type="search" class="search" placeholder="Search title or #" value="' + esc(ui.histSearch[c.key]) + '" data-hsearch="' + c.key + '"></div>' +
      '<div class="table-wrap"><table><thead><tr><th>#</th><th>Title</th><th>Type</th><th>Outcome</th><th class="num">Yes</th><th class="num">Turnout</th><th>Ended (UTC)</th></tr></thead><tbody>' +
      list.slice(0, lim).map((x) => { const t = x.a.tally; return '<tr class="clickable" data-open="' + c.key + ":" + x.p.id + '"><td class="pid">#' + x.p.id + '</td><td class="title-cell">' + esc(x.p.title) + "</td><td>" + esc((x.p.typeLabels && x.p.typeLabels[0]) || "Text") + "</td><td>" + statusChip(x.p, x.a) + '</td><td class="num">' + (t.total ? F.pct(t.yes / t.total, 0) : "—") + '</td><td class="num">' + (x.a.turnout != null ? F.pct(x.a.turnout, 0) : '<span class="muted">—</span>') + "</td><td>" + F.utc(x.p.status === "failed" ? x.p.depositEnd : x.p.voteEnd, { dateOnly: true }) + "</td></tr>"; }).join("") +
      "</tbody></table></div>" + (list.length > lim ? '<div class="note"><button type="button" class="btn" data-hmore="' + c.key + '">Show more</button></div>' : "") + "</div>");
    return '<div class="chain-col ' + c.key + '">' + html.join("") + "</div>";
  }
  function median(arr) { if (!arr.length) return null; const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; }

  root.TG_VIEWS = { ui, overviewChain, proposalsChain, validatorsChain, historyChain, proposalCard, chainHead, tallyBar, turnoutRow, outcomeOf, statusChip, typeChips, OUTCOME_LABEL, SIGNAL_LABEL, poolSymbol };
})(typeof globalThis !== "undefined" ? globalThis : this);
