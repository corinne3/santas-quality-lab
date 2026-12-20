/* Santa's Quality Lab — original SVG artwork (toys, defects, Santa, sleigh). */
(function (global) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";

  // Toy defects and their Ishikawa cause. The 6th M, Measurement, is not a toy
  // defect: it is the scale lying (bias), which makes good toys look under-filled.
  const DEFECTS = {
    paint:     { cause: "Machine",     label: "Paint smear",  hint: "grey smudge" },
    underfill: { cause: "Machine",     label: "Under-filled", hint: "scale below 390 g (invisible to the eye)" },
    missing:   { cause: "Manpower",    label: "Missing part", hint: "dashed outline" },
    crack:     { cause: "Material",    label: "Cracked wood", hint: "zig-zag crack" },
    tag:       { cause: "Method",      label: "Wrong tag",    hint: "red ✗ tag" },
    frost:     { cause: "Environment", label: "Frost damage", hint: "icy blue patch" }
  };
  // Which defect a special cause amplifies (Measurement = scale bias instead).
  const SPECIAL = { Machine: "paint", Manpower: "missing", Material: "crack",
    Method: "tag", Environment: "frost", Measurement: null };
  const SPEC = { target: 400, lsl: 390, usl: 410 };
  const TOYS = ["bear", "ball", "block"];

  function el(name, attrs, parent) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  // Draw a toy centred on (0,0), roughly 60 px wide, with an optional defect.
  function drawToy(kind, defect) {
    const g = el("g", { class: "toy-art" });
    const miss = defect === "missing";
    if (kind === "bear") {
      const fur = "#b07a45", dark = "#7a4f2a";
      el("ellipse", { cx: 0, cy: 12, rx: 17, ry: 15, fill: fur }, g);           // body
      el("ellipse", { cx: 0, cy: 15, rx: 9, ry: 8, fill: "#e2bf93" }, g);       // tummy
      el("circle", { cx: -14, cy: -18, r: 7, fill: fur }, g);                    // left ear
      if (miss) el("circle", { cx: 14, cy: -18, r: 7, fill: "none", stroke: "#fff", "stroke-width": 2, "stroke-dasharray": "3 3" }, g);
      else el("circle", { cx: 14, cy: -18, r: 7, fill: fur }, g);                // right ear
      el("circle", { cx: 0, cy: -8, r: 14, fill: fur }, g);                     // head
      el("ellipse", { cx: 0, cy: -3, rx: 6, ry: 4.5, fill: "#e2bf93" }, g);
      el("circle", { cx: -5, cy: -11, r: 1.8, fill: "#222" }, g);
      el("circle", { cx: 5, cy: -11, r: 1.8, fill: "#222" }, g);
      el("ellipse", { cx: 0, cy: -5, rx: 2.4, ry: 1.8, fill: dark }, g);
      el("path", { d: "M-6 2 L0 6 L6 2 L0 -1 Z", fill: "#c8102e" }, g);         // bow
    } else if (kind === "ball") {
      el("circle", { cx: 0, cy: 2, r: 22, fill: "#1f7a4d" }, g);
      el("path", { d: "M-22 2 A22 22 0 0 0 22 2 Z", fill: "#155c39" }, g);
      el("rect", { x: -22, y: -3, width: 44, height: 9, fill: "#f2c14e" }, g);
      const star = "M0 -18 L3 -11 L10 -11 L4.5 -6.5 L6.5 0.5 L0 -3.5 L-6.5 0.5 L-4.5 -6.5 L-10 -11 L-3 -11 Z";
      if (miss) el("path", { d: star, fill: "none", stroke: "#fff", "stroke-width": 1.6, "stroke-dasharray": "2.5 2.5" }, g);
      else el("path", { d: star, fill: "#fff6d6" }, g);
      el("circle", { cx: -9, cy: -8, r: 4, fill: "rgba(255,255,255,.25)" }, g);
    } else { // wooden block
      el("path", { d: "M-18 -10 L-6 -20 L22 -20 L10 -10 Z", fill: "#f0d9a8" }, g);
      el("path", { d: "M10 -10 L22 -20 L22 10 L10 20 Z", fill: "#c9a46a" }, g);
      el("rect", { x: -18, y: -10, width: 28, height: 30, fill: "#e5c387" }, g);
      if (miss) el("text", { x: -4, y: 12, "text-anchor": "middle", "font-size": 20, "font-weight": 700, fill: "none", stroke: "#fff", "stroke-width": 1.2, "stroke-dasharray": "2 2" }, g).textContent = "N";
      else el("text", { x: -4, y: 12, "text-anchor": "middle", "font-size": 20, "font-weight": 700, fill: "#c8102e" }, g).textContent = "N";
    }
    // hang-tag (every toy has one; the "Method" defect misprints it)
    const tagOk = defect !== "tag";
    el("line", { x1: 14, y1: 6, x2: 22, y2: 14, stroke: "#ddd", "stroke-width": 1 }, g);
    el("rect", { x: 18, y: 12, width: 14, height: 10, rx: 2, fill: tagOk ? "#fffbe9" : "#ffd6d6", stroke: tagOk ? "#c9b98f" : "#d0021b" }, g);
    el("text", { x: 25, y: 20.5, "text-anchor": "middle", "font-size": 8, "font-weight": 700, fill: tagOk ? "#1f7a4d" : "#d0021b" }, g).textContent = tagOk ? "✓" : "✗";

    if (defect === "paint") {
      el("path", { d: "M-12 -2 q6 -8 14 -2 q8 6 2 12 q-6 6 -14 2 q-8 -4 -2 -12 Z", fill: "#6b6b6b", opacity: 0.85 }, g);
      el("circle", { cx: 8, cy: 12, r: 2.5, fill: "#6b6b6b", opacity: 0.85 }, g);
    } else if (defect === "crack") {
      el("path", { d: "M-10 -14 L-4 -6 L-9 0 L-2 6 L-6 14", fill: "none", stroke: "#2b1a0e", "stroke-width": 2.2, "stroke-linejoin": "round" }, g);
    } else if (defect === "frost") {
      el("ellipse", { cx: -4, cy: 4, rx: 15, ry: 11, fill: "#bfe9ff", opacity: 0.75 }, g);
      [[-10, -2], [2, 8], [-2, 0], [6, -2]].forEach(function (p) {
        el("text", { x: p[0], y: p[1], "font-size": 7, fill: "#fff", "text-anchor": "middle" }, g).textContent = "✻";
      });
    }
    return g;
  }

  // Original Santa: glasses + clipboard — he is the Quality Manager here.
  function drawSanta() {
    const g = el("g", { class: "santa" });
    el("ellipse", { cx: 0, cy: 150, rx: 50, ry: 8, fill: "rgba(0,0,0,.25)" }, g);
    // coat
    el("path", { d: "M-42 150 Q-48 70 -20 52 L20 52 Q48 70 42 150 Z", fill: "#c8102e" }, g);
    el("rect", { x: -44, y: 140, width: 88, height: 12, rx: 6, fill: "#fff" }, g);
    el("rect", { x: -43, y: 108, width: 86, height: 12, fill: "#1b1b1b" }, g);
    el("rect", { x: -9, y: 106, width: 18, height: 16, rx: 2, fill: "none", stroke: "#f2c14e", "stroke-width": 3 }, g);
    el("line", { x1: 0, y1: 56, x2: 0, y2: 140, stroke: "#fff", "stroke-width": 8 }, g);
    // beard (cloud of circles)
    [[-18, 38, 14], [18, 38, 14], [-10, 52, 14], [10, 52, 14], [0, 60, 13], [-24, 24, 10], [24, 24, 10]]
      .forEach(function (c) { el("circle", { cx: c[0], cy: c[1], r: c[2], fill: "#f7f7f2" }, g); });
    // face
    el("circle", { cx: 0, cy: 14, r: 22, fill: "#f4c9a8" }, g);
    el("circle", { cx: -13, cy: 20, r: 5, fill: "#f29b8f", opacity: 0.7 }, g);
    el("circle", { cx: 13, cy: 20, r: 5, fill: "#f29b8f", opacity: 0.7 }, g);
    el("circle", { cx: 0, cy: 19, r: 5, fill: "#e8907f" }, g);
    // glasses
    el("circle", { cx: -9, cy: 10, r: 6.5, fill: "rgba(255,255,255,.35)", stroke: "#4a3b2a", "stroke-width": 1.8 }, g);
    el("circle", { cx: 9, cy: 10, r: 6.5, fill: "rgba(255,255,255,.35)", stroke: "#4a3b2a", "stroke-width": 1.8 }, g);
    el("line", { x1: -2.5, y1: 10, x2: 2.5, y2: 10, stroke: "#4a3b2a", "stroke-width": 1.8 }, g);
    el("circle", { cx: -9, cy: 10, r: 2, fill: "#222", class: "santa-eye" }, g);
    el("circle", { cx: 9, cy: 10, r: 2, fill: "#222", class: "santa-eye" }, g);
    // moustache + mouth
    el("path", { d: "M-16 28 Q-8 20 0 26 Q8 20 16 28 Q8 32 0 29 Q-8 32 -16 28 Z", fill: "#fff" }, g);
    el("path", { class: "santa-mouth", d: "M-5 34 Q0 38 5 34", fill: "none", stroke: "#8a3b2a", "stroke-width": 1.8, "stroke-linecap": "round" }, g);
    // hat
    el("path", { d: "M-24 2 Q-20 -36 10 -40 Q34 -38 44 -12 L36 -8 Q26 -26 14 -24 Q8 -6 24 0 Z", fill: "#c8102e" }, g);
    el("rect", { x: -27, y: -6, width: 54, height: 12, rx: 6, fill: "#fff" }, g);
    el("circle", { cx: 42, cy: -10, r: 7, fill: "#fff" }, g);
    // arm + clipboard
    el("path", { d: "M30 70 Q52 86 40 104", fill: "none", stroke: "#c8102e", "stroke-width": 14, "stroke-linecap": "round" }, g);
    const cb = el("g", { transform: "translate(-58 62) rotate(-8)" }, g);
    el("rect", { x: 0, y: 0, width: 34, height: 44, rx: 3, fill: "#8b5a2b" }, cb);
    el("rect", { x: 4, y: 6, width: 26, height: 34, fill: "#fff" }, cb);
    el("rect", { x: 11, y: -3, width: 12, height: 6, rx: 2, fill: "#aaa" }, cb);
    [12, 20, 28, 36].forEach(function (y, i) {
      el("text", { x: 7, y: y + 1, "font-size": 7, fill: i === 2 ? "#d0021b" : "#1f7a4d" }, cb).textContent = i === 2 ? "✗" : "✓";
      el("line", { x1: 14, y1: y - 1.5, x2: 27, y2: y - 1.5, stroke: "#bbb", "stroke-width": 1 }, cb);
    });
    el("path", { d: "M-30 70 Q-46 80 -40 96", fill: "none", stroke: "#c8102e", "stroke-width": 14, "stroke-linecap": "round" }, g);
    el("circle", { cx: -40, cy: 98, r: 7, fill: "#1b1b1b" }, g);
    return g;
  }

  function drawSleigh() {
    const g = el("g", { class: "sleigh" });
    el("path", { d: "M-70 -20 L50 -20 Q72 -20 70 10 L66 30 L-64 30 Q-80 10 -70 -20 Z", fill: "#a50d24", stroke: "#6e0818", "stroke-width": 3 }, g);
    el("path", { d: "M-58 -8 L46 -8", stroke: "#f2c14e", "stroke-width": 4 }, g);
    el("path", { d: "M-80 46 L70 46 Q96 46 92 22", fill: "none", stroke: "#f2c14e", "stroke-width": 5, "stroke-linecap": "round" }, g);
    el("line", { x1: -50, y1: 30, x2: -50, y2: 46, stroke: "#f2c14e", "stroke-width": 4 }, g);
    el("line", { x1: 40, y1: 30, x2: 40, y2: 46, stroke: "#f2c14e", "stroke-width": 4 }, g);
    return g;
  }

  global.SQL = global.SQL || {};
  global.SQL.art = { el: el, drawToy: drawToy, drawSanta: drawSanta, drawSleigh: drawSleigh,
    DEFECTS: DEFECTS, SPECIAL: SPECIAL, SPEC: SPEC, TOYS: TOYS };
})(window);
