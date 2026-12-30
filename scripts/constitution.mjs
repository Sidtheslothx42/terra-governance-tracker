#!/usr/bin/env node
// Constitution builder and validator.
//   node scripts/constitution.mjs --build   rebuild data/constitution-<chain>.json from scripts/constitution-src/<chain>.json
//   node scripts/constitution.mjs          validate the committed constitution files
// Checks: every cited ID exists, reached a vote, is not spam, and its outcome matches the stated outcome;
// status links point at cited or existing proposals; stored tallies, strength and coverage match a fresh computation.
import fs from "fs";
const root = new URL("../", import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root), "utf8"));
const BUILD = process.argv.includes("--build");
const CHAINS = ["luna", "lunc"];

export function pcts(t) {
  const tot = (t.yes || 0) + (t.no || 0) + (t.veto || 0) + (t.abstain || 0);
  if (!tot) return { yes: 0, no: 0, veto: 0, abstain: 0 };
  return { yes: t.yes / tot, no: t.no / tot, veto: t.veto / tot, abstain: t.abstain / tot };
}

// Precedent strength, 1 to 5.
//   consistent votes: 1 vote = 1, 2 votes = 2, 3 or more = 3
//   margin: +1 if the average decisive share behind each vote's outcome is at least 2/3
//           (passed: Yes of Yes+No+Veto; rejected: No+Veto of Yes+No+Veto)
//   turnout: +1 if turnout is known for a cited vote and averages at least 40%; unknown turnout adds nothing
//   overruled rules lose 1; unsettled rules are capped at 2.
export function strength(rule, cites) {
  const n = cites.length;
  let s = n >= 3 ? 3 : n;
  const margins = cites.map((c) => {
    const d = c.pct.yes + c.pct.no + c.pct.veto;
    if (!d) return 0;
    return c.outcome === "passed" ? c.pct.yes / d : (c.pct.no + c.pct.veto) / d;
  });
  const avgMargin = margins.reduce((a, b) => a + b, 0) / (margins.length || 1);
  if (avgMargin >= 2 / 3) s += 1;
  const known = cites.filter((c) => c.turnout != null);
  const avgTurnout = known.length ? known.reduce((a, c) => a + c.turnout, 0) / known.length : null;
  if (avgTurnout != null && avgTurnout >= 0.4) s += 1;
  const kind = rule.status && rule.status.kind;
  if (kind === "overruled") s -= 1;
  if (kind === "unsettled") s = Math.min(s, 2);
  s = Math.max(1, Math.min(5, s));
  return { score: s, votes: n, avgMargin: round(avgMargin), avgTurnout: avgTurnout == null ? null : round(avgTurnout), turnoutKnown: known.length };
}
const round = (x) => Math.round(x * 1000) / 1000;

function context(chain) {
  const texts = read("data/" + chain + "-texts.json");
  const list = read("data/" + chain + ".json");
  const byId = new Map(texts.proposals.map((p) => [p.id, p]));
  const turnout = {};
  for (const [id, t] of Object.entries(list.turnout || {})) {
    if (!t || !t.bonded) continue;
    const p = byId.get(Number(id));
    if (!p || !p.tally) continue;
    const cast = (p.tally.yes || 0) + (p.tally.no || 0) + (p.tally.veto || 0) + (p.tally.abstain || 0);
    turnout[id] = cast / Number(t.bonded);
  }
  return { texts, byId, turnout };
}

function cite(ctx, id, outcome) {
  const p = ctx.byId.get(id);
  const pc = pcts(p.tally || {});
  return {
    id, outcome,
    pct: { yes: round(pc.yes), no: round(pc.no), veto: round(pc.veto), abstain: round(pc.abstain) },
    turnout: ctx.turnout[id] != null ? round(ctx.turnout[id]) : null,
    short: /not enough votes/.test(p.failedReason || "") ? "not enough votes" : (pc.veto >= 1 / 3 ? "vetoed" : null),
    voteEnd: p.voteEnd || null
  };
}

