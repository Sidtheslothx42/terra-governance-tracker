// Small SVG chart helpers: donut, stacked monthly bars, trend line, tally bar. No dependencies.
(function (root) {
  "use strict";
  const F = root.TG_FMT;
  const esc = F.esc;

  function donut(parts, opts) {
    opts = opts || {};
    const size = opts.size || 150, r = size / 2 - 12, cx = size / 2, cy = size / 2, sw = opts.stroke || 16;
    const total = parts.reduce((s, p) => s + p.value, 0);
    let a0 = -Math.PI / 2;
    let paths = "";
    if (!total) paths = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#232a3a" stroke-width="' + sw + '"/>';
    for (const p of parts) {
      if (!p.value || !total) continue;
      const frac = p.value / total;
      const a1 = a0 + frac * Math.PI * 2;
      if (frac >= 0.9999) {
        paths += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + p.color + '" stroke-width="' + sw + '"/>';
      } else {
        const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
        const large = frac > 0.5 ? 1 : 0;
        paths += '<path d="M' + x0.toFixed(2) + " " + y0.toFixed(2) + " A" + r + " " + r + " 0 " + large + " 1 " + x1.toFixed(2) + " " + y1.toFixed(2) + '" fill="none" stroke="' + p.color + '" stroke-width="' + sw + '"><title>' + esc(p.label) + ": " + p.value + "</title></path>";
      }
      a0 = a1;
    }
    const centre = opts.centre != null ? opts.centre : (total ? Math.round(((parts[0] && parts[0].value) || 0) / total * 100) + "%" : "—");
    return '<svg class="donut" viewBox="0 0 ' + size + " " + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="' + esc(opts.aria || "Donut chart") + '">' + paths +
      '<text x="' + cx + '" y="' + (cy + 2) + '" text-anchor="middle" class="donut-centre">' + esc(centre) + "</text>" +
      (opts.sub ? '<text x="' + cx + '" y="' + (cy + 20) + '" text-anchor="middle" class="donut-sub">' + esc(opts.sub) + "</text>" : "") + "</svg>";
  }

  // rows: [{ label, values: {key: n} }], series: [{key, color, label}]
  function stackedBars(rows, series, opts) {
    opts = opts || {};
    const W = Math.max(320, opts.width || 640), H = opts.height || 200;
    const padL = 30, padB = 26, padT = 8, padR = 6;
    const max = Math.max(1, ...rows.map((r) => series.reduce((s, k) => s + (r.values[k.key] || 0), 0)));
    const nice = niceMax(max);
    const iw = W - padL - padR, ih = H - padT - padB;
    const bw = rows.length ? iw / rows.length : iw;
    let s = "";
    for (let i = 0; i <= 4; i++) {
      const y = padT + ih - (ih * i) / 4;
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" class="grid"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" class="axis">' + fmtNum(nice * i / 4) + "</text>";
    }
    const labelEvery = Math.ceil(rows.length / (opts.maxLabels || 8));
    rows.forEach((r, i) => {
      let y = padT + ih;
      const x = padL + i * bw + bw * 0.15;
      const w = bw * 0.7;
      for (const k of series) {
        const v = r.values[k.key] || 0;
        if (!v) continue;
        const h = (v / nice) * ih;
        y -= h;
        s += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + k.color + '" rx="1.5"><title>' + esc(r.title || r.label) + " · " + esc(k.label) + ": " + v + "</title></rect>";
      }
      if (i % labelEvery === 0 || i === rows.length - 1) s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" class="axis">' + esc(r.label) + "</text>";
    });
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(opts.aria || "Bar chart") + '">' + s + "</svg>";
  }

  // points: [{ x: ms, y: 0..1, label, color }]
  function trend(points, opts) {
    opts = opts || {};
    const W = Math.max(320, opts.width || 640), H = opts.height || 210;
    const padL = 38, padB = 26, padT = 10, padR = 10;
    const iw = W - padL - padR, ih = H - padT - padB;
    if (!points.length) return '<div class="empty small">No turnout data yet.</div>';
    const xs = points.map((p) => p.x);
    let x0 = Math.min(...xs), x1 = Math.max(...xs);
    if (x0 === x1) { x0 -= 86400e3 * 15; x1 += 86400e3 * 15; }
    const ymax = Math.max(opts.ymax || 0, ...points.map((p) => p.y), 0.1) * 1.1;
    const X = (x) => padL + ((x - x0) / (x1 - x0)) * iw;
    const Y = (y) => padT + ih - (y / ymax) * ih;
    let s = "";
    for (let i = 0; i <= 4; i++) {
      const v = (ymax * i) / 4, y = Y(v);
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" class="grid"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" class="axis">' + Math.round(v * 100) + "%</text>";
    }
    for (const ref of opts.refs || []) {
      if (ref.value > ymax) continue;
      const y = Y(ref.value);
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" stroke="' + ref.color + '" stroke-dasharray="4 4" opacity="0.8"/>';
      s += '<text x="' + (W - padR - 2) + '" y="' + (y - 4) + '" text-anchor="end" class="axis" fill="' + ref.color + '">' + esc(ref.label) + "</text>";
    }
    const sorted = points.slice().sort((a, b) => a.x - b.x);
    s += '<polyline fill="none" stroke="' + (opts.color || "#8aa0c8") + '" stroke-width="1.5" opacity="0.55" points="' + sorted.map((p) => X(p.x).toFixed(1) + "," + Y(p.y).toFixed(1)).join(" ") + '"/>';
    for (const p of sorted) {
      s += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="4" fill="' + (p.color || "#8aa0c8") + '" stroke="#0a0d14" stroke-width="1.5"><title>' + esc(p.label) + "</title></circle>";
    }
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const x = x0 + ((x1 - x0) * i) / ticks;
      const d = new Date(x);
      s += '<text x="' + X(x).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 ? "start" : i === ticks ? "end" : "middle") + '" class="axis">' + F.monthLabel(d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0")) + "</text>";
    }
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(opts.aria || "Trend chart") + '">' + s + "</svg>";
  }

  function niceMax(m) {
    const p = Math.pow(10, Math.floor(Math.log10(m)));
    for (const k of [1, 2, 2.5, 4, 5, 8, 10]) if (k * p >= m) return k * p;
    return 10 * p;
  }
  function fmtNum(v) { return v >= 1000 ? (v / 1000).toFixed(1) + "k" : (Math.round(v * 10) / 10).toString(); }

  const api = { donut, stackedBars, trend };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TG_CHARTS = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
