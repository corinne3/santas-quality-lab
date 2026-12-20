"""The only place where an LLM is used: it *writes* the elves' texts.

Facts (numbers, root cause) are decided by code and given to the narrator; the
Auditor Elf then checks that the text did not change them.

* ``FakeNarrator``   – deterministic templates, for tests and CI (no Ollama needed)
* ``OllamaNarrator`` – a small local model (default qwen2.5:1.5b), CPU friendly
"""
from __future__ import annotations

import json
import os
import re
from typing import Protocol

from .knowledge import DEFECTS, FIX, WHYS


class Narrator(Protocol):
    label: str

    def write_rca(self, facts: dict, feedback: str | None = None) -> dict: ...
    def write_letter(self, summary: dict) -> str: ...


# ------------------------------------------------------------------ prompts --
RCA_PROMPT = """You are the Root-Cause Elf (Six Sigma expert) of Santa's toy workshop. The facts are decided: do not change them.
Root cause: {top_cause}. Evidence: {evidence}. Symptom seen this round: {symptom}. Fix: {fix}.
Reasoning to follow (rephrase it): {hints}
Why 1 is already written: "{symptom}". Write Why 2 to Why 5, from that symptom down to the root cause.
Why 5 must say what is missing in the process or organisation (e.g. a check, a schedule, a standard), not just "{top_cause}".
Reply with JSON only, with these 5 keys:
{{"narrative": "<1-2 sentences, max 40 words, naming {top_cause} as the root cause, numbers only from the facts>",
 "why2": "...", "why3": "...", "why4": "...", "why5": "..."}}
Each why: max 14 words. Do not mention any other 6M cause.{feedback}"""

# Ollama "structured outputs": the model is forced to fill exactly these keys (no missing why).
RCA_SCHEMA = {
    "type": "object",
    "properties": {"narrative": {"type": "string"}, **{f"why{i}": {"type": "string"} for i in range(2, 6)}},
    "required": ["narrative", "why2", "why3", "why4", "why5"],
}

LETTER_PROMPT = """You are Santa, Quality Manager of the North Pole workshop. Write a short, warm letter
to Mrs Claus (max 90 words) about this season. Use ONLY these numbers, exactly as written:
- toys delivered: {delivered}
- defective toys that reached children: {escaped}
- defective toys scrapped by inspection: {caught}
- good toys thrown away by mistake: {false_rejects}
- quality level: {sigma} sigma
- hidden problem this season: {drift_cause} — {fixed_text}
Start with "Dear Mrs Claus," and sign "Ho ho ho, Santa, Quality Manager". Plain text only."""


def rca_facts(report: dict) -> dict:
    """The facts given to the root-cause writer (and checked by the auditor)."""
    rca = report["rca"]
    top = rca["top_cause"]
    if top == "Measurement":
        evidence = (f"{report['rejects']['false_by_scale']} good toys thrown away by the scale; "
                    f"line scale reads {abs(report['scale_bias_g'])} g too light vs the lab scale")
    elif top == "Inspection":
        evidence = f"{report['rejects']['false_by_player']} good toys thrown away by the inspector; the scale is accurate"
    else:
        evidence = f"{top} accounts for {round(100 * rca['share'])}% of this round's defective toys"
    defect = next((d["label"] for d in DEFECTS.values() if d["cause"] == top and d["label"] != "Under-filled"),
                  "good toys rejected")
    if top == "Measurement":
        symptom = f"{report['rejects']['false_by_scale']} good toys were thrown away by the scale"
    elif top == "Inspection":
        symptom = f"{report['rejects']['false_by_player']} good toys were thrown away at inspection"
    else:
        count = next((r["count"] for r in report["pareto"]["rows"] if r["key"] == top), 0)
        symptom = f"{count} toys came out with {top} defects (typically: {defect.lower()})"
    return {
        "top_cause": top,
        "evidence": evidence,
        "symptom": symptom,
        "rules": "; ".join(report["rules_triggered"]) or "out of control",
        "defect": defect,
        "fix": FIX[top],
        "hints": " / ".join(WHYS[top]),
        "share_pct": round(100 * rca["share"]) if rca.get("share") is not None else None,
        "bias_g": abs(report["scale_bias_g"]),
        "numbers": _allowed_numbers(report),
    }


def _allowed_numbers(report: dict) -> list[float]:
    """Every number a narrative may legitimately quote."""
    nums = {390, 400, 410, 5, 20, 25, 6}
    rca = report.get("rca") or {}
    if rca.get("share") is not None:
        nums.add(round(100 * rca["share"]))
    for c in ("chart", "chart_false"):
        for p in report[c]["points"]:
            nums.update({round(100 * p["p"]), round(100 * p["ucl"]), p["d"], p["n"]})
    nums.update({abs(report["scale_bias_g"]), round(abs(report["scale_bias_g"]))})
    nums.update(v for v in report["rejects"].values())
    nums.update(v for k, v in report["inspection"].items() if k != "efficiency" and v is not None)
    nums.add(report["round"])
    nums.add(report["pareto"]["total"])
    nums.update(r["count"] for r in report["pareto"]["rows"])
    return sorted(nums)


