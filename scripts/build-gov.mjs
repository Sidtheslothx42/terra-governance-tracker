// Builds data/luna.json and data/lunc.json snapshots: full proposal history, params, validators,
// bonded stake, community pool, prices, validator votes for proposals in voting, and turnout history.
// Runs hourly in GitHub Actions. Merges with the previous snapshot so captured votes are kept
// after the chain deletes them at the end of voting, and turnout readings accumulate over time.
// Read-only. Run: node scripts/build-gov.mjs
import fs from "fs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
require("../config.js");
require("../js/lcd.js");
const G = require("../js/gov.js");
const B32 = require("../js/bech32.js");
const CFG = globalThis.TG_CONFIG;

// Server-side endpoints (CORS not needed here). Archive nodes can answer x-cosmos-block-height.
const SERVER_LCDS = {
  luna: ["https://terra-rest.publicnode.com", "https://terra-lcd.publicnode.com", "https://terra-api.polkachu.com", "https://terra2-api.meshrpc.com"],
  lunc: ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io", "https://api-lunc-lcd.binodes.com"]
};
const ARCHIVE = { luna: ["https://terra-api.polkachu.com"], lunc: [] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(bases, path, headers, tries) {
  const attempts = tries || 3;
  let last;
  for (let attempt = 0; attempt < attempts; attempt++) {
    for (const b of bases) {
      try {
        return await Promise.race([
          globalThis.TG_LCD.fetchJson(b + path, 25000, headers),
          new Promise((_, rej) => setTimeout(() => rej(new Error("hard timeout " + b + path)), 30000))
        ]);
      } catch (e) {
        last = e;
        if (e.status && e.status < 500 && e.status !== 429) throw e;
      }
    }
    await sleep(1000 * (attempt + 1));
  }
  throw last;
}

async function allPages(bases, path, key) {
  const out = [];
  let next = null;
  for (let i = 0; i < 60; i++) {
    const sep = path.includes("?") ? "&" : "?";
    const j = await getJson(bases, path + sep + "pagination.limit=500" + (next ? "&pagination.key=" + encodeURIComponent(next) : ""));
    out.push(...(j[key] || []));
    next = j.pagination && j.pagination.next_key;
    if (!next) break;
  }
  return out;
}

async function denomLabel(bases, denom, cache) {
  if (cache[denom]) return cache[denom];
  let label = denom;
  try {
    if (denom.startsWith("ibc/")) {
      const h = denom.split("/")[1];
      let base = "", path = "";
      try {
        const j = await getJson(bases, "/ibc/apps/transfer/v1/denoms/" + h);
        base = j.denom.base; path = (j.denom.trace || []).map((t) => t.channel_id).join("/");
      } catch (e) {
        const j = await getJson(bases, "/ibc/apps/transfer/v1/denom_traces/" + h);
        base = j.denom_trace.base_denom; path = j.denom_trace.path;
      }
      label = base;
      cache[denom + ":path"] = path;
    } else if (denom.startsWith("factory/")) {
      label = denom.split("/").pop();
    }
  } catch (e) { label = denom.slice(0, 12) + "…"; }
  cache[denom] = label;
  return label;
}

async function prices() {
  try {
    const j = await globalThis.TG_LCD.fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=terra-luna-2,terra-luna,usd-coin,tether,terrausd,binancecoin,osmosis&vs_currencies=usd", 20000);
    const out = {};
    for (const k of Object.keys(j)) out[k] = j[k].usd;
    return out;
  } catch (e) { return null; }
}

const earliestCache = new Map();
// Lowest height the node still serves, by binary search (block 1 may be pruned or missing).
async function earliestHeight(timeOf, latestH) {
  const ok = async (h) => { try { await timeOf(h); return true; } catch (e) { return false; } };
  if (await ok(1)) return 1;
  let lo = 1, hi = latestH;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await ok(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

// Estimate the block height at an ISO time from the average block time, then refine locally.
// Returns null when the time is before the node's earliest stored block.
async function heightAtTime(bases, iso, latestH, latestT) {
  const target = Date.parse(iso);
  const timeOf = async (h) => Date.parse((await getJson(bases, "/cosmos/base/tendermint/v1beta1/blocks/" + h, null, 1)).block.header.time);
  if (!earliestCache.has(bases[0])) earliestCache.set(bases[0], await earliestHeight(timeOf, latestH));
  const earliest = earliestCache.get(bases[0]);
  const eT = await timeOf(earliest);
  if (target < eT) return null;
  const bt = (latestT - eT) / ((latestH - earliest) || 1);
  let h = Math.round(latestH - (latestT - target) / bt);
  h = Math.min(latestH, Math.max(earliest, h));
  for (let i = 0; i < 12; i++) {
    const t = await timeOf(h);
    const diff = target - t;
    if (Math.abs(diff) < 60000) break;
    let step = Math.round(diff / bt);
    if (step === 0) step = diff > 0 ? 1 : -1;
    h = Math.min(latestH, Math.max(earliest, h + step));
  }
  for (let i = 0; i < 30 && (await timeOf(h)) > target && h > earliest; i++) h--;
  return h;
}

async function bondedAtHeight(bases, h) {
  const j = await getJson(bases, "/cosmos/staking/v1beta1/pool", { "x-cosmos-block-height": String(h) });
  return Number(j.pool.bonded_tokens);
}

// Keep message type and key fields, drop bulky payloads (wasm byte code, long plans).
function trimMessage(m) {
  const out = { "@type": m["@type"] };
  for (const k of Object.keys(m)) {
    if (k === "@type") continue;
    let v = m[k];
    if (k === "wasm_byte_code" || k === "bytecode" || k === "wasm_code") { out[k] = "<omitted>"; continue; }
    if (k === "content" && v && typeof v === "object") { v = trimMessage(v); }
    const str = typeof v === "string" ? v : JSON.stringify(v);
    if (str && str.length > 1500) out[k] = typeof v === "string" ? v.slice(0, 1500) + "…" : "<large>";
    else out[k] = v;
  }
  return out;
}

function compact(p) {
  return {
    id: p.id, title: p.title, status: p.status, types: p.types, typeLabels: p.typeLabels,
    submit: p.submit, depositEnd: p.depositEnd, voteStart: p.voteStart, voteEnd: p.voteEnd,
    deposit: p.deposit, tally: p.tally, proposer: p.proposer, expedited: p.expedited,
    failedReason: p.failedReason, msgCount: p.messages.length,
    summaryShort: p.summary.slice(0, 280)
  };
}

async function buildChain(key, priceMap) {
  const cfg = CFG.chains[key];
  const bases = SERVER_LCDS[key];
  const file = new URL("../" + cfg.snapshot, import.meta.url);
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {}
  const now = new Date();

  const latest = await getJson(bases, "/cosmos/base/tendermint/v1beta1/blocks/latest");
  const height = Number(latest.block.header.height);
  const blockTime = latest.block.header.time;

  // Params: v1 first, then v1beta1.
  let paramsRaw, govVersion = "v1";
  try { paramsRaw = await getJson(bases, "/cosmos/gov/v1/params/tallying"); }
  catch (e) { paramsRaw = await getJson(bases, "/cosmos/gov/v1beta1/params/tallying"); govVersion = "v1beta1"; }
  const params = G.normalizeParams(paramsRaw);

  let rawProps;
  try { rawProps = await allPages(bases, "/cosmos/gov/v1/proposals", "proposals"); }
  catch (e) { rawProps = await allPages(bases, "/cosmos/gov/v1beta1/proposals", "proposals"); govVersion = "v1beta1"; }
  const props = rawProps.map(G.normalizeProposal).sort((a, b) => b.id - a.id);

  const pool = await getJson(bases, "/cosmos/staking/v1beta1/pool");
  const bonded = Number(pool.pool.bonded_tokens);

  const valsRaw = await allPages(bases, "/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED", "validators");
  const validators = valsRaw.map((v) => ({
    oper: v.operator_address,
    account: B32.valoperToAccount(v.operator_address),
    moniker: (v.description && v.description.moniker) || v.operator_address,
    tokens: Number(v.tokens),
    commission: Number(v.commission && v.commission.commission_rates && v.commission.commission_rates.rate),
    jailed: !!v.jailed
  })).sort((a, b) => b.tokens - a.tokens).map((v, i) => ({ ...v, rank: i + 1 }));

  // Community pool
  const cp = (await getJson(bases, "/cosmos/distribution/v1beta1/community_pool")).pool || [];
  const cache = {};
  const communityPool = [];
  for (const c of cp) {
    const label = await denomLabel(bases, c.denom, cache);
    communityPool.push({ denom: c.denom, symbol: label, amount: c.amount });
  }

  // Live tallies + votes for proposals in voting
  const votes = Object.assign({}, (prev && prev.votes) || {});
  const liveTallies = {};
  for (const p of props) {
    if (p.status !== "voting" && p.status !== "deposit") continue;
    if (p.status === "voting") {
      try {
        const t = await getJson(bases, "/cosmos/gov/v1/proposals/" + p.id + "/tally");
        liveTallies[p.id] = G.tallyOf(t.tally);
      } catch (e) {
        try { const t = await getJson(bases, "/cosmos/gov/v1beta1/proposals/" + p.id + "/tally"); liveTallies[p.id] = G.tallyOf(t.tally); } catch (e2) {}
      }
      try {
        let vs;
        try { vs = await allPages(bases, "/cosmos/gov/v1/proposals/" + p.id + "/votes", "votes"); }
        catch (e) { vs = await allPages(bases, "/cosmos/gov/v1beta1/proposals/" + p.id + "/votes", "votes"); }
        const map = {};
        for (const v of vs) {
          const c = G.voteChoice(v);
          map[v.voter] = c.weighted ? { c: "split", s: c.split } : c.choice;
        }
        const prevSnap = votes[p.id];
        votes[p.id] = {
          capturedAt: now.toISOString(), height, bonded, final: false,
          tally: liveTallies[p.id] || null,
          count: vs.length,
          validators: map,
          firstCapturedAt: prevSnap ? prevSnap.firstCapturedAt : now.toISOString()
        };
      } catch (e) { console.warn(key, "votes failed", p.id, e.message); }
    }
  }
  // Mark snapshots of proposals that have finished.
  const byId = new Map(props.map((p) => [p.id, p]));
  for (const id of Object.keys(votes)) {
    const p = byId.get(Number(id));
    if (!p || (p.status !== "voting" && p.status !== "deposit")) {
      votes[id].final = true;
      if (p) votes[id].finalTally = p.tally;
    }
  }

  // Turnout: voted stake / bonded stake at the end of voting.
  const turnout = Object.assign({}, (prev && prev.turnout) || {});
  for (const id of Object.keys(votes)) {
    if (votes[id].bonded && !turnout[id]) turnout[id] = { bonded: votes[id].bonded, src: "snapshot" };
  }
  // Proposals that ended between runs: use current bonded as a close approximation.
  if (prev && prev.generatedAt) {
    for (const p of props) {
      if ((p.status === "passed" || p.status === "rejected") && !turnout[p.id] && Date.parse(p.voteEnd) > Date.parse(prev.generatedAt) - 3600e3) {
        turnout[p.id] = { bonded, src: "snapshot" };
      }
    }
  }
  // Archive backfill (LUNA only; public LUNC nodes are pruned).
  for (const arc of ARCHIVE[key]) {
    let arcLatest = null;
    try { const lb = (await getJson([arc], "/cosmos/base/tendermint/v1beta1/blocks/latest")).block.header;
      arcLatest = Number(lb.height);
      var arcLatestT = Date.parse(lb.time); } catch (e) { continue; }
    for (const p of props) {
      if ((turnout[p.id] && turnout[p.id].bonded) || !(p.status === "passed" || p.status === "rejected")) continue;
      if (Date.parse(p.voteEnd) > Date.now()) continue;
      try {
        const h = await heightAtTime([arc], p.voteEnd, arcLatest, arcLatestT);
        if (!h) { turnout[p.id] = { bonded: null, src: "unavailable" }; console.log(key, "archive turnout", p.id, "before archive range"); continue; }
        const b = await bondedAtHeight([arc], Math.max(1, h - 1));
        turnout[p.id] = { bonded: b, src: "archive", height: h };
        console.log(key, "archive turnout", p.id, h, b);
      } catch (e) {
        turnout[p.id] = { bonded: null, src: "unavailable" };
        console.log(key, "archive turnout", p.id, "unavailable", e.message.slice(0, 80));
      }
    }
  }

  const out = {
    chain: key, chainId: cfg.chainId, generatedAt: now.toISOString(), height, blockTime, govVersion,
    params, bonded, notBonded: Number(pool.pool.not_bonded_tokens),
    prices: priceMap || (prev && prev.prices) || null,
    communityPool, validators,
    proposals: props.map((p) => Object.assign(compact(p), liveTallies[p.id] ? { liveTally: liveTallies[p.id] } : {})),
    votes, turnout,
    sources: { lcds: cfg.lcds, archive: ARCHIVE[key] }
  };
  fs.writeFileSync(file, JSON.stringify(out) + "\n");
  // Full proposal texts for detail views and future analysis (e.g. a constitution tab).
  const texts = {
    chain: key, chainId: cfg.chainId, generatedAt: now.toISOString(),
    proposals: props.map((p) => ({
      id: p.id, title: p.title, summary: p.summary, status: p.status,
      types: p.types, typeLabels: p.typeLabels,
      messages: p.messages.map(trimMessage),
      submit: p.submit, depositEnd: p.depositEnd, voteStart: p.voteStart, voteEnd: p.voteEnd,
      deposit: p.deposit, tally: p.tally, proposer: p.proposer, expedited: p.expedited,
      failedReason: p.failedReason, metadata: p.metadata && p.metadata.length < 2000 ? p.metadata : ""
    }))
  };
  fs.writeFileSync(new URL("../data/" + key + "-texts.json", import.meta.url), JSON.stringify(texts) + "\n");
  const known = props.filter((p) => turnout[p.id] && turnout[p.id].bonded).length;
  console.log(key, "proposals", props.length, "validators", validators.length, "bonded", bonded, "vote snapshots", Object.keys(votes).length, "turnout known", known, "gov", govVersion, "height", height);
  return out;
}

const pm = await prices();
let failed = 0;
for (const key of ["luna", "lunc"]) {
  try { await buildChain(key, pm); }
  catch (e) { failed++; console.error(key, "failed:", e && e.message); }
}
if (failed === 2) process.exit(1);
