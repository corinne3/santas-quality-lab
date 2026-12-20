/* Santa's Quality Lab — "local elves": a rules-only fallback used when the
 * LangGraph backend is not running (e.g. on GitHub Pages). Same contract as
 * the backend API: analyzeRound(payload) -> report, decide(id, decision), finalReport(summary).
 */
(function (global) {
  "use strict";
  const S = global.SQL.stats, D = global.SQL.art.DEFECTS;

  const WHYS = {
    Machine: ["Grey smears on the paint", "The paint nozzle sprays unevenly",
      "The nozzle is partly clogged", "Nozzle cleaning was skipped this week",
      "No preventive-maintenance slot in the Christmas rush schedule"],
    Manpower: ["Parts are missing on assembled toys", "Elves skip a step at the assembly bench",
      "New seasonal elves are on the bench", "They had a 5-minute induction only",
      "No standard work sheet at the bench"],
    Material: ["Wooden parts are cracked", "The wood is too dry and brittle",
      "A new batch of pine arrived", "The supplier changed its drying process",
      "Incoming material inspection was paused"],
    Method: ["Toys carry the wrong tag", "Tags are printed from an old list",
      "The naughty/nice list update was not loaded", "The update procedure is manual",
      "No checklist for list changeover"],
    Environment: ["Frost patches on toys", "Toys wait near the open stable door",
      "The buffer zone moved next to the reindeer stable", "Layout changed to make room",
      "No temperature check in the layout-change procedure"],
    Measurement: ["Many good toys end up in the reject bin", "The scale reads them below 390 g",
      "Re-weighed on the reference scale, they are fine: the scale is biased",
      "The scale was moved and never recalibrated", "No calibration schedule and no Gage R&R study"],
    Unclear: ["The chart crossed an alarm limit", "But the defects are spread over several causes",
      "No single cause explains half of them", "Rule-based charts also raise false alarms (about 1 round in 50)",
      "Watch the next round before acting"],
    Inspection: ["Good toys end up in the reject bin", "The scale agrees with the reference: toys are fine",
      "The inspector rejects on doubt", "The defect catalogue is not at the station",
      "No visual standard (boundary samples) for inspectors"]
  };

  function buildPoints(toys) {
    const map = {};
    toys.forEach(function (t) {
      const k = t.round + "." + t.subgroup;
      if (!map[k]) map[k] = { label: "R" + t.round + "-" + (t.subgroup + 1), round: t.round, sub: t.subgroup, n: 0, d: 0, f: 0 };
      map[k].n++;
      if (t.defect) map[k].d++;                       // defective toys made (bin + sleigh audit)
      if (t.ejected && !t.defect) map[k].f++;
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return a.round - b.round || a.sub - b.sub; });
  }

  // p-chart whose rules restart after every corrective action (line stop):
  // each stop starts a new segment. Signals from earlier segments are kept but
  // marked "handled" so the chart remembers what happened.
  function chartFrom(pts, key, p0, stops, round) {
    const P = pts.map(function (p) { return { label: p.label, n: p.n, d: p[key] }; });
    const chart = S.pChart(P, p0);
    const cuts = [0];
    (stops || []).forEach(function (st) {
      const i = pts.findIndex(function (p) { return p.round > st.round; });
      if (i > 0) cuts.push(i);
    });
    cuts.push(pts.length);
    chart.rules = [];
    for (let k = 0; k < cuts.length - 1; k++) {
      const a = cuts[k], b = cuts[k + 1], last = k === cuts.length - 2;
      S.pChart(P.slice(a, b), p0).rules.forEach(function (h) {
        chart.rules.push({ rule: h.rule, index: h.index + a, text: h.text, handled: !last });
      });
    }
    const first = pts.findIndex(function (p) { return p.round === round; });
    chart.newHits = chart.rules.filter(function (h) { return !h.handled && h.index >= first; });
    chart.windowStart = cuts[cuts.length - 2];
    return chart;
  }

  function pct(v) { return Math.round(100 * v) + "%"; }

  function analyzeRound(payload) {
    const pts = buildPoints(payload.toys), stops = payload.stops || [];
    const chart = chartFrom(pts, "d", payload.p0, stops, payload.round);
    const chartFr = chartFrom(pts, "f", payload.p0_false, stops, payload.round);
    const cur = payload.toys.filter(function (t) { return t.round === payload.round; });
    const counts = {};
    let caughtPlayer = 0, caughtScale = 0, escaped = 0;
    cur.forEach(function (t) {
      if (!t.defect) return;
      const c = D[t.defect].cause; counts[c] = (counts[c] || 0) + 1;   // Pareto: all defects made
      if (!t.ejected) escaped++; else if (t.ejected_by === "scale") caughtScale++; else caughtPlayer++;
    });
    let falseRejects = 0, frPlayer = 0, frScale = 0, byScale = 0, byPlayer = 0;
    const diffs = [];
    cur.forEach(function (t) {
      if (!t.ejected) return;
      if (t.ejected_by === "scale") byScale++; else byPlayer++;
      if (!t.defect) { falseRejects++; if (t.ejected_by === "scale") frScale++; else frPlayer++; }
      if (t.reference_g != null) diffs.push(t.reading_g - t.reference_g);
    });
    // Scale bias from the reference re-weigh of the reject bin, with a 95 % interval.
    const nb = diffs.length;
    const bias = nb ? diffs.reduce(function (a, b) { return a + b; }, 0) / nb : 0;
    const sd = nb > 1 ? Math.sqrt(diffs.reduce(function (a, d) { return a + (d - bias) * (d - bias); }, 0) / (nb - 1)) : 0;
    const half = nb > 1 ? 2 * sd / Math.sqrt(nb) : null;
    const tol = payload.spec_g ? payload.spec_g.usl - payload.spec_g.lsl : 20;
    const limit = 0.25 * tol;                           // bias allowed: 25 % of tolerance
    const biasSuspect = nb >= 3 && Math.abs(bias) >= limit && Math.abs(bias) - half > 0;
    const biasText = nb < 2
      ? "Scale check: not enough toys in the bin to estimate a bias."
      : "Scale check (reference re-weigh of the bin): bias " + (bias >= 0 ? "+" : "") + bias.toFixed(1) + " g ± " + half.toFixed(1) +
        " g (n = " + nb + "); limit ±" + limit.toFixed(0) + " g = 25% of the " + tol + " g tolerance → " +
        (biasSuspect ? "SCALE SUSPECT." : "scale OK.");

    const par = S.pareto(counts);
    const defSignal = chart.newHits.length > 0, frSignal = chartFr.newHits.length > 0;
    const signal = defSignal || frSignal;
    let top = null, share = null, why = null;
    if (frSignal && biasSuspect) { top = "Measurement"; why = "the scale reads " + bias.toFixed(1) + " g off the reference"; }
    else if (defSignal && par.rows[0]) {
      top = par.rows[0].key; share = par.rows[0].count / par.total;
      // name a cause only if it clearly dominates: ≥ 50 % of the defects and no tie with the 2nd
      const dominant = share >= 0.5 && (par.rows.length < 2 || par.rows[0].count > par.rows[1].count);
      if (!dominant) { why = par.rows[0].key; top = "Unclear"; }
    }
    else if (frSignal) { top = "Inspection"; why = "good toys are rejected although the scale is accurate"; }
    const hits = chart.newHits.map(function (h) { return "defects: " + h.text; })
      .concat(chartFr.newHits.map(function (h) { return "false rejects: " + h.text; }))
      .filter(function (v, i, a) { return a.indexOf(v) === i; });

    // Explicit SPC message: which window is judged, with the numbers.
    const ws = pts[chart.windowStart];
    const lastStop = stops.length ? stops[stops.length - 1] : null;
    const windowText = lastStop
      ? "Window: since the " + (lastStop.cause && lastStop.cause !== "Unclear" ? lastStop.cause + " fix" : "line stop") + " after round " + lastStop.round + " (" + (ws.round === payload.round ? "round " + ws.round : "rounds " + ws.round + "–" + payload.round) + ")."
      : "Window: whole history (" + (payload.round === 1 ? "round 1" : "rounds 1–" + payload.round) + ").";
    const curIdx = pts.map(function (p, i) { return p.round === payload.round ? i : -1; }).filter(function (i) { return i >= 0; });
    const vals = function (c) { return curIdx.map(function (i) { return pct(c.points[i].p); }).join(", "); };
    const ucl = function (c) { return curIdx.length ? pct(c.points[curIdx[0]].ucl) : "–"; };
    const numbers = "Round " + payload.round + ": defects " + vals(chart) + " (UCL " + ucl(chart) + "); good toys rejected " +
      vals(chartFr) + " (UCL " + ucl(chartFr) + ").";
    const handledTxt = chart.rules.concat(chartFr.rules).some(function (h) { return h.handled; })
      ? " Earlier out-of-control points were handled by the line stop (shown hollow)." : "";

    const report = {
      thread_id: payload.game_id + "-r" + payload.round,
      source: "local rules",
      round: payload.round,
      chart: chart, chart_false: chartFr,
      pareto: par,
      false_rejects: falseRejects,
      inspection: { caught_by_player: caughtPlayer, caught_by_scale: caughtScale, escaped: escaped,
        efficiency: (caughtPlayer + caughtScale + escaped) ? (caughtPlayer + caughtScale) / (caughtPlayer + caughtScale + escaped) : null },
      rejects: { by_player: byPlayer, by_scale: byScale, false_by_player: frPlayer, false_by_scale: frScale },
      scale_bias_g: Math.round(bias * 10) / 10, scale_bias_ci_g: half, scale_suspect: biasSuspect,
      signal: signal,
      rules_triggered: hits,
      inspector: "Inspector Elf: sleigh audit found " + escaped + " defective toy(s) shipped. " + (byPlayer + byScale) + " toy" + (byPlayer + byScale === 1 ? "" : "s") + " in the reject bin (" + byPlayer + " by you, " + byScale +
        " by the scale). " + par.total + " defective made in total (bin + sleigh), " + falseRejects + " good (" + frPlayer + " by you, " + frScale + " by the scale). " + biasText,
      spc: "SPC Elf — " + windowText + " " + numbers + " " +
        (signal ? "OUT OF CONTROL: " + hits.join("; ") + ". The Root-Cause Elf investigates."
                : "No rule triggered → in statistical control, common-cause noise only. Keep running.") + handledTxt,
      rca: signal && top ? {
        top_cause: top,
        share: share,
        whys: WHYS[top],
        narrative: top === "Unclear"
          ? "Root-Cause Elf: Unclear — no single cause stands out (the biggest, " + why + ", is only " + Math.round(100 * share) +
            "% of this round's defects). Possibly a false alarm: keep running and watch the next round."
          : "Root-Cause Elf: " + (share != null
            ? top + " accounts for " + Math.round(100 * share) + "% of this round's defects."
            : top + " — the problem is not the toys: " + why + ".") +
            " Five whys point to: " + WHYS[top][4].charAt(0).toLowerCase() + WHYS[top][4].slice(1) + "."
      } : null,
      recommendation: signal ? (top === "Unclear" ? "watch" : "stop") : "continue",
      awaiting_santa: signal
    };
    return Promise.resolve(report);
  }

  const FIX = { Machine: "clean and service the paint machine", Manpower: "retrain the seasonal elves",
    Material: "quarantine the dry pine batch", Method: "reload the naughty/nice list", Environment: "move the buffer zone back to the warm side",
    Measurement: "recalibrate the scale (and plan a Gage R&R)", Inspection: "put boundary samples at the inspection station",
    Unclear: "look everywhere, but find nothing specific to fix" };

  function decide(threadId, decision, report) {
    const cause = report && report.rca ? report.rca.top_cause : null;
    return Promise.resolve({
      thread_id: threadId,
      decision: decision,
      fix_cause: decision === "stop" ? cause : null,
      note: decision === "stop"
        ? "Santa stops the line. The elves " + (cause ? FIX[cause] : "investigate") + "."
        : "Santa keeps the line running. Ho ho... hope that was right!"
    });
  }

  function finalReport(s) {
    const verdict = s.sigma >= 4 ? "a proud Black Belt season" : s.sigma >= 3 ? "a decent season, with room to improve" : "a season for a serious kaizen";
    return Promise.resolve({
      source: "local rules",
      letter: "Dear Mrs Claus,\n\nThis year the workshop delivered " + s.delivered + " toys with " +
        s.escaped + " defective ones reaching children (" + Math.round(s.ppm).toLocaleString("en") +
        " ppm, " + s.sigma.toFixed(1) + " sigma). Inspection scrapped " + s.caught + " defective toys and " + s.false_rejects + " good ones by mistake — " + verdict + ". " +
        (s.drift_fixed ? "The elves found the " + s.drift_cause + " problem and we fixed it in round " + s.fixed_round + "." :
          "A hidden " + s.drift_cause + " problem was never fixed: inspection kept the children safe, but we paid for it in scrap. Next year we fix causes, not symptoms.") +
        (s.drift_cause === "Measurement" ? " Lesson learned: before judging the toys, check the instrument." : "") +
        "\n\nHo ho ho,\nSanta, Quality Manager"
    });
  }

  global.SQL.localElves = { analyzeRound: analyzeRound, decide: decide, finalReport: finalReport, WHYS: WHYS };
})(window);
