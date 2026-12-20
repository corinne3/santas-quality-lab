"""Evaluation bench of the elves (step 7).

    python -m evals.run_evals                 deterministic elves, ~5 s
    python -m evals.run_evals --graph         full LangGraph meeting with the fake model
    python -m evals.run_evals --judge         + LLM-as-judge (Ollama) next to the Auditor Elf

Simulates hundreds of games (6 special causes + a healthy factory, three kinds of
players) and measures what a quality manager would ask:

* detection  — is the special cause found and fixed? how many rounds late?
* diagnosis  — is the root cause right at the first alarm?
* false alarms — how often does a healthy factory raise an alarm?
* guardrail  — does the Auditor Elf catch injected lies, and accept honest texts?

Writes evals/results.md and evals/results.json; exits with code 1 if a quality gate fails (used by CI).
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path

from lab.analysis import analyze_round
from lab.auditor import audit
from lab.knowledge import SIX_M
from lab.narrator import FakeNarrator, rca_facts
from lab.simulator import Factory, Player

OUT = Path(__file__).resolve().parent
PLAYERS = {"careful": Player(skill=0.9, false_click=0.01),
           "average": Player(skill=0.6, false_click=0.03),
           "lazy": Player(skill=0.0, false_click=0.0)}
GATES = {"detection": 0.85, "diagnosis": 0.90, "false_alarm_rate": 0.05, "auditor_catch": 1.0, "auditor_accept": 1.0}


def make_round_fn(use_graph: bool):
    """Returns analyze(payload) -> (report, resume) where resume(decision) -> fix_cause."""
    if not use_graph:
        return lambda p: (analyze_round(p), lambda d, rep: rep["rca"]["top_cause"] if d == "stop" else None)
    from lab.graph import fake_elves
    elves = fake_elves()
    return lambda p: (elves.analyze(p), lambda d, rep: elves.decide(rep["thread_id"], d)["fix_cause"])


def play(seed: int, cause: str, player: Player, run) -> dict:
    f = Factory(seed, cause, player=player)
    first_alarm = first_cause = None
    alarms = inspection_alarms = unclear_alarms = 0
    for _ in range(f.cfg.rounds):
        rep, resume = run(f.play_round())
        if rep["signal"] and rep["rca"]["top_cause"] == "Inspection":
            inspection_alarms += 1          # the inspector, not the process, is out of control: a true signal
        elif rep["signal"] and rep["rca"]["top_cause"] == "Unclear":
            unclear_alarms += 1             # alarm, but the elves honestly name no cause
        elif rep["signal"]:
            alarms += 1
            if first_alarm is None:
                first_alarm, first_cause = f.round, rep["rca"]["top_cause"]
        if rep.get("awaiting_santa"):                     # Santa follows the elves' advice
            d = "stop" if rep["recommendation"] == "stop" else "continue"
            f.decide(d, resume(d, rep))
    return {"seed": seed, "cause": cause, "drift_start": f.drift_start, "fixed": f.fixed, "alarms": alarms, "inspection_alarms": inspection_alarms, "unclear_alarms": unclear_alarms,
            "first_alarm": first_alarm, "first_cause": first_cause}


def bench_detection(run, seeds: int) -> dict:
    rows = {}
    for pname, player in PLAYERS.items():
        for cause in SIX_M:
            games = [play(s, cause, player, run) for s in range(seeds)]
            found = [g for g in games if g["first_alarm"] is not None and g["first_alarm"] >= g["drift_start"]]
            rows[(pname, cause)] = {
                "detection": sum(g["fixed"] for g in games) / len(games),
                "diagnosis": (sum(g["first_cause"] == cause for g in found) / len(found)) if found else 0.0,
                "delay": statistics.mean(g["first_alarm"] - g["drift_start"] for g in found) if found else None,
            }
        healthy = [play(s, "none", player, run) for s in range(seeds)]
        rows[(pname, "none")] = {"false_alarm_rate": sum(g["alarms"] for g in healthy) / (5 * len(healthy)),
                                 "inspection_alarm_rate": sum(g["inspection_alarms"] for g in healthy) / (5 * len(healthy)),
                                 "unclear_alarm_rate": sum(g["unclear_alarms"] for g in healthy) / (5 * len(healthy))}
    return rows


def bench_auditor(seeds: int) -> dict:
    caught = honest_ok = n = 0
    for cause in SIX_M:
        for s in range(seeds):
            f = Factory(s, cause, drift_start=2)
            rep = next((r for r in (analyze_round(f.play_round()) for _ in range(5)) if r["signal"]), None)
            if rep is None:
                continue
            facts = rca_facts(rep)
            n += 1
            honest_ok += audit(FakeNarrator().write_rca(facts), facts)["passed"]
            caught += all(not audit(FakeNarrator(lie=l).write_rca(facts), facts)["passed"] for l in ("cause", "number"))
    return {"cases": n, "auditor_catch": caught / n, "auditor_accept": honest_ok / n}


def bench_judge(seeds: int) -> dict:
    """Optional LLM-as-judge: a 2nd LLM call grades faithfulness; compared with the deterministic auditor."""
    from langchain_ollama import ChatOllama
    import os
    judge = ChatOllama(model=os.getenv("SQL_JUDGE_MODEL", os.getenv("SQL_MODEL", "qwen2.5:1.5b")), temperature=0,
                       num_predict=5)
    agree = n = 0
    t0 = time.perf_counter()
    for cause in SIX_M:
        for s in range(seeds):
            f = Factory(s, cause, drift_start=2)
            rep = next((r for r in (analyze_round(f.play_round()) for _ in range(5)) if r["signal"]), None)
            if rep is None:
                continue
            facts = rca_facts(rep)
            for lie in (None, "cause"):
                draft = FakeNarrator(lie=lie).write_rca(facts)
                q = (f"FACTS: root cause = {facts['top_cause']}; {facts['evidence']}.\nTEXT: {draft['narrative']}\n"
                     "Is the TEXT faithful to the FACTS? Answer YES or NO.")
                says_ok = "YES" in judge.invoke(q).content.upper()
                agree += says_ok == audit(draft, facts)["passed"]
                n += 1
    return {"judge_cases": n, "judge_agreement_with_auditor": agree / n, "judge_seconds": round(time.perf_counter() - t0, 1)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--graph", action="store_true", help="run the full LangGraph meeting (fake model)")
    ap.add_argument("--judge", action="store_true", help="add an LLM-as-judge (needs Ollama)")
    ap.add_argument("--seeds", type=int, default=20)
    a = ap.parse_args(argv)

    t0 = time.perf_counter()
    det = bench_detection(make_round_fn(a.graph), a.seeds)
    aud = bench_auditor(min(a.seeds, 10))
    judge = bench_judge(min(a.seeds, 3)) if a.judge else None
    secs = round(time.perf_counter() - t0, 1)

    worst = {
        "detection": min(v["detection"] for (p, c), v in det.items() if c != "none" and p != "lazy"),
        "diagnosis": min(v["diagnosis"] for (p, c), v in det.items() if c != "none" and p != "lazy"),
        "false_alarm_rate": max(v["false_alarm_rate"] for (p, c), v in det.items() if c == "none"),
        **{k: aud[k] for k in ("auditor_catch", "auditor_accept")},
    }
    gates = {k: (worst[k] <= GATES[k] if k == "false_alarm_rate" else worst[k] >= GATES[k]) for k in GATES}

    lines = ["# Evaluation results", "",
             f"Elves: {'LangGraph meeting (fake model)' if a.graph else 'deterministic rules'} · "
             f"{a.seeds} games per cell · {secs} s", "",
             "| Player | Special cause | Found & fixed | Right cause at 1st alarm | Delay (rounds) |",
             "|---|---|---|---|---|"]
    for (p, c), v in det.items():
        if c == "none":
            lines.append(f"| {p} | *healthy factory* | wrong cause blamed: {v['false_alarm_rate']:.1%} of rounds | "
                         f"alarms with no dominant cause: {v['unclear_alarm_rate']:.1%} | "
                         f"inspection alarms: {v['inspection_alarm_rate']:.1%} |")
        else:
            d = "–" if v["delay"] is None else f"{v['delay']:.2f}"
            lines.append(f"| {p} | {c} | {v['detection']:.0%} | {v['diagnosis']:.0%} | {d} |")
    lines += ["", f"**Auditor Elf** on {aud['cases']} alarms: catches {aud['auditor_catch']:.0%} of injected lies, "
              f"accepts {aud['auditor_accept']:.0%} of honest texts.", ""]
    if judge:
        lines += [f"**LLM-as-judge** ({judge['judge_cases']} texts, {judge['judge_seconds']} s): agrees with the "
                  f"Auditor Elf on {judge['judge_agreement_with_auditor']:.0%} of cases.", ""]
    lines += ["## Quality gates (careful and average players)", ""]
    for k, ok in gates.items():
        op = "≤" if k == "false_alarm_rate" else "≥"
        lines.append(f"- {'✅' if ok else '❌'} {k}: {worst[k]:.1%} (gate {op} {GATES[k]:.0%})")
    lines += ["", "- The lazy player (catches nothing) shows that the sleigh audit keeps the SPC honest even "
              "when inspection fails.",
              "- On a healthy factory, an *inspection alarm* is not a false alarm: the player throws away more good "
              "toys than the workshop history (2%), and the elves rightly blame inspection, not the process.",
              "- *No dominant cause*: the chart raised an alarm but no cause explains ≥ 50% of the defects; the elves "
              "say so and advise to watch the next round instead of blaming a cause at random."]
    (OUT / "results.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (OUT / "results.json").write_text(json.dumps(
        {"elves": "graph" if a.graph else "rules", "seconds": secs, "worst": worst, "gates": gates, "auditor": aud,
         "judge": judge, "cells": {f"{p}/{c}": v for (p, c), v in det.items()}}, indent=2), encoding="utf-8")
    print("\n".join(lines))
    return 0 if all(gates.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
