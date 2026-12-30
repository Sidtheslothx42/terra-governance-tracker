// Opt-in browser alerts for new proposals and voting ending within 24h.
// Settings and the "seen" list live in localStorage only. Alerts fire only while this tab is open.
(function (root) {
  "use strict";
  const KEY = "tg_alerts_v1";
  const defaults = { on: false, newProposals: true, ending: true, chains: { luna: true, lunc: true } };
  let settings = JSON.parse(JSON.stringify(defaults));
  try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s) settings = Object.assign(JSON.parse(JSON.stringify(defaults)), s, { chains: Object.assign({}, defaults.chains, s.chains || {}) }); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {} };
  let primed = false;

  function toast(title, body, href) {
    let box = document.getElementById("toastBox");
    if (!box) { box = document.createElement("div"); box.id = "toastBox"; box.className = "toast-box"; box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = '<img src="assets/favicon.svg" alt="" width="22" height="22"><div><b></b><span></span></div><button type="button" aria-label="Dismiss">×</button>';
    t.querySelector("b").textContent = title;
    const sp = t.querySelector("span");
    if (href) { const a = document.createElement("a"); a.href = href; a.textContent = body; sp.appendChild(a); } else sp.textContent = body;
    t.querySelector("button").addEventListener("click", () => t.remove());
    box.appendChild(t);
    setTimeout(() => t.remove(), 15000);
  }

  function notify(title, body, href) {
    if ("Notification" in root && Notification.permission === "granted") {
      try { const n = new Notification(title, { body, icon: "assets/favicon.svg", tag: title + body }); if (href) n.onclick = () => { root.focus(); location.hash = href; }; } catch (e) {}
    }
    toast(title, body, href);
  }

  function check(chains) {
    const F = root.TG_FMT;
    for (const key of Object.keys(chains)) {
      const c = chains[key];
      if (!c.proposals.length) continue;
      if (!settings.seen) settings.seen = {};
      if (!settings.endingSent) settings.endingSent = {};
      const seen = new Set(settings.seen[key] || []);
      const maxId = Math.max(...c.proposals.map((p) => p.id));
      if (!settings.seen[key]) {
        settings.seen[key] = [maxId];
        continue;
      }
      const lastSeen = settings.seen[key][0] || 0;
      for (const p of c.proposals) {
        if (p.id > lastSeen) {
          if (settings.on && settings.newProposals && settings.chains[key]) notify(c.cfg.label + " · new proposal #" + p.id, p.title, "#proposal/" + key + "/" + p.id);
        }
      }
      settings.seen[key] = [Math.max(lastSeen, maxId)];
      for (const p of c.proposals) {
        if (p.status !== "voting") continue;
        const left = Date.parse(p.voteEnd) - Date.now();
        const k = key + ":" + p.id;
        if (left > 0 && left < 86400e3 && !settings.endingSent[k]) {
          settings.endingSent[k] = 1;
          if (settings.on && settings.ending && settings.chains[key] && primed) notify(c.cfg.label + " · voting ends in " + F.countdown(left), "#" + p.id + " " + p.title, "#proposal/" + key + "/" + p.id);
        }
      }
    }
    primed = true;
    save();
  }

  async function enable() {
    settings.on = true;
    save();
    if ("Notification" in root && Notification.permission === "default") {
      try { await Notification.requestPermission(); } catch (e) {}
    }
  }
  function disable() { settings.on = false; save(); }

  root.TG_ALERTS = { settings, save, check, enable, disable, toast, notify };
})(typeof globalThis !== "undefined" ? globalThis : this);
