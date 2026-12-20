"""Auditor Elf: a deterministic guardrail against hallucinations.

It checks that the text written by the LLM agrees with the data computed by
code. No LLM here: fast, reproducible and testable. (An optional
LLM-as-judge lives in the evaluation bench, ``evals/``.)
"""
from __future__ import annotations

import re

from .knowledge import CAUSES

ALL_CLEAR = re.compile(r"\b(in (statistical )?control|no problem|nothing unusual|keep running|all good)\b", re.I)
NUMBER = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)\s*(%|g\b)?")


def audit(draft: dict, facts: dict, signal: bool = True) -> dict:
    """Return ``{"passed": bool, "issues": [...]}`` for an RCA draft ``{"narrative", "whys"}``."""
    issues: list[str] = []
    text = (draft.get("narrative") or "").strip()
    whys = draft.get("whys") or []
    top = facts["top_cause"]

    if not text:
        issues.append("empty narrative")
    if top.lower() not in text.lower():
        issues.append(f"the narrative must name the root cause {top}")
    # a cause is "named" when written as a 6M label (capitalised) or after "root cause is/was"
    others = [c for c in CAUSES if c != top and re.search(rf"\b{c}\b", text)]
    m = re.search(r"root cause (?:is|was)\s+(?:clearly\s+|the\s+)?(\w+)", text, re.I)
    if m and m.group(1).lower() in {c.lower() for c in CAUSES} and m.group(1).lower() != top.lower():
        others.append(m.group(1).capitalize())
    others = list(dict.fromkeys(others))
    if others:
        issues.append(f"the narrative names other causes ({', '.join(others)}); only {top} is supported by the data")
    if signal and ALL_CLEAR.search(text):
        issues.append("the narrative says everything is fine although the line is out of control")

    allowed = facts.get("numbers") or []
    for value, unit in NUMBER.findall(text):
        v = float(value)
        if not any(abs(v - a) <= (0.15 if unit == "g" else 1.0) for a in allowed):
            issues.append(f"the number {value}{unit or ''} is not in the data")

    if len(whys) != 5:
        issues.append(f"expected exactly 5 whys, got {len(whys)}")
    for i, w in enumerate(whys, 1):
        if not str(w).strip():
            issues.append(f"why {i} is empty")
        elif len(str(w).split()) > 25:
            issues.append(f"why {i} is too long")
    if len(whys) == 5 and not _states_a_root_cause(str(whys[4]), top):
        issues.append(f"why 5 must say what is missing in the process (a check, a schedule, a standard…), "
                      f"not just repeat '{top}'")
    if len(text.split()) > 70:
        issues.append("the narrative is too long (max 70 words)")
    return {"passed": not issues, "issues": issues}


FILLER = {"the", "a", "an", "is", "was", "are", "root", "cause", "causes", "of", "to", "it", "this", "that",
          "because", "problem", "issue", "main", "real", "factor", "due", "in", "by", "and", "defects", "defect"}


def _states_a_root_cause(why5: str, top: str) -> bool:
    """Why 5 must carry content beyond the cause's name: at least 3 meaningful words."""
    words = [w for w in re.findall(r"[a-z]+", why5.lower()) if w not in FILLER and w != top.lower()]
    return len(words) >= 3


def audit_letter(letter: str, summary: dict) -> dict:
    """The season letter must quote the key numbers correctly and invent none."""
    issues = []
    for key in ("delivered", "escaped"):
        if not re.search(rf"\b{summary[key]}\b", letter):
            issues.append(f"{key} ({summary[key]}) is missing")
    allowed = {summary["delivered"], summary["escaped"], summary["caught"], summary["false_rejects"],
               round(summary["sigma"], 1), round(summary["sigma"]), round(summary.get("ppm", 0)),
               summary.get("fixed_round") or 0, 1, 2, 3, 4, 5, 6}
    for value, unit in NUMBER.findall(letter.replace(",", "")):
        v = float(value)
        if not any(abs(v - a) <= 0.05 for a in allowed):
            issues.append(f"the number {value} is not in the data")
    if not letter.strip().startswith("Dear Mrs Claus"):
        issues.append("must start with 'Dear Mrs Claus'")
    return {"passed": not issues, "issues": issues}
