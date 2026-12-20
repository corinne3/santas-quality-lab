"""Deterministic part of the elves' meeting: inspector + SPC + cause selection.

``analyze_round(payload)`` returns the same report as ``web/js/elves-local.js``
(same keys, same numbers). The LangGraph elves start from this report and only
add LLM-written text on top of it: the code decides, the LLM narrates.
"""
from __future__ import annotations

import math
from decimal import ROUND_HALF_UP, Decimal

from . import spc
from .knowledge import DEFECTS, WHYS


def _points(toys: list[dict]) -> list[dict]:
    groups: dict[tuple[int, int], dict] = {}
    for t in toys:
        k = (t["round"], t["subgroup"])
        g = groups.setdefault(k, {"label": f"R{t['round']}-{t['subgroup'] + 1}", "round": t["round"],
                                  "sub": t["subgroup"], "n": 0, "d": 0, "f": 0})
        g["n"] += 1
        if t.get("defect"):
            g["d"] += 1                      # defective toys made (reject bin + sleigh audit)
        if t.get("ejected") and not t.get("defect"):
            g["f"] += 1                      # false rejects
    return [groups[k] for k in sorted(groups)]


def _chart_json(c: spc.Chart) -> dict:
    hit = lambda h: {"rule": h.rule, "index": h.index, "text": h.text, "handled": h.handled}
    return {
        "center": c.center,
        "points": [vars(p) for p in c.points],
        "rules": [hit(h) for h in c.rules],
        "newHits": [hit(h) for h in c.new_hits],
        "windowStart": c.window_start,
    }


def _js_round(x: float) -> int:
    """Math.round of JavaScript (halves go up), so Python and browser texts are identical."""
    return math.floor(x + 0.5)


def _fixed(x: float, digits: int = 1) -> str:
    """Number.prototype.toFixed of JavaScript: exact binary value, ties away from zero."""
    return str(Decimal(x).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP))


def _pct(v: float) -> str:
    return f"{_js_round(100 * v)}%"


def inspect(payload: dict) -> dict:
    """Inspector Elf: what is in the reject bin, what Mrs Claus found in the sleigh, lab re-weigh."""
    rnd = payload["round"]
    cur = [t for t in payload["toys"] if t["round"] == rnd]
    counts: dict[str, int] = {}
    caught_player = caught_scale = escaped = 0
    for t in cur:
        if not t.get("defect"):
            continue
        c = DEFECTS[t["defect"]]["cause"]
        counts[c] = counts.get(c, 0) + 1
        if not t.get("ejected"):
            escaped += 1
        elif t.get("ejected_by") == "scale":
            caught_scale += 1
        else:
            caught_player += 1

    false_rejects = fr_player = fr_scale = by_scale = by_player = 0
    diffs: list[float] = []
    for t in cur:
        if not t.get("ejected"):
            continue
        if t.get("ejected_by") == "scale":
            by_scale += 1
        else:
            by_player += 1
        if not t.get("defect"):
            false_rejects += 1
            if t.get("ejected_by") == "scale":
                fr_scale += 1
            else:
                fr_player += 1
        if t.get("reference_g") is not None:
            diffs.append(t["reading_g"] - t["reference_g"])

    spec = payload.get("spec_g") or {"lsl": 390, "usl": 410}
    tol = spec["usl"] - spec["lsl"]
    sb = spc.scale_bias(diffs, tol)
    bias, half, nb = sb["bias"], sb["half"], sb["n"]
    if nb < 2:
        bias_text = "Scale check: not enough toys in the bin to estimate a bias."
    else:
        bias_text = (f"Scale check (reference re-weigh of the bin): bias {'+' if bias >= 0 else ''}{_fixed(bias)} g "
                     f"± {_fixed(half)} g (n = {nb}); limit ±{_fixed(sb['limit'], 0)} g = 25% of the {tol:g} g tolerance → "
                     f"{'SCALE SUSPECT.' if sb['suspect'] else 'scale OK.'}")
    par = spc.pareto(counts)
    den = caught_player + caught_scale + escaped
    return {
        "pareto": par,
        "false_rejects": false_rejects,
        "inspection": {"caught_by_player": caught_player, "caught_by_scale": caught_scale, "escaped": escaped,
                       "efficiency": (caught_player + caught_scale) / den if den else None},
        "rejects": {"by_player": by_player, "by_scale": by_scale,
                    "false_by_player": fr_player, "false_by_scale": fr_scale},
        "scale_bias_g": _js_round(bias * 10) / 10,
        "scale_bias_raw": bias,
        "scale_bias_ci_g": half,
        "scale_suspect": sb["suspect"],
        "inspector": (f"Inspector Elf: sleigh audit found {escaped} defective toy(s) shipped. "
                      f"{by_player + by_scale} toy{'' if by_player + by_scale == 1 else 's'} in the reject bin "
                      f"({by_player} by you, {by_scale} by the scale). {par['total']} defective made in total "
                      f"(bin + sleigh), {false_rejects} good ({fr_player} by you, {fr_scale} by the scale). {bias_text}"),
    }


