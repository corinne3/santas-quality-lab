/* Santa's Quality Lab — statistics helpers (browser side).
 * The Python package `lab/spc.py` holds the reference implementation used by the
 * LangGraph elves; this file mirrors it so the game also works offline
 * (GitHub Pages). Both are checked against the same fixtures in CI.
 */
(function (global) {
  "use strict";

  // Seeded RNG (mulberry32) so a game can be replayed with ?seed=...
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Inverse standard normal CDF (Acklam's rational approximation).
  function normInv(p) {
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687,
      138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866,
      66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838,
      -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996,
      3.754408661907416];
    const pl = 0.02425;
    let q, r;
    if (p < pl) {
      q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p <= 1 - pl) {
      q = p - 0.5; r = q * q;
      return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }

  // Defective parts per million and short-term sigma level (1.5 sigma shift).
  function sigmaLevel(defective, units) {
    if (units <= 0) return { ppm: 0, sigma: 6 };
    const ppm = (defective / units) * 1e6;
    const yieldFrac = Math.min(Math.max(1 - defective / units, 1e-9), 1 - 3.4e-6);
    const sigma = Math.min(6, normInv(yieldFrac) + 1.5);
    return { ppm: ppm, sigma: sigma };
  }

  // p-chart against a known historical standard p0 (Phase II monitoring).
  function pChart(points, p0) {
    // points: [{label, n, d}]
    const out = points.map(function (pt) {
      const s = Math.sqrt(p0 * (1 - p0) / pt.n);
      return {
        label: pt.label, n: pt.n, d: pt.d, p: pt.d / pt.n,
        ucl: p0 + 3 * s, lcl: Math.max(0, p0 - 3 * s), s1: p0 + s, s2: p0 + 2 * s,
        z: (pt.d / pt.n - p0) / s
      };
    });
    return { center: p0, points: out, rules: westernElectric(out) };
  }

  // Western Electric rules, upper side only (we only care about MORE defects).
  function westernElectric(pts) {
    const hits = [];
    const z = pts.map(function (p) { return p.z; });
    for (let i = 0; i < z.length; i++) {
      if (z[i] > 3) hits.push({ rule: 1, index: i, text: "1 point above UCL (3σ)" });
      if (i >= 2) {
        const w = z.slice(i - 2, i + 1).filter(function (v) { return v > 2; }).length;
        if (w >= 2 && z[i] > 2) hits.push({ rule: 2, index: i, text: "2 of 3 points above 2σ" });
      }
      if (i >= 4) {
        const w = z.slice(i - 4, i + 1).filter(function (v) { return v > 1; }).length;
        if (w >= 4 && z[i] > 1) hits.push({ rule: 3, index: i, text: "4 of 5 points above 1σ" });
      }
      if (i >= 7) {
        if (z.slice(i - 7, i + 1).every(function (v) { return v > 0; }))
          hits.push({ rule: 4, index: i, text: "8 points in a row above centre line" });
      }
    }
    return hits;
  }

  // Pareto of confirmed defects, sorted, with cumulative %.
  function pareto(counts) {
    const rows = Object.keys(counts).map(function (k) { return { key: k, count: counts[k] }; })
      .filter(function (r) { return r.count > 0; })
      .sort(function (a, b) { return b.count - a.count; });
    const total = rows.reduce(function (s, r) { return s + r.count; }, 0);
    let cum = 0;
    rows.forEach(function (r) { cum += r.count; r.cum = total ? cum / total : 0; });
    return { rows: rows, total: total };
  }

  global.SQL = global.SQL || {};
  global.SQL.stats = { makeRng: makeRng, normInv: normInv, sigmaLevel: sigmaLevel,
    pChart: pChart, westernElectric: westernElectric, pareto: pareto };
})(window);
