import { chromium } from "./tools/node_modules/playwright/index.mjs";
import fs from "fs";
const base = process.argv[2] || "http://127.0.0.1:8817/";
const out = new URL("./shots/", import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const report = [];
async function open(width, url, chain) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 }, deviceScaleFactor: 1, isMobile: width < 600, hasTouch: width < 600 });
  const p = await ctx.newPage();
  const errors = [];
  p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200)); });
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("requestfailed", (r) => { if (!/coingecko/.test(r.url())) errors.push("requestfailed: " + r.url()); });
  await p.goto(url, { waitUntil: "networkidle", timeout: 90000 });
  await p.evaluate((c) => localStorage.setItem("tg_chain", c), chain);
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForTimeout(3000);
  return { ctx, p, errors };
}
const views = [["overview", "#overview"], ["proposals", "#proposals"], ["validators", "#validators"], ["history", "#history"], ["constitution", "#constitution"], ["myvotes", "#myvotes"], ["alerts", "#alerts"]];
for (const width of [1440, 390]) {
  for (const chain of ["both", "luna", "lunc"]) {
    for (const [name, hash] of views) {
      if (chain === "both" && !["overview", "history", "constitution"].includes(name)) continue;
      const { ctx, p, errors } = await open(width, base + hash + "/" + chain, chain);
      const ov = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      const file = name + "-" + chain + "-" + width + ".png";
      await p.screenshot({ path: out + file, fullPage: name !== "constitution" });
      if (name === "constitution") await p.screenshot({ path: out + "constitution-full-" + chain + "-" + width + ".png", fullPage: true });
      report.push({ file, errors, overflow: ov.sw > ov.cw + 1 ? ov : null });
      await ctx.close();
    }
  }
}
// citation chip opens drawer
{
  const { ctx, p, errors } = await open(1440, base + "#constitution/luna", "luna");
  await p.click(".constitution .cite");
  await p.waitForTimeout(2500);
  const drawer = await p.evaluate(() => ({ hidden: document.getElementById("drawer").hidden, title: (document.getElementById("drawerTitle") || {}).textContent || document.getElementById("drawerHead").textContent.slice(0, 80) }));
  await p.screenshot({ path: out + "constitution-drawer-1440.png" });
  report.push({ file: "constitution-drawer-1440.png", errors, drawer });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
