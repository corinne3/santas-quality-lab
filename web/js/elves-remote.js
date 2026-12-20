/* Santa's Quality Lab — remote elves (LangGraph backend, step 4).
 * When the game is served by `python -m lab.server`, the meeting is run by the
 * LangGraph elves; otherwise (file:// or GitHub Pages) by the local rules.
 * Any backend error falls back to the local rules: the game never blocks. */
(function (global) {
  "use strict";
  const local = global.SQL.localElves;
  const state = { ok: false, label: "Elves: local rules (offline)" };

  function withTimeout(ms) {
    const c = new AbortController();
    setTimeout(function () { c.abort(); }, ms);
    return c.signal;
  }
  function post(url, body, ms) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: withTimeout(ms) })
      .then(function (r) { if (!r.ok) throw new Error(url + " → HTTP " + r.status); return r.json(); });
  }
  function setMode() { const m = document.getElementById("mode"); if (m) m.textContent = state.label; }

  const ready = location.protocol.indexOf("http") === 0
    ? fetch("api/health", { signal: withTimeout(1500) })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j && j.ok) { state.ok = true; state.label = "Elves: " + j.elves; setMode(); } })
        .catch(function () { /* no backend: local rules */ })
    : Promise.resolve();

  global.SQL.elves = {
    get label() { return state.label; },
    analyzeRound: function (p) {
      return ready.then(function () {
        if (!state.ok) return local.analyzeRound(p);
        return post("api/rounds", p, 180000)
          .then(function (r) { r._remote = true; return r; })
          .catch(function (e) {
            console.warn("LangGraph elves unavailable, using local rules:", e);
            return local.analyzeRound(p).then(function (r) { r.source = "local rules (backend error)"; return r; });
          });
      });
    },
    decide: function (id, decision, rep) {
      if (!(rep && rep._remote)) return local.decide(id, decision, rep);
      return post("api/rounds/" + encodeURIComponent(id) + "/decision", { decision: decision }, 30000)
        .catch(function () { return local.decide(id, decision, rep); });
    },
    finalReport: function (s) {
      return ready.then(function () {
        if (!state.ok) return local.finalReport(s);
        return post("api/season", s, 180000).catch(function () { return local.finalReport(s); });
      });
    }
  };
})(window);
