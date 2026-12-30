// Playwright smoke test + screenshots. Usage: node test/shots.mjs [baseUrl]
import { chromium } from "./tools/node_modules/playwright/index.mjs";
import fs from "fs";
const base = process.argv[2] || "http://127.0.0.1:8817/";
const out = new URL("./shots/", import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const report = [];
async function page(width, url) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 }, deviceScaleFactor: 1, isMobile: width < 600, hasTouch: width < 600 });
  const p = await ctx.newPage();
  const errors = [];
  p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200)); });
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("requestfailed", (r) => { if (!/coingecko/.test(r.url())) errors.push("requestfailed: " + r.url() + " " + (r.failure() && r.failure().errorText)); });
  await p.goto(url, { waitUntil: "networkidle", timeout: 90000 });
  await p.waitForTimeout(2500);
  return { ctx, p, errors };
}
async function overflow(p) {
  return p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
}
const views = [
  ["overview", "#overview"], ["proposals", "#proposals"], ["validators", "#validators"], ["history", "#history"], ["myvotes", "#myvotes"], ["alerts", "#alerts"]
];
for (const width of [1440, 390]) {
  for (const chain of ["both", "luna", "lunc"]) {
    for (const [name, hash] of views) {
      if (chain === "both" && !["overview", "history"].includes(name)) continue;
      const { ctx, p, errors } = await page(width, base + "?chain=" + chain + hash + "/" + chain);
      await p.evaluate((c) => { localStorage.setItem("tg_chain", c); }, chain);
      await p.reload({ waitUntil: "networkidle" });
      await p.waitForTimeout(2000);
      const ov = await overflow(p);
      const file = name + "-" + chain + "-" + width + ".png";
      await p.screenshot({ path: out + file, fullPage: true });
      report.push({ file, errors, overflow: ov.sw > ov.cw + 1 ? ov : null });
      await ctx.close();
    }
  }
  // proposal drawer: latest proposal per chain
  for (const [chain, id] of [["luna", 4872], ["lunc", 12243]]) {
    const { ctx, p, errors } = await page(width, base + "#proposal/" + chain + "/" + id);
    const ov = await overflow(p);
    const file = "proposal-" + chain + "-" + id + "-" + width + ".png";
    await p.screenshot({ path: out + file });
    const drawerText = await p.evaluate(() => (document.getElementById("drawerTitle") || {}).textContent);
    report.push({ file, errors, overflow: ov.sw > ov.cw + 1 ? ov : null, drawerText });
    await ctx.close();
  }
  // embed mode
  {
    const { ctx, p, errors } = await page(width, base + "?embed=1#overview/both");
    const ov = await overflow(p);
    const embed = await p.evaluate(() => ({ cls: document.documentElement.classList.contains("embed"), topbar: getComputedStyle(document.querySelector(".topbar")).display, brand: !!document.querySelector(".embed-brand") }));
    const file = "embed-" + width + ".png";
    await p.screenshot({ path: out + file });
    report.push({ file, errors, overflow: ov.sw > ov.cw + 1 ? ov : null, embed });
    await ctx.close();
  }
}
await browser.close();
for (const r of report) console.log(JSON.stringify(r));
const bad = report.filter((r) => r.errors.length || r.overflow);
console.log(bad.length ? "ISSUES " + bad.length : "ALL OK");
