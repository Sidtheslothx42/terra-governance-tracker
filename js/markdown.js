// Minimal markdown renderer with sanitising: the source is HTML-escaped first, then a safe subset
// of markdown is converted. Links are restricted to http(s) and open in a new tab.
(function (root) {
  "use strict";
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, "$1");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => (/^https?:\/\//i.test(u) ? '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : t));
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, u) => pre + '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + "</a>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/__([^_]+)__/g, "<b>$1</b>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>");
    s = s.replace(/~~([^~]+)~~/g, "<s>$1</s>");
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => "<code>" + codes[Number(i)] + "</code>");
    return s;
  }
  function render(src) {
    if (!src) return '<p class="muted">No description.</p>';
    const lines = esc(String(src).replace(/\r/g, "")).split("\n");
    const out = [];
    let list = null, para = [], inCode = false, code = [];
    const flushP = () => { if (para.length) { out.push("<p>" + inline(para.join("<br>")) + "</p>"); para = []; } };
    const flushL = () => { if (list) { out.push("<" + list.tag + ">" + list.items.map((i) => "<li>" + inline(i) + "</li>").join("") + "</" + list.tag + ">"); list = null; } };
    for (const raw of lines) {
      const line = raw;
      if (/^\s*```/.test(line)) {
        if (inCode) { out.push("<pre><code>" + code.join("\n") + "</code></pre>"); code = []; inCode = false; }
        else { flushP(); flushL(); inCode = true; }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      const h = line.match(/^\s*(#{1,6})\s+(.*)$/);
      if (h) { flushP(); flushL(); const n = Math.min(6, h[1].length + 2); out.push("<h" + n + ">" + inline(h[2]) + "</h" + n + ">"); continue; }
      if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { flushP(); flushL(); out.push("<hr>"); continue; }
      const ul = line.match(/^\s*[-*+]\s+(.*)$/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        flushP();
        const tag = ul ? "ul" : "ol";
        if (!list || list.tag !== tag) { flushL(); list = { tag, items: [] }; }
        list.items.push((ul || ol)[1]);
        continue;
      }
      const bq = line.match(/^\s*&gt;\s?(.*)$/);
      if (bq) { flushP(); flushL(); out.push("<blockquote>" + inline(bq[1]) + "</blockquote>"); continue; }
      if (!line.trim()) { flushP(); flushL(); continue; }
      if (list) flushL();
      para.push(line);
    }
    if (inCode) out.push("<pre><code>" + code.join("\n") + "</code></pre>");
    flushP(); flushL();
    return out.join("\n");
  }
  const api = { render };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TG_MD = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