function coverage(ctx, src, cited) {
  const ps = ctx.texts.proposals;
  const failed = ps.filter((p) => p.status === "failed").map((p) => p.id);
  const spam = new Set(src.spam.ids);
  const reached = ps.filter((p) => p.status === "passed" || p.status === "rejected");
  return {
    stored: ps.length,
    reachedVote: reached.length,
    reviewed: reached.length,
    passed: ps.filter((p) => p.status === "passed").length,
    rejected: ps.filter((p) => p.status === "rejected").length,
    cited: cited.size,
    spamExcluded: src.spam.ids.length,
    failedDeposit: failed.length,
    failedDepositIds: failed.sort((a, b) => a - b),
    latestVoteEnd: ps.map((p) => p.voteEnd || "").sort().pop() || null
  };
}

function build(chain) {
  const src = read("scripts/constitution-src/" + chain + ".json");
  const ctx = context(chain);
  const cited = new Set();
  const articles = src.articles.map((a) => ({
    ...a,
    rules: a.rules.map((r) => {
      const citations = r.citations.map(([id, outcome]) => { cited.add(id); return cite(ctx, id, outcome); });
      return { ...r, citations, strength: strength(r, citations) };
    })
  }));
  return {
    chain, chainId: src.chainId, title: src.title,
    generatedAt: src.generatedAt,
    notice: "Unofficial constitution derived from the on-chain vote record, not an on-chain document.",
    coverage: coverage(ctx, src, cited),
    spam: src.spam,
    failedDepositNote: src.failedDepositNote,
    strengthMethod: "1-5: consistent votes (1/2/3+ = 1/2/3), +1 if the average decisive margin is at least 2/3, +1 if known turnout averages at least 40%. Overruled rules lose 1; unsettled rules are capped at 2.",
    articles
  };
}

function validate(chain, doc) {
  const errs = [];
  const ctx = context(chain);
  const spam = new Set(doc.spam.ids);
  const cited = new Set();
  for (const id of spam) {
    const p = ctx.byId.get(id);
    if (!p) errs.push("spam id #" + id + " not found");
    else if (p.status !== "rejected") errs.push("spam id #" + id + " is " + p.status);
  }
  for (const a of doc.articles) for (const r of a.rules) {
    if (!r.citations.length) errs.push(r.id + " has no citations");
    for (const c of r.citations) {
      cited.add(c.id);
      const p = ctx.byId.get(c.id);
      if (!p) { errs.push(r.id + ": #" + c.id + " does not exist"); continue; }
      if (p.status === "failed") errs.push(r.id + ": #" + c.id + " failed deposit");
      if (spam.has(c.id) && !r.citesSpam) errs.push(r.id + ": #" + c.id + " is excluded as spam");
      if (p.status !== c.outcome) errs.push(r.id + ": #" + c.id + " outcome " + p.status + " but stated " + c.outcome);
      const fresh = cite(ctx, c.id, c.outcome);
      if (JSON.stringify(fresh.pct) !== JSON.stringify(c.pct)) errs.push(r.id + ": #" + c.id + " stored tally differs from data");
    }
    if (r.status) for (const b of r.status.by || []) if (!ctx.byId.get(b)) errs.push(r.id + ": status link #" + b + " does not exist");
    const st = strength(r, r.citations.map((c) => ({ ...c })));
    if (st.score !== r.strength.score) errs.push(r.id + ": strength " + r.strength.score + " != recomputed " + st.score);
  }
  const cov = coverage(ctx, doc, cited);
  for (const k of ["stored", "reachedVote", "cited", "spamExcluded", "failedDeposit"]) if (cov[k] !== doc.coverage[k]) errs.push("coverage." + k + " " + doc.coverage[k] + " != " + cov[k]);
  return { errs, cov, articles: doc.articles.length, rules: doc.articles.reduce((n, a) => n + a.rules.length, 0) };
}

let bad = 0;
for (const chain of CHAINS) {
  const out = "data/constitution-" + chain + ".json";
  if (BUILD) fs.writeFileSync(new URL(out, root), JSON.stringify(build(chain), null, 1) + "\n");
  const doc = read(out);
  const v = validate(chain, doc);
  bad += v.errs.length;
  console.log(chain + ": " + v.articles + " articles, " + v.rules + " rules, coverage " + JSON.stringify(v.cov) + (v.errs.length ? "\n  " + v.errs.join("\n  ") : "  OK"));
}
process.exit(bad ? 1 : 0);
