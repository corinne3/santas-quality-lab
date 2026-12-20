"""Statistical engine of Santa's Quality Lab.

Pure functions, no I/O, no LLM. This is the reference implementation; the
browser file ``web/js/spc.js`` mirrors it so the game also works offline, and
``tests/js/parity.mjs`` checks that both give the same numbers.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from statistics import NormalDist

_N = NormalDist()


# ---------------------------------------------------------------- p-chart ---
@dataclass
class Point:
    label: str
    n: int
    d: int
    p: float = 0.0
    ucl: float = 0.0
    lcl: float = 0.0
    s1: float = 0.0
    s2: float = 0.0
    z: float = 0.0


@dataclass
class Hit:
    rule: int
    index: int
    text: str
    handled: bool = False


@dataclass
class Chart:
    center: float
    points: list[Point]
    rules: list[Hit] = field(default_factory=list)
    new_hits: list[Hit] = field(default_factory=list)
    window_start: int = 0


def p_chart(points: list[tuple[str, int, int]], p0: float) -> Chart:
    """p-chart against a known historical standard p0 (Phase II monitoring).

    points: (label, n, defectives) per subgroup.
    """
    out = []
    for label, n, d in points:
        s = math.sqrt(p0 * (1 - p0) / n)
        p = d / n
        out.append(Point(label, n, d, p, p0 + 3 * s, max(0.0, p0 - 3 * s), p0 + s, p0 + 2 * s, (p - p0) / s))
    return Chart(center=p0, points=out, rules=western_electric(out))


def western_electric(pts: list[Point]) -> list[Hit]:
    """Western Electric rules, upper side only (we only care about MORE defects)."""
    z = [p.z for p in pts]
    hits: list[Hit] = []
    for i in range(len(z)):
        if z[i] > 3:
            hits.append(Hit(1, i, "1 point above UCL (3σ)"))
        if i >= 2 and z[i] > 2 and sum(v > 2 for v in z[i - 2:i + 1]) >= 2:
            hits.append(Hit(2, i, "2 of 3 points above 2σ"))
        if i >= 4 and z[i] > 1 and sum(v > 1 for v in z[i - 4:i + 1]) >= 4:
            hits.append(Hit(3, i, "4 of 5 points above 1σ"))
        if i >= 7 and all(v > 0 for v in z[i - 7:i + 1]):
            hits.append(Hit(4, i, "8 points in a row above centre line"))
    return hits


def segmented_chart(points: list[tuple[str, int, int]], rounds: list[int], p0: float,
                    stop_rounds: list[int], current_round: int) -> Chart:
    """p-chart whose rules restart after each corrective action (line stop).

    Each stop starts a new segment. Signals of earlier segments are kept and
    marked ``handled``; ``new_hits`` are the unhandled signals of the current round.
    """
    chart = p_chart(points, p0)
    cuts = [0]
    for r in stop_rounds:
        i = next((k for k, rd in enumerate(rounds) if rd > r), -1)
        if i > 0:
            cuts.append(i)
    cuts.append(len(points))
    chart.rules = []
    for k in range(len(cuts) - 1):
        a, b, last = cuts[k], cuts[k + 1], k == len(cuts) - 2
        for h in p_chart(points[a:b], p0).rules:
            chart.rules.append(Hit(h.rule, h.index + a, h.text, handled=not last))
    first = next((k for k, rd in enumerate(rounds) if rd == current_round), len(points))
    chart.new_hits = [h for h in chart.rules if not h.handled and h.index >= first]
    chart.window_start = cuts[-2]
    return chart


# ----------------------------------------------------------------- Pareto ---
def pareto(counts: dict[str, int]) -> dict:
    rows = sorted(({"key": k, "count": v} for k, v in counts.items() if v > 0),
                  key=lambda r: -r["count"])  # stable: ties keep insertion order (same as JS)
    total = sum(r["count"] for r in rows)
    cum = 0
    for r in rows:
        cum += r["count"]
        r["cum"] = cum / total if total else 0
    return {"rows": rows, "total": total}


# ------------------------------------------------------------ sigma level ---
def sigma_level(defective: int, units: int) -> dict:
    """Defective parts per million and short-term sigma level (1.5 σ shift), capped at 6."""
    if units <= 0:
        return {"ppm": 0.0, "sigma": 6.0}
    y = min(max(1 - defective / units, 1e-9), 1 - 3.4e-6)
    return {"ppm": defective / units * 1e6, "sigma": min(6.0, _N.inv_cdf(y) + 1.5)}


# ------------------------------------------------------------- scale bias ---
def _plain_sum(xs: list[float]) -> float:
    """Left-to-right float sum, like JavaScript's reduce (Python 3.12's sum() is compensated)."""
    total = 0.0
    for x in xs:
        total += x
    return total


def scale_bias(diffs: list[float], tolerance_g: float = 20.0) -> dict:
    """Bias of the line scale vs the lab (reference) scale, from the reject-bin re-weigh.

    Suspect when |bias| >= 25 % of the tolerance AND the 95 % interval excludes 0.
    """
    n = len(diffs)
    bias = _plain_sum(diffs) / n if n else 0.0
    sd = math.sqrt(_plain_sum([(d - bias) ** 2 for d in diffs]) / (n - 1)) if n > 1 else 0.0
    half = 2 * sd / math.sqrt(n) if n > 1 else None
    limit = 0.25 * tolerance_g
    suspect = n >= 3 and abs(bias) >= limit and abs(bias) - half > 0
    return {"bias": bias, "half": half, "n": n, "limit": limit, "suspect": suspect}