def control(payload: dict) -> dict:
    """SPC Elf: the two p-charts, with rules restarting after each line stop."""
    pts = _points(payload["toys"])
    stops = payload.get("stops") or []
    stop_rounds = [s["round"] for s in stops]
    rounds = [p["round"] for p in pts]
    rnd = payload["round"]
    chart = spc.segmented_chart([(p["label"], p["n"], p["d"]) for p in pts], rounds,
                                payload["p0"], stop_rounds, rnd)
    chart_fr = spc.segmented_chart([(p["label"], p["n"], p["f"]) for p in pts], rounds,
                                   payload["p0_false"], stop_rounds, rnd)
    hits = list(dict.fromkeys(["defects: " + h.text for h in chart.new_hits] +
                              ["false rejects: " + h.text for h in chart_fr.new_hits]))
    ws = pts[chart.window_start]
    last_stop = stops[-1] if stops else None
    if last_stop:
        span = f"round {ws['round']}" if ws["round"] == rnd else f"rounds {ws['round']}–{rnd}"
        c = last_stop.get("cause")
        what = f"{c} fix" if c and c != "Unclear" else "line stop"
        window_text = f"Window: since the {what} after round {last_stop['round']} ({span})."
    else:
        window_text = "Window: whole history (" + ("round 1" if rnd == 1 else f"rounds 1–{rnd}") + ")."
    cur_idx = [i for i, p in enumerate(pts) if p["round"] == rnd]
    vals = lambda c: ", ".join(_pct(c.points[i].p) for i in cur_idx)
    ucl = lambda c: _pct(c.points[cur_idx[0]].ucl) if cur_idx else "–"
    numbers = (f"Round {rnd}: defects {vals(chart)} (UCL {ucl(chart)}); good toys rejected "
               f"{vals(chart_fr)} (UCL {ucl(chart_fr)}).")
    handled_txt = (" Earlier out-of-control points were handled by the line stop (shown hollow)."
                   if any(h.handled for h in chart.rules + chart_fr.rules) else "")
    signal = bool(chart.new_hits or chart_fr.new_hits)
    return {
        "chart": _chart_json(chart),
        "chart_false": _chart_json(chart_fr),
        "signal": signal,
        "rules_triggered": hits,
        "spc": (f"SPC Elf — {window_text} {numbers} " +
                ("OUT OF CONTROL: " + "; ".join(hits) + ". The Root-Cause Elf investigates." if signal
                 else "No rule triggered → in statistical control, common-cause noise only. Keep running.")
                + handled_txt),
        # facts kept for the root-cause elf and the auditor
        "current_p": {"defects": [c for c in (chart.points[i].p for i in cur_idx)],
                      "false_rejects": [chart_fr.points[i].p for i in cur_idx]},
        "ucl": {"defects": chart.points[cur_idx[0]].ucl if cur_idx else None,
                "false_rejects": chart_fr.points[cur_idx[0]].ucl if cur_idx else None},
    }


def choose_cause(insp: dict, ctrl: dict) -> dict | None:
    """Pick the root cause from the data (never from the LLM). Returns the template RCA, or None."""
    if not ctrl["signal"]:
        return None
    def_signal, fr_signal = bool(ctrl["chart"]["newHits"]), bool(ctrl["chart_false"]["newHits"])
    par = insp["pareto"]
    top = share = why = None
    if fr_signal and insp["scale_suspect"]:
        top, why = "Measurement", f"the scale reads {_fixed(insp['scale_bias_raw'])} g off the reference"
    elif def_signal and par["rows"]:
        top, share = par["rows"][0]["key"], par["rows"][0]["count"] / par["total"]
        # name a cause only if it clearly dominates: ≥ 50 % of the defects and no tie with the 2nd
        rows = par["rows"]
        if not (share >= 0.5 and (len(rows) < 2 or rows[0]["count"] > rows[1]["count"])):
            top, why = "Unclear", rows[0]["key"]
    elif fr_signal:
        top, why = "Inspection", "good toys are rejected although the scale is accurate"
    if not top:
        return None
    if top == "Unclear":
        narrative = (f"Root-Cause Elf: Unclear — no single cause stands out (the biggest, {why}, is only "
                     f"{_js_round(100 * share)}% of this round's defects). Possibly a false alarm: "
                     "keep running and watch the next round.")
    else:
        lead = (f"{top} accounts for {_js_round(100 * share)}% of this round's defects." if share is not None
                else f"{top} — the problem is not the toys: {why}.")
        w5 = WHYS[top][4]
        narrative = f"Root-Cause Elf: {lead} Five whys point to: {w5[0].lower()}{w5[1:]}."
    return {"top_cause": top, "share": share, "whys": list(WHYS[top]), "narrative": narrative}


def assemble(payload: dict, insp: dict, ctrl: dict, rca: dict | None, source: str = "local rules") -> dict:
    """The report sent back to the game (same keys as web/js/elves-local.js)."""
    signal = ctrl["signal"] and rca is not None
    return {
        "thread_id": f"{payload['game_id']}-r{payload['round']}",
        "source": source,
        "round": payload["round"],
        "chart": ctrl["chart"],
        "chart_false": ctrl["chart_false"],
        "pareto": insp["pareto"],
        "false_rejects": insp["false_rejects"],
        "inspection": insp["inspection"],
        "rejects": insp["rejects"],
        "scale_bias_g": insp["scale_bias_g"],
        "scale_bias_ci_g": insp["scale_bias_ci_g"],
        "scale_suspect": insp["scale_suspect"],
        "signal": ctrl["signal"],
        "rules_triggered": ctrl["rules_triggered"],
        "inspector": insp["inspector"],
        "spc": ctrl["spc"],
        "rca": rca,
        "recommendation": ("watch" if rca and rca["top_cause"] == "Unclear" else "stop") if ctrl["signal"] else "continue",
        "awaiting_santa": signal,
    }


def analyze_round(payload: dict) -> dict:
    """Deterministic elves (no LLM): identical to the browser's local rules."""
    insp, ctrl = inspect(payload), control(payload)
    return assemble(payload, insp, ctrl, choose_cause(insp, ctrl))
