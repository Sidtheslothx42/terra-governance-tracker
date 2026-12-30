// Data layer: loads snapshots, refreshes live chain state from LCDs (with fallback), merges both.
// Read-only. Exposes TG_DATA.load() and TG_DATA.refreshLive().
(function (root) {
  "use strict";
  const G = root.TG_GOV;
  const CFG = root.TG_CONFIG;

  const chains = {};
  for (const k of Object.keys(CFG.chains)) {
    chains[k] = {
      key: k, cfg: CFG.chains[k], client: root.TG_LCD.client(k),
      snapshot: null, texts: null, textsPromise: null,
      proposals: [], params: null, bonded: null, validators: [], communityPool: [], prices: null,
      votes: {}, turnout: {}, liveTallies: {},
      live: { ok: null, at: null, error: null, lcd: null, govVersion: null },
      snapshotAt: null, height: null, blockTime: null
    };
  }

  async function fetchLocal(path) {
    const res = await fetch(path + "?t=" + Math.floor(Date.now() / 60000), { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status + " " + path);
    return res.json();
  }

  function applySnapshot(c, s) {
    c.snapshot = s;
    c.snapshotAt = s.generatedAt;
    c.params = s.params;
    c.bonded = s.bonded;
    c.validators = s.validators || [];
    c.communityPool = s.communityPool || [];
    c.prices = s.prices || c.prices;
    c.votes = s.votes || {};
    c.turnout = s.turnout || {};
    c.height = s.height;
    c.blockTime = s.blockTime;
    const live = new Map(c.proposals.filter((p) => p._live).map((p) => [p.id, p]));
    c.proposals = (s.proposals || []).map((p) => Object.assign({}, p, { summary: p.summaryShort || "" }));
    for (const [id, p] of live) {
      const i = c.proposals.findIndex((q) => q.id === id);
      if (i >= 0) c.proposals[i] = Object.assign({}, c.proposals[i], p); else c.proposals.unshift(p);
    }
  }

  async function loadSnapshots() {
    const results = await Promise.all(Object.values(chains).map(async (c) => {
      try { applySnapshot(c, await fetchLocal(c.cfg.snapshot)); return true; }
      catch (e) { c.snapshotError = e.message; return false; }
    }));
    return results;
  }

  function loadTexts(key) {
    const c = chains[key];
    if (c.texts) return Promise.resolve(c.texts);
    if (!c.textsPromise) {
      c.textsPromise = fetchLocal("data/" + key + "-texts.json").then((t) => {
        c.texts = new Map((t.proposals || []).map((p) => [p.id, p]));
        return c.texts;
      }).catch((e) => { c.textsPromise = null; throw e; });
    }
    return c.textsPromise;
  }

  async function govProposals(c, status) {
    const out = [];
    let next = null;
    for (let i = 0; i < 10; i++) {
      const q = "proposals?pagination.limit=200&pagination.reverse=true" + (status ? "&proposal_status=" + status : "") + (next ? "&pagination.key=" + encodeURIComponent(next) : "");
      const r = await c.client.gov(q);
      out.push(...(r.json.proposals || []));
      next = r.json.pagination && r.json.pagination.next_key;
      if (!next) break;
      // Status queries return only the few open proposals; the full list is only paged when no snapshot exists.
      if (status) break;
      if (c.snapshot && out.length >= 200) break;
    }
    return out;
  }

  async function refreshChain(c) {
    const t0 = Date.now();
    try {
      const cl = c.client;
      const [paramsR, latest, pool, voting, deposit, recent] = await Promise.all([
        cl.gov("params/tallying"),
        cl.get("/cosmos/base/tendermint/v1beta1/blocks/latest"),
        cl.get("/cosmos/staking/v1beta1/pool"),
        govProposals(c, "PROPOSAL_STATUS_VOTING_PERIOD"),
        govProposals(c, "PROPOSAL_STATUS_DEPOSIT_PERIOD"),
        govProposals(c, null)
      ]);
      c.params = G.normalizeParams(paramsR.json);
      c.height = Number(latest.block.header.height);
      c.blockTime = latest.block.header.time;
      c.bonded = Number(pool.pool.bonded_tokens);

      const fresh = [...voting, ...deposit, ...recent].map(G.normalizeProposal);
      const map = new Map(c.proposals.map((p) => [p.id, p]));
      // Proposals that were voting/deposit in the snapshot but no longer are get refreshed below.
      const stale = c.proposals.filter((p) => (p.status === "voting" || p.status === "deposit") && !fresh.some((f) => f.id === p.id));
      for (const p of stale) {
        try {
          const r = await cl.gov("proposals/" + p.id);
          fresh.push(G.normalizeProposal(r.json.proposal));
        } catch (e) {}
      }
      for (const f of fresh) {
        const prev = map.get(f.id) || {};
        map.set(f.id, Object.assign({}, prev, f, { summaryShort: f.summary.slice(0, 280), _live: true }));
      }
      c.proposals = Array.from(map.values()).sort((a, b) => b.id - a.id);

      // Live tallies and validator votes for voting proposals
      const votingNow = c.proposals.filter((p) => p.status === "voting");
      await Promise.all(votingNow.map(async (p) => {
        try {
          const r = await cl.gov("proposals/" + p.id + "/tally");
          p.liveTally = G.tallyOf(r.json.tally);
        } catch (e) {}
        try {
          const vs = [];
          let next = null;
          for (let i = 0; i < 20; i++) {
            const r = await cl.gov("proposals/" + p.id + "/votes?pagination.limit=500" + (next ? "&pagination.key=" + encodeURIComponent(next) : ""));
            vs.push(...(r.json.votes || []));
            next = r.json.pagination && r.json.pagination.next_key;
            if (!next) break;
          }
          const m = {};
          for (const v of vs) {
            const ch = G.voteChoice(v);
            m[v.voter] = ch.weighted ? { c: "split", s: ch.split } : ch.choice;
          }
          c.votes[p.id] = { capturedAt: new Date().toISOString(), height: c.height, bonded: c.bonded, final: false, tally: p.liveTally || null, count: vs.length, validators: m, live: true };
        } catch (e) {}
      }));

      // Validators and community pool change slowly; refresh from chain too, tolerate failure.
      try {
        const vals = [];
        let next = null;
        for (let i = 0; i < 5; i++) {
          const j = await cl.get("/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=200" + (next ? "&pagination.key=" + encodeURIComponent(next) : ""));
          vals.push(...(j.validators || []));
          next = j.pagination && j.pagination.next_key;
          if (!next) break;
        }
        if (vals.length) {
          c.validators = vals.map((v) => ({
            oper: v.operator_address, account: root.TG_BECH32.valoperToAccount(v.operator_address),
            moniker: (v.description && v.description.moniker) || v.operator_address,
            tokens: Number(v.tokens), jailed: !!v.jailed
          })).sort((a, b) => b.tokens - a.tokens).map((v, i) => Object.assign(v, { rank: i + 1 }));
        }
      } catch (e) {}
      try {
        const cp = (await cl.get("/cosmos/distribution/v1beta1/community_pool")).pool || [];
        const labels = new Map(c.communityPool.map((x) => [x.denom, x.symbol]));
        c.communityPool = cp.map((x) => ({ denom: x.denom, symbol: labels.get(x.denom) || (x.denom.startsWith("ibc/") || x.denom.startsWith("factory/") ? x.denom.slice(0, 12) + "…" : x.denom), amount: x.amount }));
      } catch (e) {}

      c.live = { ok: true, at: new Date().toISOString(), error: null, lcd: cl.state.active, govVersion: cl.state.govVersion, ms: Date.now() - t0 };
    } catch (e) {
      c.live = { ok: false, at: c.live.at, error: e.message, lcd: c.client.state.active, govVersion: c.client.state.govVersion };
    }
    return c.live;
  }

  async function refreshPrices() {
    try {
      const j = await root.TG_LCD.fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=terra-luna-2,terra-luna,usd-coin,tether,terrausd,binancecoin,osmosis&vs_currencies=usd", 12000);
      const out = {};
      for (const k of Object.keys(j)) out[k] = j[k].usd;
      for (const c of Object.values(chains)) c.prices = out;
      return true;
    } catch (e) { return false; }
  }

  async function refreshLive() {
    await Promise.all([...Object.values(chains).map(refreshChain), refreshPrices()]);
  }

  // Full proposal detail: texts snapshot first, then live chain for freshness.
  async function proposalDetail(key, id) {
    const c = chains[key];
    let base = null;
    try { const t = await loadTexts(key); base = t.get(Number(id)) || null; } catch (e) {}
    try {
      const r = await c.client.gov("proposals/" + id);
      const p = G.normalizeProposal(r.json.proposal);
      return Object.assign({}, base || {}, p, { detailSource: "chain" });
    } catch (e) {
      if (base) return Object.assign({}, base, { detailSource: "snapshot" });
      const p = c.proposals.find((q) => q.id === Number(id));
      if (p) return Object.assign({}, p, { detailSource: "list" });
      throw e;
    }
  }

  async function voterVote(key, proposalId, address) {
    const c = chains[key];
    try {
      const r = await c.client.gov("proposals/" + proposalId + "/votes/" + address, "proposals/" + proposalId + "/votes/" + address);
      const v = r.json.vote;
      if (!v) return null;
      const ch = G.voteChoice(v);
      return ch.weighted ? "split" : ch.choice;
    } catch (e) {
      if (e.status && e.status < 500) return null;
      throw e;
    }
  }

  const api = { chains, loadSnapshots, refreshLive, loadTexts, proposalDetail, voterVote };
  root.TG_DATA = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
