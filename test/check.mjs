// Node check of the governance logic and live data snapshots.
// Run: node test/check.mjs
import fs from "fs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
require("../config.js");
require("../js/lcd.js");
const G = require("../js/gov.js");
const B = require("../js/bech32.js");
const F = require("../js/format.js");
const MD = require("../js/markdown.js");

const assert = (c, m) => { if (!c) { console.error("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };

assert(B.valoperToAccount("terravaloper1re2zywqcy5j9a55mzln0c8wya35qluen2w5vnr").startsWith("terra1re2zywqcy5j9a55mzln0c8wya35qluen"), "valoper -> account keeps the same bytes");
assert(B.isTerraAccount("terra1zr5a4asqa7l0994lypjrf8zrzafdxtv6ev9v9l"), "valid terra account accepted");
assert(!B.isTerraAccount("terra1zr5a4asqa7l0994lypjrf8zrzafdxtv6ev9v9m"), "bad checksum rejected");
assert(F.utc("2026-12-29T11:26:22Z") === "29 Dec 2026 11:26 UTC", "UTC formatting");
assert(F.countdown(2 * 86400e3 + 4 * 3600e3 + 60000) === "2d 4h left", "countdown format");
const html = MD.render("<img src=x onerror=alert(1)> [a](javascript:alert(1)) **b**");
assert(!html.includes("<img") && !html.includes("javascript:"), "markdown sanitises html and javascript links");

for (const key of ["luna", "lunc"]) {
  const s = JSON.parse(fs.readFileSync(new URL("../data/" + key + ".json", import.meta.url)));
  const t = JSON.parse(fs.readFileSync(new URL("../data/" + key + "-texts.json", import.meta.url)));
  assert(s.proposals.length > 50, key + " snapshot has proposal history (" + s.proposals.length + ")");
  assert(t.proposals.length === s.proposals.length, key + " texts file covers every proposal");
  assert(s.params.quorum > 0 && s.params.threshold > 0, key + " params present");
  assert(s.validators.length > 10 && s.validators.every((v) => v.account.startsWith("terra1")), key + " validators with account addresses");
  const ids = new Set(s.proposals.map((p) => p.id));
  assert(ids.size === s.proposals.length, key + " proposal ids unique");
  const voting = s.proposals.filter((p) => p.status === "voting");
  console.log("    ", key, "voting:", voting.map((p) => "#" + p.id).join(", ") || "none", "| deposit:", s.proposals.filter((p) => p.status === "deposit").map((p) => "#" + p.id).join(", ") || "none");
  const last = s.proposals.find((p) => p.status !== "voting" && p.status !== "deposit");
  console.log("    ", key, "latest finished #" + last.id, last.status, JSON.stringify(last.title.slice(0, 70)));
  console.log("    ", key, "params", JSON.stringify(s.params));
}

// Live endpoints, including CORS header for browser use.
for (const key of ["luna", "lunc"]) {
  for (const base of globalThis.TG_CONFIG.chains[key].lcds) {
    try {
      const res = await fetch(base + "/cosmos/gov/v1/params/tallying", { headers: { Origin: "https://sidtheslothx42.github.io" } });
      const cors = res.headers.get("access-control-allow-origin");
      assert(res.ok && (cors === "*" || cors === "https://sidtheslothx42.github.io"), key + " " + base + " gov v1 + CORS (" + cors + ")");
    } catch (e) { assert(false, key + " " + base + " " + e.message); }
  }
}
