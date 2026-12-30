// Constitution tab: unofficial chain constitutions derived from the vote record,
// "new precedent pending review", and "check against precedent" on live proposal cards.
(function (root) {
  "use strict";
  const F = root.TG_FMT, D = root.TG_DATA, V = root.TG_VIEWS;
  const esc = F.esc;
  const docs = {};
  let loading = null;
  const listeners = [];

  function load() {
    if (loading) return loading;
    loading = Promise.all(["luna", "lunc"].map((k) =>
      fetch("data/constitution-" + k + ".json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then((d) => { docs[k] = d; })
        .then(() => D.loadTexts(k).catch(() => null))
    )).then(() => { listeners.forEach((f) => f()); }).catch((e) => { loading = null; throw e; });
    return loading;
  }
  function onReady(f) { listeners.push(f); }

  const pct = (x) => (x * 100).toFixed(0) + "%";
  const ROMAN = (n) => n;

  function citeChip(chain, c, rule) {
    const st = rule.status;
    const earlier = st && (st.kind === "overruled" || st.kind === "amended");
    const struck = earlier && (rule.target != null ? rule.target === c.id : !(st.by || []).includes(c.id));
    const cls = "cite " + c.outcome + (struck ? " struck" : "");
    const label = c.outcome === "passed" ? "Passed" : "Rejected";
    const t = "Y" + pct(c.pct.yes) + " N" + pct(c.pct.no) + " V" + pct(c.pct.veto) + " A" + pct(c.pct.abstain);
    const turn = c.turnout != null ? " · T" + pct(c.turnout) : "";
    const short = c.short && c.outcome === "rejected" ? " · " + c.short : "";
    return '<button type="button" class="' + cls + '" data-open="' + chain + ":" + c.id + '" title="#' + c.id + " " + label + " · Yes " + pct(c.pct.yes) + " · No " + pct(c.pct.no) + " · No with veto " + pct(c.pct.veto) + " · Abstain " + pct(c.pct.abstain) + (c.turnout != null ? " · turnout " + pct(c.turnout) : " · turnout unknown") + (short ? " · " + c.short : "") + '">' +
      '<b>#' + c.id + "</b> " + label + ' <span class="cite-t">' + t + turn + "</span>" + (short ? '<span class="cite-s">' + esc(short) + "</span>" : "") + "</button>";
  }

  function meter(s) {
    let pips = "";
    for (let i = 1; i <= 5; i++) pips += '<i class="' + (i <= s.score ? "on" : "") + '"></i>';
    const label = ["", "Weak", "Limited", "Moderate", "Strong", "Very strong"][s.score];
    const tip = s.votes + " cited vote" + (s.votes === 1 ? "" : "s") + " · avg margin " + pct(s.avgMargin) + " · " + (s.avgTurnout != null ? "avg turnout " + pct(s.avgTurnout) + " (" + s.turnoutKnown + " known)" : "turnout unknown");
    return '<span class="meter" title="Precedent strength ' + s.score + '/5 · ' + esc(tip) + '" aria-label="Precedent strength ' + s.score + ' of 5, ' + label + '"><span class="pips">' + pips + '</span><span class="meter-l">' + s.score + "/5 " + label + "</span></span>";
  }

  function statusBadge(chain, st) {
    if (!st) return "";
    const word = st.kind === "overruled" ? "Overruled by" : st.kind === "amended" ? "Amended by" : "Unsettled";
    const links = (st.by || []).map((id) => '<button type="button" class="cite link" data-open="' + chain + ":" + id + '">#' + id + "</button>").join(" ");
    return '<span class="rstatus ' + st.kind + '">' + word + (links ? " " + links : "") + "</span>" + (st.note ? '<span class="rnote">' + esc(st.note) + "</span>" : "");
  }

  function rule(chain, r) {
    const kind = r.status ? r.status.kind : "";
    return '<div class="rule ' + kind + '" id="rule-' + esc(r.id) + '">' +
      '<div class="rule-top"><span class="rule-chip">Rule</span>' + meter(r.strength) + "</div>" +
      '<p class="rule-text">' + esc(r.text) + "</p>" +
      (r.status ? '<div class="rule-status">' + statusBadge(chain, r.status) + "</div>" : "") +
      '<div class="cites">' + r.citations.map((c) => citeChip(chain, c, r)).join("") + "</div>" +
      "</div>";
  }

  function pending(chain, doc) {
    const c = D.chains[chain];
    if (!c || !c.texts) return null;
    const spam = new Set(doc.spam.ids);
    const gen = Date.parse(doc.generatedAt);
    const out = [];
    c.texts.forEach((p) => {
      if (p.status !== "passed" && p.status !== "rejected") return;
      if (Date.parse(p.voteEnd) > gen) out.push(p);
    });
    out.sort((a, b) => b.id - a.id);
    return out.map((p) => ({ p, spam: spam.has(p.id) }));
  }

  function pendingBlock(chain, doc) {
    const list = pending(chain, doc);
    if (!list) return '<div class="pending"><span class="pending-h">New precedent pending review</span><span class="muted small">Checking…</span></div>';
    if (!list.length) return '<div class="pending clear"><span class="pending-h">New precedent pending review</span><span class="muted small">None · no votes closed after ' + F.utc(doc.generatedAt, { dateOnly: true }) + "</span></div>";
    return '<div class="pending has"><span class="pending-h">New precedent pending review <b>' + list.length + "</b></span><div class=\"pending-list\">" +
      list.map(({ p, spam }) => '<button type="button" class="cite ' + p.status + '" data-open="' + chain + ":" + p.id + '"><b>#' + p.id + "</b> " + esc(p.title.slice(0, 70)) + ' <span class="cite-t">' + (p.status === "passed" ? "Passed" : "Rejected") + " · " + F.utc(p.voteEnd, { dateOnly: true }) + (spam ? " · spam" : "") + "</span></button>").join("") +
      "</div></div>";
  }

  function renderChain(chain) {
    const doc = docs[chain];
    const name = chain === "luna" ? "LUNA" : "LUNC";
    if (!doc) return '<div class="chain-col ' + chain + '"><div class="card"><div class="empty small">Loading constitution…</div></div></div>';
    const cov = doc.coverage;
    const rules = doc.articles.reduce((n, a) => n + a.rules.length, 0);
    const head = '<header class="decree">' +
      '<div class="decree-kicker"><i class="dot ' + chain + '"></i> ' + name + " · " + esc(doc.chainId) + "</div>" +
      '<h2 class="decree-title">' + esc(doc.title) + "</h2>" +
      '<p class="decree-note">' + esc(doc.notice) + " Generated " + F.utc(doc.generatedAt, { dateOnly: true }) + ".</p>" +
      '<div class="cov">' +
        covItem(cov.reviewed, "Reviewed") + covItem(cov.cited, "Cited") + covItem(cov.spamExcluded, "Spam excluded") + covItem(cov.failedDeposit, "Failed deposit") +
        covItem(doc.articles.length, "Articles") + covItem(rules, "Rules") +
      "</div>" +
      '<p class="cov-note muted small">' + cov.passed + " passed and " + cov.rejected + " rejected proposals reached a vote. " + esc(doc.spam.note) + " " + esc(doc.failedDepositNote) + (cov.failedDepositIds && cov.failedDepositIds.length ? " (" + cov.failedDepositIds.map((i) => "#" + i).join(", ") + ")" : "") + "</p>" +
      "</header>";
    const nav = '<nav class="art-index" aria-label="' + name + ' articles">' + doc.articles.map((a) => '<a href="#constitution/' + chain + '" data-scroll="art-' + chain + "-" + a.id + '"><b>' + esc(a.num) + "</b> " + esc(a.title) + "</a>").join("") + "</nav>";
    const arts = doc.articles.map((a) => '<article class="article" id="art-' + chain + "-" + a.id + '">' +
      '<h3 class="art-title"><span class="art-num">Article ' + esc(a.num) + "</span>" + esc(a.title) + "</h3>" +
      a.rules.map((r) => rule(chain, r)).join("") + "</article>").join("");
    const legend = '<div class="legend-c small muted"><span class="cite passed">Passed</span><span class="cite rejected">Rejected</span><span class="cite passed struck">Overruled / amended</span><span>Turnout (T) shown only where known</span></div>';
    return '<div class="chain-col ' + chain + ' constitution">' + head + pendingBlock(chain, doc) + nav + legend + arts +
      '<p class="muted small method-c">' + esc(doc.strengthMethod) + "</p></div>";
  }
  function covItem(v, k) { return '<div class="cov-i"><b>' + v + "</b><span>" + k + "</span></div>"; }

  function render(keys) {
    load().catch(() => {});
    return '<div class="chain-grid' + (keys.length > 1 ? " two" : "") + '">' + keys.map(renderChain).join("") + "</div>";
  }

  // ---------- Check against precedent (live / deposit cards) ----------
  function related(chain, p) {
    const doc = docs[chain];
    if (!doc) return [];
    const labels = (p.typeLabels || []).map((x) => x.toLowerCase());
    const text = ((p.title || "") + " " + (p.summaryShort || p.summary || "")).toLowerCase();
    const hits = [];
    for (const a of doc.articles) {
      let score = 0;
      for (const t of a.match.types || []) if (labels.includes(t.toLowerCase())) score += 2;
      for (const k of a.match.keywords || []) if (text.includes(k.toLowerCase())) score += 1;
      if (score) hits.push({ a, score });
    }
    hits.sort((x, y) => y.score - x.score);
    return hits.slice(0, 3).map((h) => h.a);
  }

  function precedentHtml(chain, p) {
    if (!docs[chain]) { load().catch(() => {}); return ""; }
    const arts = related(chain, p);
    if (!arts.length) return '<div class="precedent none"><span class="precedent-h">Check against precedent</span><span class="muted small">No related article by type or keywords</span></div>';
    return '<div class="precedent"><span class="precedent-h">Check against precedent</span><div class="precedent-links">' +
      arts.map((a) => '<a class="precedent-link" href="#constitution/' + chain + '" data-scroll="art-' + chain + "-" + a.id + '">Article ' + esc(a.num) + " · " + esc(a.title) + " <span>related precedent →</span></a>").join("") +
      "</div></div>";
  }

  // Scroll links inside the constitution and on cards. Runs before the drawer handler.
  document.addEventListener("click", (e) => {
    const s = e.target.closest("[data-scroll]");
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    const id = s.dataset.scroll;
    const chain = id.split("-")[1];
    const go = () => { const el = document.getElementById(id); if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); } };
    if (!/^#constitution/.test(location.hash)) {
      location.hash = "#constitution/" + chain;
      setTimeout(go, 350);
    } else setTimeout(go, 50);
  }, true);

  root.TG_CONST = { load, render, precedentHtml, onReady, docs, related, pending };
})(window);
