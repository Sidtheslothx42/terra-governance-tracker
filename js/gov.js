// Governance model: normalises gov v1 and v1beta1 responses, computes tallies, turnout and outcome signals.
// Pure functions, shared by the browser and the Node snapshot builder.
(function (root) {
  "use strict";

  const STATUS = {
    PROPOSAL_STATUS_DEPOSIT_PERIOD: "deposit",
    PROPOSAL_STATUS_VOTING_PERIOD: "voting",
    PROPOSAL_STATUS_PASSED: "passed",
    PROPOSAL_STATUS_REJECTED: "rejected",
    PROPOSAL_STATUS_FAILED: "failed",
    PROPOSAL_STATUS_UNSPECIFIED: "unknown",
    1: "deposit", 2: "voting", 3: "passed", 4: "rejected", 5: "failed"
  };

  const TYPE_LABELS = {
    TextProposal: "Text",
    CommunityPoolSpendProposal: "Community spend",
    MsgCommunityPoolSpend: "Community spend",
    SoftwareUpgradeProposal: "Upgrade",
    MsgSoftwareUpgrade: "Upgrade",
    MsgCancelUpgrade: "Cancel upgrade",
    ParameterChangeProposal: "Params",
    ClientUpdateProposal: "IBC client",
    MsgRecoverClient: "IBC recovery",
    MsgUpdateClient: "IBC client",
    MsgMigrateContract: "Contract migrate",
    MigrateContractProposal: "Contract migrate",
    MsgUpdateAdmin: "Contract admin",
    UpdateAdminProposal: "Contract admin",
    MsgClearAdmin: "Contract admin",
    MsgExecuteContract: "Contract execute",
    ExecuteContractProposal: "Contract execute",
    MsgStoreCode: "Code upload",
    StoreCodeProposal: "Code upload",
    MsgAddCodeUploadParamsAddresses: "Upload whitelist",
    MsgRemoveCodeUploadParamsAddresses: "Upload whitelist",
    MsgUpdateParams: "Params",
    MsgCreateAlliance: "Alliance",
    MsgCreateAllianceProposal: "Alliance",
    MsgUpdateAlliance: "Alliance",
    MsgDeleteAlliance: "Alliance",
    MsgUpdateInstantiateConfig: "Code access",
    AddBurnTaxExemptionAddressProposal: "Tax exemption",
    MsgSend: "Transfer",
    MsgExec: "Authz exec"
  };

  function shortType(t) {
    if (!t) return "";
    const parts = String(t).split(".");
    return parts[parts.length - 1];
  }

  function typeLabel(t) {
    const s = shortType(t);
    if (TYPE_LABELS[s]) return TYPE_LABELS[s];
    return s.replace(/^Msg/, "").replace(/Proposal$/, "").replace(/([a-z])([A-Z])/g, "$1 $2") || "Other";
  }

  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }

  function tallyOf(t) {
    t = t || {};
    const yes = num(t.yes != null ? t.yes : t.yes_count);
    const no = num(t.no != null ? t.no : t.no_count);
    const veto = num(t.veto != null ? t.veto : t.no_with_veto_count != null ? t.no_with_veto_count : t.no_with_veto);
    const abstain = num(t.abstain != null ? t.abstain : t.abstain_count);
    return { yes, no, veto, abstain, total: yes + no + veto + abstain };
  }

  // Accepts a v1 or v1beta1 proposal and returns a compact, version-neutral object.
  function normalizeProposal(p) {
    if (!p) return null;
    const v1 = p.id != null;
    const id = Number(v1 ? p.id : p.proposal_id);
    let title = p.title || "";
    let summary = p.summary || "";
    let types = [];
    let messages = [];
    if (v1) {
      messages = p.messages || [];
      for (const m of messages) {
        if (m["@type"] === "/cosmos.gov.v1.MsgExecLegacyContent" && m.content) {
          types.push(m.content["@type"]);
          if (!title && m.content.title) title = m.content.title;
          if (!summary && m.content.description) summary = m.content.description;
        } else {
          types.push(m["@type"]);
        }
      }
      if (!messages.length && p.metadata) {
        // Legacy text proposals migrated without messages keep title/summary in metadata JSON.
        try { const md = JSON.parse(p.metadata); if (!title && md.title) title = md.title; if (!summary && md.description) summary = md.description; } catch (e) {}
      }
    } else {
      const c = p.content || {};
      types = [c["@type"]];
      title = c.title || title;
      summary = c.description || summary;
      messages = [c];
    }
    if (!title) title = "Proposal #" + id;
    const status = STATUS[p.status] || "unknown";
    const tally = tallyOf(p.final_tally_result);
    return {
      id, title: String(title).trim(), summary: String(summary || ""),
      status, rawStatus: p.status,
      types: types.map(shortType),
      typeLabels: Array.from(new Set(types.map(typeLabel))),
      messages,
      submit: p.submit_time, depositEnd: p.deposit_end_time,
      voteStart: p.voting_start_time, voteEnd: p.voting_end_time,
      deposit: p.total_deposit || [],
      tally,
      proposer: p.proposer || "",
      expedited: !!p.expedited,
      failedReason: p.failed_reason || "",
      metadata: typeof p.metadata === "string" ? p.metadata : ""
    };
  }

  function normalizeParams(j) {
    const p = (j && j.params) || {};
    const t = (j && j.tally_params) || {};
    const v = (j && j.voting_params) || {};
    const d = (j && j.deposit_params) || {};
    const dur = (s) => { if (!s) return 0; const m = String(s).match(/^([\d.]+)s$/); return m ? Number(m[1]) : 0; };
    const pick = (a, b) => (a != null && a !== "" && a !== "0s" ? a : b);
    return {
      quorum: num(pick(p.quorum, t.quorum)),
      threshold: num(pick(p.threshold, t.threshold)),
      vetoThreshold: num(pick(p.veto_threshold, t.veto_threshold)),
      votingPeriod: dur(pick(p.voting_period, v.voting_period)),
      maxDepositPeriod: dur(pick(p.max_deposit_period, d.max_deposit_period)),
      minDeposit: (p.min_deposit && p.min_deposit.length ? p.min_deposit : d.min_deposit) || [],
      expeditedVotingPeriod: dur(p.expedited_voting_period),
      expeditedThreshold: num(p.expedited_threshold),
      expeditedMinDeposit: p.expedited_min_deposit || [],
      burnVoteVeto: !!p.burn_vote_veto
    };
  }

  // Vote option from a v1 or v1beta1 vote. Weighted votes return the heaviest option plus the split.
  const OPT = { VOTE_OPTION_YES: "yes", VOTE_OPTION_ABSTAIN: "abstain", VOTE_OPTION_NO: "no", VOTE_OPTION_NO_WITH_VETO: "veto", 1: "yes", 2: "abstain", 3: "no", 4: "veto" };
  function voteChoice(v) {
    if (!v) return null;
    if (v.options && v.options.length) {
      const split = {};
      let best = null;
      for (const o of v.options) {
        const k = OPT[o.option] || "other";
        split[k] = (split[k] || 0) + num(o.weight);
        if (!best || split[k] > split[best]) best = k;
      }
      const weighted = v.options.length > 1;
      return { choice: weighted ? "split" : best, split, weighted };
    }
    return { choice: OPT[v.option] || "other", split: null, weighted: false };
  }

  // Outcome analysis for a proposal.
  // bonded: bonded stake in uluna at (or near) the tally time; null if unknown.
  function analyse(p, params, bonded, now) {
    now = now || Date.now();
    const t = p.liveTally || p.tally;
    const turnout = bonded ? t.total / bonded : null;
    const decisive = t.yes + t.no + t.veto;
    const yesShare = decisive ? t.yes / decisive : 0;
    const vetoShare = t.total ? t.veto / t.total : 0;
    const threshold = p.expedited && params.expeditedThreshold ? params.expeditedThreshold : params.threshold;
    const quorumMet = turnout != null ? turnout >= params.quorum : null;
    const vetoed = vetoShare >= params.vetoThreshold && t.total > 0;
    const passing = decisive > 0 && yesShare > threshold && !vetoed;
    let signal = null;
    if (p.status === "voting") {
      if (turnout == null) signal = passing ? "lean-pass" : "lean-fail";
      else if (quorumMet && passing) signal = "pass";
      else if (quorumMet && !passing) signal = "fail";
      else signal = passing ? "needs-quorum" : "lean-fail";
    }
    let outcome = p.status;
    if (p.status === "rejected" && vetoed) outcome = "vetoed";
    if (p.status === "rejected" && quorumMet === false) outcome = "no-quorum";
    const end = Date.parse(p.status === "deposit" ? p.depositEnd : p.voteEnd);
    return {
      tally: t, turnout, yesShare, vetoShare, threshold, quorumMet, vetoed, passing, signal, outcome,
      msLeft: isFinite(end) ? end - now : null
    };
  }

  function depositProgress(p, params) {
    const min = (params.minDeposit || []).find((c) => c.denom === "uluna") || (params.minDeposit || [])[0];
    const need = min ? num(min.amount) : 0;
    const have = (p.deposit || []).filter((c) => !min || c.denom === min.denom).reduce((s, c) => s + num(c.amount), 0);
    return { have, need, pct: need ? Math.min(100, (have / need) * 100) : 0 };
  }

  const api = { STATUS, normalizeProposal, normalizeParams, tallyOf, voteChoice, analyse, depositProgress, typeLabel, shortType };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TG_GOV = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
