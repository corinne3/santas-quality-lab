/* Santa's Quality Lab — game loop. */
(function (global) {
  "use strict";
  const S = global.SQL.stats, A = global.SQL.art, C = global.SQL.charts;
  const el = A.el;

  // ---------- configuration ----------
  const params = new URLSearchParams(location.search);
  const CFG = {
    rounds: 5,
    toysPerRound: 40,
    toysAfterStop: 30,          // a line stop costs production time
    subgroup: 20,               // p-chart subgroup size
    p0: 0.075,                  // historical defective rate of the workshop
    p0False: 0.02,              // historical rate of good toys rejected by mistake
    baseRate: 0.0125,           // per defect type (6 types -> 7.5 %)
    driftRate: 0.20, driftGrowth: 0.06,
    biasStart: -14, biasGrowth: -4, gaugeNoise: 1.5, weightSd: 3,
    scaleX: 250,                // weighing station on the belt
    beltStart: 120, beltEnd: 790, beltY: 312,
    speed0: 85, speedStep: 22,
    spawn0: 1.25, spawnStep: 0.12,
    window: [470, 610]          // inspection window for keyboard play
  };
  const speedFactor = parseFloat(params.get("speed") || "1") || 1;
  const seed = parseInt(params.get("seed") || String(Math.floor(Math.random() * 1e9)), 10);
  const rng = S.makeRng(seed);
  const DTYPES = Object.keys(A.DEFECTS);                       // 6 toy defect types
  const SIX_M = Object.keys(A.SPECIAL);                        // the 6M
  const forced = params.get("cause");                          // e.g. ?cause=Measurement (demo/video)
  const driftCause = SIX_M.indexOf(forced) >= 0 ? forced : SIX_M[Math.floor(rng() * SIX_M.length)];
  const driftDefect = A.SPECIAL[driftCause];                   // null for Measurement
  const driftStart = 2 + Math.floor(rng() * 2);                // round 2 or 3

  // ---------- state ----------
  const st = {
    gameId: "game-" + seed, round: 0, running: false, toys: [], live: [],
    spawned: 0, toSpawn: 0, spawnTimer: 0, speed: 0, spawnEvery: 0,
    caught: 0, escaped: 0, falseRejects: 0, delivered: 0,
    driftFixed: false, fixedRound: null, stops: 0, stopList: [], reports: [], muted: false
  };
  const elves = global.SQL.elves || global.SQL.localElves;

  // ---------- scene ----------
  const svg = document.getElementById("scene");
  const layer = {};
  function buildScene() {
    const defs = el("defs", {}, svg);
    const grad = el("linearGradient", { id: "wall", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: "0", "stop-color": "#1d3b2f" }, grad);
    el("stop", { offset: "1", "stop-color": "#0f241c" }, grad);
    const belt = el("pattern", { id: "beltPat", width: 28, height: 26, patternUnits: "userSpaceOnUse" }, defs);
    el("rect", { width: 28, height: 26, fill: "#3a3a3a" }, belt);
    el("rect", { width: 4, height: 26, fill: "#2a2a2a" }, belt);

    el("rect", { width: 960, height: 540, fill: "url(#wall)" }, svg);
    // window with snow
    const win = el("g", { transform: "translate(380 40)" }, svg);
    el("rect", { width: 200, height: 120, rx: 8, fill: "#16324f", stroke: "#8b5a2b", "stroke-width": 8 }, win);
    el("line", { x1: 100, y1: 0, x2: 100, y2: 120, stroke: "#8b5a2b", "stroke-width": 6 }, win);
    el("line", { x1: 0, y1: 60, x2: 200, y2: 60, stroke: "#8b5a2b", "stroke-width": 6 }, win);
    layer.snow = el("g", {}, win);
    for (let i = 0; i < 26; i++) el("circle", { cx: rng() * 200, cy: rng() * 120, r: 1 + rng() * 2, fill: "#fff", class: "flake", style: "animation-delay:" + (-rng() * 6).toFixed(2) + "s" }, layer.snow);
    // string lights
    const lights = el("g", {}, svg);
    el("path", { d: "M0 18 Q240 60 480 18 Q720 60 960 18", fill: "none", stroke: "#222", "stroke-width": 2 }, lights);
    for (let i = 0; i < 24; i++) {
      const t = i / 23, x = t * 960, y = 18 + 21 * Math.sin(Math.PI * ((t * 2) % 1));
      el("circle", { cx: x, cy: y + 4, r: 5, fill: ["#f2c14e", "#c8102e", "#3fa7d6", "#59cd90"][i % 4], class: "bulb", style: "animation-delay:" + (i % 4) * 0.4 + "s" }, lights);
    }
    // toy machine
    const mach = el("g", { transform: "translate(18 210)" }, svg);
    el("rect", { x: 0, y: 0, width: 110, height: 140, rx: 10, fill: "#7a4f2a", stroke: "#4e3019", "stroke-width": 4 }, mach);
    el("rect", { x: 66, y: -40, width: 22, height: 44, fill: "#4e3019" }, mach);
    layer.puff = el("g", { transform: "translate(77 -48)" }, mach);
    el("circle", { cx: 55, cy: 46, r: 22, fill: "#f2c14e", stroke: "#4e3019", "stroke-width": 4 }, mach);
    layer.gauge = el("line", { x1: 55, y1: 46, x2: 55, y2: 30, stroke: "#c8102e", "stroke-width": 3, "stroke-linecap": "round" }, mach);
    el("text", { x: 55, y: 100, "text-anchor": "middle", class: "machine-label" }, mach).textContent = "TOY";
    el("text", { x: 55, y: 118, "text-anchor": "middle", class: "machine-label" }, mach).textContent = "MACHINE";
    // conveyor
    el("rect", { x: CFG.beltStart - 10, y: CFG.beltY + 22, width: CFG.beltEnd - CFG.beltStart + 30, height: 26, fill: "url(#beltPat)", class: "belt", rx: 13 }, svg);
    for (let x = CFG.beltStart; x <= CFG.beltEnd + 10; x += 60) el("circle", { cx: x, cy: CFG.beltY + 35, r: 9, fill: "#555", stroke: "#222" }, svg);
    el("rect", { x: CFG.beltStart - 10, y: CFG.beltY + 48, width: CFG.beltEnd - CFG.beltStart + 30, height: 10, fill: "#222" }, svg);
    // inspection window
    el("rect", { x: CFG.window[0], y: CFG.beltY - 46, width: CFG.window[1] - CFG.window[0], height: 70, rx: 8, class: "inspect-zone" }, svg);
    el("text", { x: (CFG.window[0] + CFG.window[1]) / 2, y: CFG.beltY - 52, "text-anchor": "middle", class: "zone-label" }, svg).textContent = "INSPECTION — click or press SPACE";
    // LINE SCALE: a steel weighing plate in the belt, a load cell under it and a digital display
    const sc = el("g", { transform: "translate(" + CFG.scaleX + " 0)" }, svg);
    el("rect", { x: -34, y: CFG.beltY + 19, width: 68, height: 8, rx: 2, class: "steel" }, sc);          // plate
    el("rect", { x: -14, y: CFG.beltY + 58, width: 28, height: 8, class: "steel-dark" }, sc);            // load cell
    el("line", { x1: 0, y1: CFG.beltY + 66, x2: 0, y2: 376, class: "cable" }, sc);
    el("rect", { x: -48, y: 376, width: 96, height: 44, rx: 6, class: "scale-body" }, sc);
    el("rect", { x: -40, y: 383, width: 80, height: 24, rx: 3, class: "lcd" }, sc);
    layer.lineLcd = el("text", { x: 34, y: 401, "text-anchor": "end", class: "lcd-digits" }, sc);
    layer.lineLcd.textContent = "--- g";
    el("text", { x: 0, y: 416, "text-anchor": "middle", class: "scale-cap" }, sc).textContent = "⚖ LINE SCALE · keeps 390–410 g";
    // LAB SCALE: the trusted reference balance where the inspector elf re-weighs the reject bin
    const lab = el("g", { transform: "translate(84 438)" }, svg);
    el("rect", { x: -62, y: 58, width: 124, height: 16, rx: 4, class: "scale-body" }, lab);             // base
    el("rect", { x: -52, y: 4, width: 104, height: 56, rx: 4, class: "glass" }, lab);                    // draft shield
    el("rect", { x: -30, y: 50, width: 60, height: 5, rx: 2, class: "steel" }, lab);                      // pan
    el("rect", { x: -48, y: -30, width: 96, height: 32, rx: 4, class: "lcd" }, lab);
    layer.labLine = el("text", { x: -42, y: -17, class: "lcd-small" }, lab); layer.labLine.textContent = "line  --- g";
    layer.labRef = el("text", { x: -42, y: -4, class: "lcd-small" }, lab); layer.labRef.textContent = "lab   --- g";
    el("text", { x: 0, y: 90, "text-anchor": "middle", class: "scale-cap" }, lab).textContent = "⚖ LAB SCALE · reference";
    el("path", { d: "M110 34 Q92 16 66 24", class: "recheck-arrow" }, lab);
    el("text", { x: 88, y: 8, "text-anchor": "middle", class: "scale-cap" }, lab).textContent = "re-check";
    // reject bin
    const bin = el("g", { transform: "translate(196 430)" }, svg);
    el("path", { d: "M0 0 L120 0 L108 80 L12 80 Z", fill: "#4a5560", stroke: "#2b3138", "stroke-width": 4 }, bin);
    el("text", { x: 60, y: 46, "text-anchor": "middle", class: "bin-label" }, bin).textContent = "REJECTS";
    // sleigh + Santa
    const santa = A.drawSanta(); santa.setAttribute("transform", "translate(880 128) scale(0.95)"); svg.appendChild(santa);
    layer.santa = santa;
    const sleigh = A.drawSleigh(); sleigh.setAttribute("transform", "translate(856 366) scale(0.9)"); svg.appendChild(sleigh);
    el("text", { x: 856, y: 424, "text-anchor": "middle", class: "bin-label" }, svg).textContent = "TO CHILDREN";
    // live mini control chart
    layer.mini = el("g", { transform: "translate(345 390)" }, svg);
    // toys + effects layer
    layer.toys = el("g", {}, svg);
    layer.fx = el("g", {}, svg);
  }

  // ---------- helpers ----------
  let audio = null;
  function beep(freq, dur, type, vol) {
    if (st.muted) return;
    try {
      audio = audio || new (global.AudioContext || global.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = type || "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* audio unavailable */ }
  }
  function floatText(x, y, text, cls) {
    const t = el("text", { x: x, y: y, "text-anchor": "middle", class: "float " + cls }, layer.fx);
    t.textContent = text;
    setTimeout(function () { t.remove(); }, 1000);
  }
  function santaMood(mood) {
    const m = layer.santa.querySelector(".santa-mouth");
    m.setAttribute("d", mood === "sad" ? "M-5 37 Q0 32 5 37" : "M-5 34 Q0 38 5 34");
    layer.santa.classList.toggle("shake", mood === "sad");
    setTimeout(function () { layer.santa.classList.remove("shake"); m.setAttribute("d", "M-5 34 Q0 38 5 34"); }, 700);
  }

  function defectRates(round) {
    const r = {};
    DTYPES.forEach(function (c) { r[c] = CFG.baseRate; });
    if (driftDefect && round >= driftStart && !st.driftFixed) r[driftDefect] += CFG.driftRate + CFG.driftGrowth * (round - driftStart);
    return r;
  }
  function gaugeBias(round) {
    return driftCause === "Measurement" && round >= driftStart && !st.driftFixed
      ? CFG.biasStart + CFG.biasGrowth * (round - driftStart) : 0;
  }
  function gauss() { return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()); }
  function sampleDefect(round) {
    const rates = defectRates(round);
    let u = rng(), acc = 0;
    for (const c of DTYPES) { acc += rates[c]; if (u < acc) return c; }
    return null;
  }

  // ---------- round flow ----------
  function startRound() {
    st.round++;
    st.toSpawn = st.round > 1 && st.reports.length && st.reports[st.reports.length - 1].decision === "stop" ? CFG.toysAfterStop : CFG.toysPerRound;
    st.spawned = 0; st.spawnTimer = 0;
    st.speed = (CFG.speed0 + CFG.speedStep * (st.round - 1)) * speedFactor;
    st.spawnEvery = Math.max(0.55, CFG.spawn0 - CFG.spawnStep * (st.round - 1)) / speedFactor;
    st.running = true;
    hideOverlay();
    updateHud();
    beep(660, 0.15, "triangle"); setTimeout(function () { beep(880, 0.2, "triangle"); }, 140);
    last = performance.now();
    requestAnimationFrame(tick);
  }

  function spawnToy() {
    const i = st.spawned++;
    const kind = A.TOYS[Math.floor(rng() * A.TOYS.length)];
    const defect = sampleDefect(st.round);
    const ref = defect === "underfill" ? 372 + 12 * rng() : A.SPEC.target + CFG.weightSd * gauss();
    const reading = ref + gaugeBias(st.round) + CFG.gaugeNoise * gauss();
    const rec = { round: st.round, subgroup: Math.floor(i / CFG.subgroup), index: i, toy: kind, defect: defect,
      reference_g: ref, reading_g: reading, ejected: false, resolved: false };
    const g = el("g", { class: "toy", tabindex: -1 }, layer.toys);
    g.appendChild(A.drawToy(kind, defect));
    const oos = reading < A.SPEC.lsl || reading > A.SPEC.usl;
    el("rect", { x: -22, y: 27, width: 44, height: 15, rx: 4, class: "readout-bg" + (oos ? " oos" : "") }, g);
    rec.readout = el("text", { x: 0, y: 38.5, "text-anchor": "middle", class: "readout" + (oos ? " oos" : "") }, g);
    rec.readout.textContent = "– g"; rec.weighed = false; rec.readoutText = Math.round(reading) + " g";
    rec.x = CFG.beltStart; rec.node = g;
    g.addEventListener("pointerdown", function (e) { e.preventDefault(); eject(rec); });
    place(rec);
    st.toys.push(rec); st.live.push(rec);
  }
  function place(rec) { rec.node.setAttribute("transform", "translate(" + rec.x.toFixed(1) + " " + CFG.beltY + ")"); }

  function eject(rec, by) {
    if (!st.running || rec.resolved) return;
    by = by || "player";
    rec.resolved = true; rec.ejected = true; rec.ejected_by = by;
    st.live.splice(st.live.indexOf(rec), 1);
    if (rec.defect) st.caught++; else st.falseRejects++;
    // re-check on the lab scale: line reading vs reference weight
    if (rec.weighed) {
      const off = Math.abs(rec.reading_g - rec.reference_g) > 5;
      layer.labLine.textContent = "line  " + Math.round(rec.reading_g) + " g";
      layer.labRef.textContent = "lab   " + Math.round(rec.reference_g) + " g";
      layer.labLine.setAttribute("class", "lcd-small" + (off ? " bad" : ""));
    }
    if (by === "scale") { floatText(rec.x, CFG.beltY - 40, "⚖ auto-reject", "scale"); beep(400, 0.08, "square", 0.03); }
    else if (rec.defect) { floatText(rec.x, CFG.beltY - 40, "+1 caught", "good"); beep(520, 0.12, "square", 0.05); }
    else { floatText(rec.x, CFG.beltY - 40, "good toy lost!", "warn"); beep(220, 0.18, "sawtooth", 0.04); }
    const x0 = rec.x, x1 = 256 + (rng() - 0.5) * 50, y0 = CFG.beltY, y1 = 470, t0 = performance.now();
    (function fly(now) {
      const t = Math.min(1, (now - t0) / 450);
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t - 120 * Math.sin(Math.PI * t);
      rec.node.setAttribute("transform", "translate(" + x + " " + y + ") rotate(" + 360 * t + ") scale(" + (1 - 0.4 * t) + ")");
      if (t < 1) requestAnimationFrame(fly); else rec.node.remove();
    })(t0);
    afterResolve();
    updateHud();
  }

  function deliver(rec) {
    rec.resolved = true;
    st.live.splice(st.live.indexOf(rec), 1);
    st.delivered++;
    if (rec.defect) { st.escaped++; floatText(860, 330, "defect shipped!", "bad"); beep(140, 0.3, "sawtooth", 0.06); santaMood("sad"); }
    const t0 = performance.now(), x0 = rec.x;
    (function hop(now) {
      const t = Math.min(1, (now - t0) / 350);
      rec.node.setAttribute("transform", "translate(" + (x0 + 70 * t) + " " + (CFG.beltY - 40 * Math.sin(Math.PI * t) + 30 * t) + ") scale(" + (1 - 0.5 * t) + ")");
      rec.node.setAttribute("opacity", String(1 - t));
      if (t < 1) requestAnimationFrame(hop); else rec.node.remove();
    })(t0);
    afterResolve();
    updateHud();
  }

  function afterResolve() {
    drawMini();
    if (st.spawned >= st.toSpawn && st.live.length === 0 && st.running) {
      st.running = false;
      setTimeout(endRound, 600);
    }
  }

  let last = 0;
  function tick(now) {
    if (!st.running) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    st.spawnTimer -= dt;
    if (st.spawned < st.toSpawn && st.spawnTimer <= 0) { spawnToy(); st.spawnTimer = st.spawnEvery * (0.75 + 0.5 * rng()); }
    for (const rec of st.live.slice()) {
      rec.x += st.speed * dt; place(rec);
      if (!rec.weighed && rec.x >= CFG.scaleX) {
        rec.weighed = true; rec.readout.textContent = rec.readoutText; rec.node.classList.add("weighed");
        layer.lineLcd.textContent = rec.readoutText;
        layer.lineLcd.setAttribute("class", "lcd-digits" + (rec.reading_g < A.SPEC.lsl || rec.reading_g > A.SPEC.usl ? " bad" : ""));
        // automatic checkweigher: any reading outside 390–410 g is kicked off the belt
        if (rec.reading_g < A.SPEC.lsl || rec.reading_g > A.SPEC.usl) { eject(rec, "scale"); continue; }
      }
      if (rec.x >= CFG.beltEnd) deliver(rec);
    }
    layer.gauge.setAttribute("transform", "rotate(" + (Math.sin(now / 300) * 25) + " 55 46)");
    requestAnimationFrame(tick);
  }

  // ---------- data for the elves ----------
  function payload() {
    return {
      game_id: st.gameId, round: st.round, p0: CFG.p0, p0_false: CFG.p0False, subgroup_size: CFG.subgroup,
      spec_g: A.SPEC,
      since_round: st.lastStop ? st.lastStop + 1 : 1,
      stops: st.stopList.slice(),
      // The elves see the reject bin (with lab re-weigh) and the sleigh audit.
      toys: st.toys.filter(function (t) { return t.resolved; }).map(function (t) {
        // Every toy's scale reading is logged; the reference re-weigh only happens in the reject bin.
        return { round: t.round, subgroup: t.subgroup, toy: t.toy, ejected: t.ejected, ejected_by: t.ejected ? t.ejected_by : null,
          // defect known for every toy: from the reject bin, or from Mrs Claus's sleigh audit
          defect: t.defect, found_in: t.ejected ? "reject bin" : "sleigh audit",
          reading_g: Math.round(t.reading_g * 10) / 10,
          reference_g: t.ejected ? Math.round(t.reference_g * 10) / 10 : null };
      })
    };
  }
  function summary() {
    const sl = S.sigmaLevel(st.escaped, Math.max(1, st.delivered));
    return { game_id: st.gameId, seed: seed, delivered: st.delivered, escaped: st.escaped, caught: st.caught,
      false_rejects: st.falseRejects, ppm: sl.ppm, sigma: sl.sigma, stops: st.stops,
      drift_cause: driftCause, drift_start: driftStart,
      drift_fixed: st.driftFixed, fixed_round: st.fixedRound };
  }

  // ---------- HUD + mini chart ----------
  function updateHud() {
    const sl = S.sigmaLevel(st.escaped, Math.max(1, st.delivered));
    document.getElementById("hud-round").textContent = st.round + " / " + CFG.rounds;
    document.getElementById("hud-caught").textContent = st.caught;
    document.getElementById("hud-escaped").textContent = st.escaped;
    document.getElementById("hud-false").textContent = st.falseRejects;
    document.getElementById("hud-sigma").textContent = st.delivered ? sl.sigma.toFixed(1) + "σ" : "–";
  }
  function drawMini() {
    while (layer.mini.firstChild) layer.mini.firstChild.remove();
    const pts = [], groups = {};
    st.toys.forEach(function (t) {
      const k = t.round + "." + t.subgroup;
      groups[k] = groups[k] || { label: "R" + t.round + "-" + (t.subgroup + 1), n: 0, d: 0, f: 0 };
      if (t.resolved) { groups[k].n++; if (t.defect) groups[k].d++; if (t.ejected && !t.defect) groups[k].f++; }
    });
    Object.keys(groups).forEach(function (k) { if (groups[k].n >= 5) pts.push(groups[k]); });
    const chart = S.pChart(pts, CFG.p0);
    const chartF = S.pChart(pts.map(function (p) { return { label: p.label, n: p.n, d: p.f }; }), CFG.p0False);
    const svgc = C.pChartSvg([{ chart: chart, cls: "s-def", name: "defects" }, { chart: chartF, cls: "s-fr", name: "false rejects" }],
      { width: 410, height: 124, right: 112 });
    svgc.setAttribute("width", 410); svgc.setAttribute("height", 124); svgc.setAttribute("y", 18);
    el("rect", { x: -6, y: -14, width: 422, height: 160, rx: 8, class: "mini-bg" }, layer.mini);
    el("text", { x: 4, y: 0, class: "mini-title" }, layer.mini).textContent = "LIVE p-CHARTS · per batch of " + CFG.subgroup + " · dashed = UCL (alarm)";
    const tt = el("text", { x: 4, y: 14, class: "mini-title" }, layer.mini);
    el("tspan", { class: "k-def" }, tt).textContent = "● % defective toys (caught + shipped)   ";
    el("tspan", { class: "k-fr" }, tt).textContent = "● % good toys thrown away";
    layer.mini.appendChild(svgc);
  }

  // ---------- overlays ----------
  const ov = document.getElementById("overlay"), ovBody = document.getElementById("overlay-body");
  function showOverlay(html) { ovBody.innerHTML = ""; if (typeof html === "string") ovBody.innerHTML = html; else ovBody.appendChild(html); ov.hidden = false; }
  function hideOverlay() { ov.hidden = true; }
  function btn(label, cls, fn) { const b = document.createElement("button"); b.textContent = label; b.className = cls; b.onclick = fn; return b; }

  function endRound() {
    showOverlay("<h2>Elves' quality meeting — round " + st.round + "</h2><p class='thinking'>Mrs Claus audits the sleigh, the elves re-check the reject bin…</p>" +
      (/Ollama/.test(elves.label || "") ? "<p class='src'>If the line is out of control, the Root-Cause Elf writes with a small local LLM (about 10–40 s on a CPU).</p>" : "") + "");
    elves.analyzeRound(payload()).then(showReport).catch(function (e) {
      console.error(e);
      global.SQL.localElves.analyzeRound(payload()).then(showReport);
    });
  }

  // Round report: verdict first, details folded below.
  function showReport(rep) {
    const cur = rep.chart.points.map(function (p, i) { return { d: p, f: rep.chart_false.points[i] }; })
      .filter(function (o) { return parseInt(o.d.label.slice(1), 10) === st.round; });
    const n = cur.reduce(function (a, o) { return a + o.d.n; }, 0);
    const nd = cur.reduce(function (a, o) { return a + o.d.d; }, 0);
    const nf = cur.reduce(function (a, o) { return a + o.f.d; }, 0);
    const defAlarm = (rep.chart.newHits || []).length > 0, frAlarm = (rep.chart_false.newHits || []).length > 0;
    const rj = rep.rejects || { false_by_scale: 0, false_by_player: 0 };
    const top = rep.rca ? rep.rca.top_cause : null;
    const insp = rep.inspection || { caught_by_player: 0, caught_by_scale: 0, escaped: 0, efficiency: null };

    const box = document.createElement("div"); box.className = "report";
    box.innerHTML = "<h2>Round " + st.round + " — elves' quality meeting</h2>";

    // 1. verdict banner
    const ban = document.createElement("div"); ban.className = "verdict " + (rep.signal ? "alarm" : "ok");
    ban.textContent = !rep.signal ? "✅ LINE UNDER CONTROL — keep running"
      : top === "Measurement" ? "🚨 OUT OF CONTROL — the scale is throwing away good toys"
      : top === "Inspection" ? "🚨 OUT OF CONTROL — too many good toys thrown away at inspection"
      : top === "Unclear" ? "🚨 OUT OF CONTROL — but no single cause stands out (possible false alarm)"
      : "🚨 OUT OF CONTROL — too many defective toys" + (top ? " (mostly " + top + ")" : "");
    box.appendChild(ban);

    // 2. three tiles
    const tiles = document.createElement("div"); tiles.className = "tiles";
    tiles.innerHTML =
      tile(defAlarm ? "alarm" : "ok", "Defective toys (caught + shipped)", nd + " / " + n, "normal ≈ " + Math.round(CFG.p0 * n)) +
      tile(frAlarm ? "alarm" : "ok", "Good toys thrown away", nf + " / " + n, "normal ≈ " + Math.max(1, Math.round(CFG.p0False * n))) +
      tile(insp.escaped ? "alarm" : "ok", "Shipped to children", String(insp.escaped), insp.escaped ? "defective toys missed" : "none — well done") +
      scaleTile(rep);
    box.appendChild(tiles);

    // 3. one short line per elf
    const talk = document.createElement("div"); talk.className = "talk";
    const lastStop = st.stopList.length ? st.stopList[st.stopList.length - 1] : null;
    const lines = [
      ["🔍", "Inspector Elf: " + nd + " defective toy" + (nd === 1 ? "" : "s") + " made — you caught " + insp.caught_by_player +
        ", the scale " + insp.caught_by_scale + ", and Mrs Claus found " + insp.escaped + " in the sleigh" +
        (insp.efficiency != null ? " (inspection caught " + Math.round(100 * insp.efficiency) + "%)" : "") + ". " +
        nf + " good toy" + (nf === 1 ? "" : "s") + " thrown away" +
        (nf ? " (" + rj.false_by_scale + " by the scale, " + rj.false_by_player + " by you)" : "") + "."],
      [rep.signal ? "🚨" : "📈", "SPC Elf: " + (rep.signal
        ? "this is not normal noise — " + (defAlarm && frAlarm ? "both indicators are" : defAlarm ? "defective toys are" : "good toys thrown away are") + " above their alarm limit."
        : "nothing unusual compared with the workshop's normal level" + (lastStop ? " since the fix after round " + lastStop.round : "") + ".")]
    ];
    lines.forEach(function (l) {
      const p = document.createElement("p"); p.innerHTML = "<span class='who'>" + l[0] + "</span>"; p.appendChild(document.createTextNode(" " + l[1])); talk.appendChild(p);
    });
    if (rep.rca) {
      const r = document.createElement("div"); r.className = "rca";
      r.innerHTML = "<p><span class='who'>🧠</span> </p><ol></ol>";
      r.querySelector("p").appendChild(document.createTextNode(rep.rca.narrative));
      if (rep.audit && !rep.audit.skipped) {   // LangGraph elves only: who wrote the text and did the Auditor Elf accept it?
        const au = document.createElement("p"); au.className = "audit " + (rep.audit.fallback ? "warn" : "ok");
        au.textContent = rep.audit.fallback
          ? "⚠ Auditor Elf rejected the LLM text after " + rep.audit.attempts + " attempt" + (rep.audit.attempts > 1 ? "s" : "") +
            " (" + rep.audit.issues[0] + ")" + (rep.audit.llm_seconds ? ", " + rep.audit.llm_seconds + " s of LLM time" : "") +
            " — safe template shown instead."
          : "✓ Checked by the Auditor Elf — written by " + rep.rca.written_by +
            (rep.audit.llm_seconds != null ? " in " + rep.audit.llm_seconds + " s" : "") +
            (rep.audit.attempts > 1 ? " (2nd draft, the 1st one was rejected)" : "") + ".";
        r.appendChild(au);
      }
      rep.rca.whys.forEach(function (w, i) {
        const li = document.createElement("li");
        li.textContent = (top === "Unclear" ? "" : "Why " + (i + 1) + "? ") + w;
        r.querySelector("ol").appendChild(li);
      });
      if (rep.audit && rep.audit.skipped) {
        const au = document.createElement("p"); au.className = "audit ok";
        au.textContent = "ℹ No LLM call: with no dominant cause there is nothing to explain yet.";
        r.appendChild(au);
      }
      if (rep.pareto.rows.length > 1 && top !== "Measurement" && top !== "Inspection") {
        const f = document.createElement("figure"); f.className = "pareto";
        f.innerHTML = "<figcaption>Defective toys this round, by cause</figcaption>";
        f.appendChild(C.paretoSvg(rep.pareto, { width: 360, height: 150, noCum: true, noTop: top === "Unclear" })); r.appendChild(f);
      }
      talk.appendChild(r);
    }
    box.appendChild(talk);

    // 4. Santa's decision (human in the loop)
    const actions = document.createElement("div"); actions.className = "actions";
    if (rep.awaiting_santa) {
      const q = document.createElement("p"); q.className = "santa-q";
      q.textContent = "🎅 Santa, your call:"; box.appendChild(q);
      if (rep.recommendation === "watch") {
        actions.appendChild(btn("▶ Keep running & watch (recommended)", "primary", function () { decide(rep, "continue"); }));
        actions.appendChild(btn("🛑 Stop to investigate", "secondary", function () { decide(rep, "stop"); }));
      } else {
        actions.appendChild(btn("🛑 Stop the line & fix " + (top || ""), "primary", function () { decide(rep, "stop"); }));
        actions.appendChild(btn("▶ Keep running", "secondary", function () { decide(rep, "continue"); }));
      }
    } else {
      st.reports.push({ round: st.round, decision: "none" });
      actions.appendChild(nextButton());
    }
    box.appendChild(actions);

    // 5. folded details: two separate control charts, then raw data
    const ch = document.createElement("details"); ch.className = "data"; if (rep.signal) ch.open = true;
    ch.innerHTML = "<summary>See the control charts</summary>";
    const two = document.createElement("div"); two.className = "charts two";
    [[rep.chart, "s-def", "% defective toys (caught + shipped), per batch of " + CFG.subgroup, "defects"],
     [rep.chart_false, "s-fr", "% good toys thrown away (false rejects), per batch of " + CFG.subgroup, "false rejects"]].forEach(function (c) {
      const f = document.createElement("figure");
      f.innerHTML = "<figcaption>" + c[2] + "</figcaption>";
      f.appendChild(C.pChartSvg([{ chart: c[0], cls: c[1], name: c[3] }], { events: st.stopList, height: 170, right: 100 }));
      two.appendChild(f);
    });
    ch.appendChild(two);
    const leg = document.createElement("p"); leg.className = "src";
    leg.textContent = "Dashed line = alarm limit (UCL). Red dot = alarm. Hollow red dot = alarm already handled by a line stop.";
    ch.appendChild(leg);
    box.appendChild(ch);
    box.appendChild(dataTable(rep));
    showOverlay(box);
  }
  // Line scale vs lab scale: big error value + gauge with the tolerated ±5 g zone.
  function scaleTile(rep) {
    const has = rep.scale_bias_g != null && rep.scale_bias_ci_g != null;
    const b = has ? rep.scale_bias_g : 0, R = 20, W = 170, x = function (v) { return 8 + (Math.max(-R, Math.min(R, v)) + R) / (2 * R) * (W - 16); };
    const g = "<svg class='gauge' viewBox='0 0 " + W + " 34' width='100%'>" +
      "<rect x='8' y='8' width='" + (W - 16) + "' height='8' rx='4' class='g-track'/>" +
      "<rect x='" + x(-5) + "' y='8' width='" + (x(5) - x(-5)) + "' height='8' class='g-ok'/>" +
      (has ? "<path d='M" + x(b) + " 18 l-6 9 h12 z' class='g-mark " + (rep.scale_suspect ? "bad" : "") + "'/>" : "") +
      "<text x='8' y='33' class='g-lab'>−20</text><text x='" + W / 2 + "' y='33' text-anchor='middle' class='g-lab'>0</text>" +
      "<text x='" + (W - 8) + "' y='33' text-anchor='end' class='g-lab'>+20 g</text></svg>";
    return "<div class='tile " + (rep.scale_suspect ? "alarm" : "ok") + "'><span>Line scale vs lab</span><b>" +
      (has ? (b > 0 ? "+" : b < 0 ? "−" : "") + Math.abs(b).toFixed(1) + " g" : "—") + "</b>" + g + "</div>";
  }
  function tile(state, label, value, sub) {
    return "<div class='tile " + state + "'><span>" + label + "</span><b>" + value + "</b><small>" + sub + "</small></div>";
  }

  // Traceability: every point of the charts, with its raw counts.
  function dataTable(rep) {
    const det = document.createElement("details"); det.className = "data";
    const sm = document.createElement("summary"); sm.textContent = "See the raw data (expert view)"; det.appendChild(sm);
    const t = document.createElement("table");
    t.innerHTML = "<thead><tr><th>Subgroup</th><th>n</th><th>Defective (caught + shipped)</th><th>%</th><th>Good toys thrown away (false rejects)</th><th>%</th><th>Signal</th></tr></thead>";
    const tb = document.createElement("tbody");
    rep.chart.points.forEach(function (p, i) {
      const f = rep.chart_false.points[i];
      const sig = (rep.chart.rules || []).concat(rep.chart_false.rules || []).filter(function (h) { return h.index === i; });
      const tr = document.createElement("tr");
      if (sig.length) tr.className = sig.some(function (h) { return !h.handled; }) ? "sig" : "sig handled";
      [p.label, p.n, p.d, (100 * p.p).toFixed(0) + "%", f.d, (100 * f.p).toFixed(0) + "%",
        sig.length ? sig.map(function (h) { return h.text; }).filter(function (v, k, a) { return a.indexOf(v) === k; }).join("; ") + (sig.every(function (h) { return h.handled; }) ? " (handled)" : "") : ""]
        .forEach(function (v) { const td = document.createElement("td"); td.textContent = v; tr.appendChild(td); });
      tb.appendChild(tr);
    });
    t.appendChild(tb); det.appendChild(t);
    const lim = document.createElement("p"); lim.className = "src";
    lim.textContent = "Limits: p̄ = " + (100 * CFG.p0).toFixed(1) + "% defects and " + (100 * CFG.p0False).toFixed(1) +
      "% false rejects (workshop history); UCL = p̄ + 3·√(p̄(1−p̄)/n).";
    det.appendChild(lim);
    [rep.inspector, rep.spc].forEach(function (t) { const p = document.createElement("p"); p.className = "src"; p.textContent = t; det.appendChild(p); });
    return det;
  }

  function nextButton() {
    return st.round < CFG.rounds ? btn("Next round ▶", "primary", startRound) : btn("See Santa's season report 🎁", "primary", endGame);
  }

  function decide(rep, decision) {
    elves.decide(rep.thread_id, decision, rep).then(function (res) {
      st.reports.push({ round: st.round, decision: decision });
      if (decision === "stop") {
        st.stops++; st.lastStop = st.round; st.stopList.push({ round: st.round, cause: res.fix_cause });
        if (res.fix_cause && res.fix_cause === driftCause && !st.driftFixed) { st.driftFixed = true; st.fixedRound = st.round; }
      }
      const box = document.createElement("div");
      box.innerHTML = "<h2>" + (decision === "stop" ? "🛑 Line stopped" : "▶ Line running") + "</h2>";
      const p = document.createElement("p"); p.textContent = res.note; box.appendChild(p);
      if (decision === "stop") { const p2 = document.createElement("p"); p2.className = "src"; p2.textContent = "Downtime: next round produces " + CFG.toysAfterStop + " toys instead of " + CFG.toysPerRound + "."; box.appendChild(p2); }
      const a = document.createElement("div"); a.className = "actions"; a.appendChild(nextButton()); box.appendChild(a);
      showOverlay(box);
    });
  }

  function endGame() {
    const s = summary();
    showOverlay("<h2>Santa's season report</h2><p class='thinking'>Santa is writing to Mrs Claus…</p>");
    elves.finalReport(s).then(function (fin) {
      const box = document.createElement("div");
      box.innerHTML = "<h2>Santa's season report</h2>" +
        "<div class='kpis'>" +
        kpi("Delivered", s.delivered) + kpi("Defects shipped", s.escaped) + kpi("Caught", s.caught) +
        kpi("Good toys lost", s.false_rejects) + kpi("PPM", Math.round(s.ppm).toLocaleString("en")) + kpi("Sigma level", s.sigma.toFixed(2) + "σ") +
        "</div>" +
        "<p class='reveal'>Hidden special cause: <b>" + s.drift_cause + "</b> (" + (driftDefect ? A.DEFECTS[driftDefect].label.toLowerCase() : "scale biased " + CFG.biasStart + " g and drifting: good toys read as under-filled") + ") from round " + s.drift_start + " — " +
        (s.drift_fixed ? "found and fixed in round " + s.fixed_round + " ✅" : "never fixed ❌") + "</p>";
      const letter = document.createElement("pre"); letter.className = "letter"; letter.textContent = fin.letter; box.appendChild(letter);
      const src = document.createElement("p"); src.className = "src"; src.textContent = "Written by: " + fin.source + " · seed " + seed; box.appendChild(src);
      const a = document.createElement("div"); a.className = "actions";
      a.appendChild(btn("Play again 🔁", "primary", function () { location.search = ""; }));
      a.appendChild(btn("Replay this factory (same seed)", "secondary", function () {
        // same seed AND same demo cause, so the factory is exactly the same
        location.search = "?seed=" + seed + (SIX_M.indexOf(forced) >= 0 ? "&cause=" + forced : "") + "&autostart=1";
      }));
      box.appendChild(a);
      showOverlay(box);
    });
  }
  function kpi(label, v) { return "<div class='kpi'><b>" + v + "</b><span>" + label + "</span></div>"; }

  // ---------- input ----------
  document.addEventListener("keydown", function (e) {
    if (e.code !== "Space" || !st.running) return;
    e.preventDefault();
    const inWin = st.live.filter(function (r) { return r.x >= CFG.window[0] && r.x <= CFG.window[1]; })
      .sort(function (a, b) { return b.x - a.x; });
    if (inWin.length) eject(inWin[0]);
  });
  document.getElementById("mute").addEventListener("click", function (e) {
    st.muted = !st.muted; e.currentTarget.textContent = st.muted ? "🔇" : "🔊";
  });

  // ---------- boot ----------
  buildScene(); drawMini(); updateHud();
  document.getElementById("mode").textContent = elves.label || "Elves: local rules (offline)";
  const demo = document.getElementById("demo-cause");
  if (demo) {
    demo.value = SIX_M.indexOf(forced) >= 0 ? forced : "random";
    document.getElementById("start").addEventListener("click", function () {
      const want = demo.value;
      const have = SIX_M.indexOf(forced) >= 0 ? forced : "random";
      if (want === have) return startRound();
      const q = new URLSearchParams(location.search);
      q.delete("seed");
      if (want === "random") q.delete("cause"); else { q.set("cause", want); q.set("seed", "11"); }
      q.set("autostart", "1");
      location.search = q.toString();
    });
  } else document.getElementById("start").addEventListener("click", startRound);
  if (params.get("autostart") === "1") startRound();
  global.SQL.game = { state: st, summary: summary, payload: payload, CFG: CFG,
    _debug: { driftCause: driftCause, driftDefect: driftDefect, driftStart: driftStart, seed: seed } };
})(window);
