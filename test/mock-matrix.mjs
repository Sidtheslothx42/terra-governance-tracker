import { chromium } from "./tools/node_modules/playwright/index.mjs";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
for (const width of [1440, 390]) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 }, isMobile: width < 600 });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await p.goto("http://127.0.0.1:8817/#validators/luna", { waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    const D = TG_DATA.chains.luna;
    const src = D.proposals.find((q) => q.id === 4872);
    const end = new Date(Date.now() + 2.5 * 86400e3).toISOString();
    const fake = Object.assign({}, src, { id: 9999, title: "[test] mock voting proposal", status: "voting", voteEnd: end, liveTally: { yes: 6e13, no: 1e13, veto: 2e12, abstain: 5e12, total: 7.7e13 } });
    D.proposals.unshift(fake);
    const m = {};
    D.validators.forEach((v, i) => { if (i % 3 !== 0) m[v.account] = ["yes", "no", "abstain", "veto"][i % 4]; });
    D.votes[9999] = { capturedAt: new Date().toISOString(), live: true, final: false, validators: m, bonded: D.bonded };
    TG_APP.state.chain = "luna";
    TG_APP.render();
  });
  await p.waitForTimeout(500);
  await p.screenshot({ path: "shots/mock-matrix-luna-" + width + ".png", fullPage: true });
  const txt = await p.evaluate(() => document.querySelector(".matrix") ? document.querySelector(".matrix").innerText.slice(0, 400) : "NO MATRIX");
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log(width, JSON.stringify({ errors, ov, txt }));
  await ctx.close();
}
await browser.close();