# --------------------------------------------------------------- fake model --
class FakeNarrator:
    """Deterministic stand-in for the LLM. ``lie`` injects errors to test the auditor."""

    def __init__(self, lie: str | None = None):
        self.label = "fake model"
        self.lie = lie            # None | "cause" | "number" | "always"
        self.calls = 0

    def write_rca(self, facts: dict, feedback: str | None = None) -> dict:
        self.calls += 1
        top = facts["top_cause"]
        whys = list(WHYS[top])
        narrative = f"Root-Cause Elf: {facts['evidence']}. The root cause is {top}: {whys[4][0].lower()}{whys[4][1:]}."
        if self.lie and (self.lie == "always" or (feedback is None)):
            if self.lie in ("cause", "always"):
                other = "Material" if top != "Material" else "Machine"
                narrative = f"Root-Cause Elf: the root cause is clearly {other}, not {top}."
            elif self.lie == "number":
                narrative = f"Root-Cause Elf: {top} explains 97% of the defects."
        return {"narrative": narrative, "whys": whys}

    def write_letter(self, summary: dict) -> str:
        return letter_template(summary)


def letter_template(s: dict) -> str:
    verdict = ("a proud Black Belt season" if s["sigma"] >= 4 else
               "a decent season, with room to improve" if s["sigma"] >= 3 else "a season for a serious kaizen")
    fixed = (f"The elves found the {s['drift_cause']} problem and we fixed it in round {s['fixed_round']}."
             if s.get("drift_fixed") else
             f"A hidden {s['drift_cause']} problem was never fixed: inspection kept the children safe, "
             "but we paid for it in scrap. Next year we fix causes, not symptoms.")
    lesson = " Lesson learned: before judging the toys, check the instrument." if s["drift_cause"] == "Measurement" else ""
    return (f"Dear Mrs Claus,\n\nThis year the workshop delivered {s['delivered']} toys with {s['escaped']} defective "
            f"ones reaching children ({round(s['ppm']):,} ppm, {s['sigma']:.1f} sigma). Inspection scrapped "
            f"{s['caught']} defective toys and {s['false_rejects']} good ones by mistake — {verdict}. {fixed}{lesson}"
            "\n\nHo ho ho,\nSanta, Quality Manager")


# -------------------------------------------------------------- Ollama model --
class OllamaNarrator:
    """Small local model through Ollama (via LangChain, so Phoenix can trace the calls)."""

    def __init__(self, model: str | None = None, base_url: str | None = None, timeout: float = 45.0):
        from langchain_ollama import ChatOllama  # imported lazily: tests do not need it

        self.model = model or os.getenv("SQL_MODEL", "qwen2.5:1.5b")
        self.label = f"{self.model} (Ollama)"
        # keep_alive: the model stays in memory for the whole game (no reload between rounds)
        common = dict(model=self.model, temperature=0.2, keep_alive="30m",
                      base_url=base_url or os.getenv("OLLAMA_HOST", "http://localhost:11434"),
                      client_kwargs={"timeout": timeout})
        self._json = ChatOllama(format=RCA_SCHEMA, num_predict=220, **common)
        self._text = ChatOllama(num_predict=200, **common)
        self._tiny = ChatOllama(num_predict=1, **common)

    def warm_up(self) -> None:
        """Load the model into memory at server start, so the first real call is not slowed by loading."""
        self._tiny.invoke("ok")

    def write_rca(self, facts: dict, feedback: str | None = None) -> dict:
        fb = f"\n\nYour previous answer was rejected by the Auditor Elf: {feedback}. Fix it." if feedback else ""
        msg = self._json.invoke(RCA_PROMPT.format(feedback=fb, **facts))
        data = json.loads(_strip_fences(msg.content))
        # Why 1 is the observed fact, written by code; the LLM writes Why 2..5
        why1 = facts["symptom"][0].upper() + facts["symptom"][1:]
        whys = [why1] + [str(data[f"why{i}"]).strip() for i in range(2, 6) if data.get(f"why{i}")]
        return {"narrative": str(data.get("narrative", "")).strip(), "whys": whys}

    def write_letter(self, summary: dict) -> str:
        fixed_text = (f"found by the elves and fixed in round {summary['fixed_round']}" if summary.get("drift_fixed")
                      else "never fixed")
        msg = self._text.invoke(LETTER_PROMPT.format(sigma=f"{summary['sigma']:.1f}", fixed_text=fixed_text, **summary))
        return msg.content.strip()


def _strip_fences(text: str) -> str:
    return re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()


def make_narrator(kind: str | None = None) -> Narrator:
    """``fake`` or an Ollama model name (env SQL_MODEL). Falls back to fake if Ollama is not reachable."""
    kind = kind or os.getenv("SQL_MODEL", "qwen2.5:1.5b")
    if kind == "fake":
        return FakeNarrator()
    try:
        import httpx

        base = os.getenv("OLLAMA_HOST", "http://localhost:11434")
        tags = httpx.get(f"{base}/api/tags", timeout=2.0).json()
        names = {m["name"] for m in tags.get("models", [])}
        if kind not in names and f"{kind}:latest" not in names:
            raise RuntimeError(f"model {kind} not pulled (run: ollama pull {kind})")
        return OllamaNarrator(kind)
    except Exception as exc:  # Ollama down or model missing: the game must still work
        n = FakeNarrator()
        n.label = f"fake model (Ollama unavailable: {exc})"
        return n
