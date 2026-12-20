/* Santa's Quality Lab — p-charts and Pareto drawn in plain SVG. */
(function (global) {
  "use strict";
  const el = global.SQL.art.el;

  // series: [{chart, cls, name}] sharing the same x positions (subgroups).
  function pChartSvg(series, opts) {
    if (!Array.isArray(series)) series = [{ chart: series, cls: "s-def", name: "defects" }];
    opts = opts || {};
    const W = opts.width || 560, H = opts.height || 220, m = { l: 44, r: opts.right || 62, t: 16, b: 30 };
    const svg = el("svg", { viewBox: "0 0 " + W + " " + H, class: "chart", role: "img",
      "aria-label": "p-chart per subgroup" });
    const all = [];
    series.forEach(function (s) { s.chart.points.forEach(function (p) { all.push(Math.max(p.p, p.ucl)); }); });
    const maxP = Math.max(0.3, ...all) * 1.08;
    const pts0 = series[0].chart.points;
    const n = Math.max(pts0.length, 10);
    const x = function (i) { return m.l + (i + 0.5) * (W - m.l - m.r) / n; };
    const y = function (v) { return H - m.b - v / maxP * (H - m.t - m.b); };
    const step = maxP > 0.55 ? 0.2 : 0.1, ticks = [];
    for (let v = 0; v <= maxP + 1e-9; v += step) ticks.push(Math.round(v * 10) / 10);
    ticks.forEach(function (v) {
      el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: "grid" }, svg);
      el("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "tick" }, svg).textContent = Math.round(v * 100) + "%";
    });
    let prev = null;
    pts0.forEach(function (p, i) {
      const r = p.label.split("-")[0];
      if (r !== prev) {
        el("text", { x: x(i), y: H - 10, class: "tick", "text-anchor": "start" }, svg).textContent = r;
        if (i > 0) { const xs = x(i) - (W - m.l - m.r) / n / 2; el("line", { x1: xs, x2: xs, y1: m.t, y2: H - m.b, class: "sep" }, svg); }
        prev = r;
      }
    });
    // corrective actions (line stops) as vertical markers
    (opts.events || []).forEach(function (ev) {
      const i = pts0.findIndex(function (p) { return parseInt(p.label.slice(1), 10) > ev.round; });
      if (i < 0) return;
      const xs = x(i) - (W - m.l - m.r) / n / 2;
      el("line", { x1: xs, x2: xs, y1: m.t - 4, y2: H - m.b, class: "event" }, svg);
      el("text", { x: xs + 3, y: m.t + 6, class: "event-t" }, svg).textContent = ev.cause && ev.cause !== "Unclear" ? "🛑 fix " + ev.cause : "🛑 line stop";
    });
    const labelYs = [];
    series.forEach(function (s) {
      const c = s.chart, pts = c.points;
      if (!pts.length) return;
      el("line", { x1: m.l, x2: W - m.r, y1: y(pts[0].ucl), y2: y(pts[0].ucl), class: "ucl " + s.cls }, svg);
      // keep the UCL labels from overlapping each other
      let ly = y(pts[0].ucl) + 4;
      labelYs.forEach(function (o) { if (Math.abs(ly - o) < 12) ly = o + (ly >= o ? 12 : -12); });
      labelYs.push(ly);
      el("text", { x: W - m.r + 4, y: ly, class: "lim " + s.cls }, svg).textContent = s.name ? "UCL " + s.name : "UCL";
      el("polyline", { points: pts.map(function (p, i) { return x(i) + "," + y(p.p); }).join(" "), class: "series " + s.cls }, svg);
      const flagged = {};
      (c.rules || []).forEach(function (h) { flagged[h.index] = flagged[h.index] === "open" ? "open" : (h.handled ? "handled" : "open"); });
      pts.forEach(function (p, i) {
        const cls = flagged[i] === "open" ? " bad" : flagged[i] === "handled" ? " bad handled" : "";
        const dot = el("circle", { cx: x(i), cy: y(p.p), r: 4.5, class: "pt " + s.cls + cls }, svg);
        el("title", {}, dot).textContent = s.name + " " + p.label + ": " + p.d + "/" + p.n + " = " + (p.p * 100).toFixed(0) + "%" +
          (flagged[i] ? (flagged[i] === "handled" ? " — signal (handled)" : " — SIGNAL") : "");
      });
    });
    return svg;
  }

  function paretoSvg(par, opts) {
    opts = opts || {};
    const W = opts.width || 360, H = opts.height || 220, m = { l: 30, r: 34, t: 16, b: 34 };
    const svg = el("svg", { viewBox: "0 0 " + W + " " + H, class: "chart", role: "img", "aria-label": "Pareto of defect causes" });
    if (!par.rows.length) {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "tick" }, svg).textContent = "No confirmed defects this round 🎉";
      return svg;
    }
    const max = par.rows[0].count;
    const bw = (W - m.l - m.r) / Math.max(5, par.rows.length);
    const y = function (v) { return H - m.b - v / max * (H - m.t - m.b); };
    const yc = function (c) { return H - m.b - c * (H - m.t - m.b); };
    par.rows.forEach(function (r, i) {
      el("rect", { x: m.l + i * bw + 5, y: y(r.count), width: bw - 10, height: H - m.b - y(r.count), class: i === 0 && !opts.noTop ? "bar top" : "bar", rx: 3 }, svg);
      el("text", { x: m.l + i * bw + bw / 2, y: y(r.count) - 4, "text-anchor": "middle", class: "val" }, svg).textContent = r.count;
      el("text", { x: m.l + i * bw + bw / 2, y: H - m.b + 14, "text-anchor": "middle", class: "tick small" }, svg).textContent = r.key;
    });
    if (!opts.noCum) {
      el("polyline", { points: par.rows.map(function (r, i) { return (m.l + i * bw + bw / 2) + "," + yc(r.cum); }).join(" "), class: "cum" }, svg);
      el("line", { x1: m.l, x2: W - m.r, y1: yc(0.8), y2: yc(0.8), class: "grid dashed" }, svg);
      el("text", { x: W - m.r + 3, y: yc(0.8) + 4, class: "lim" }, svg).textContent = "80%";
    }
    return svg;
  }

  global.SQL.charts = { pChartSvg: pChartSvg, paretoSvg: paretoSvg };
})(window);
