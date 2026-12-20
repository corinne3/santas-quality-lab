"""The elves' quality meeting as a LangGraph state graph.

    START → inspector → spc ──(in control)──────────────────────────→ write_report → END
                              └─(out of control)→ root_cause → auditor ─┘      │
                                       ▲               │ (rejected: retry once) │
                                       └───────────────┘                        ▼
                                                              santa (interrupt: human in the loop)
                                                                                │
                                                                               fix → END

* inspector, spc, auditor, write_report, fix: plain code (fast, reproducible)
* root_cause: the only LLM call; it writes, the code has already decided
* santa: ``interrupt()`` pauses the graph until the player clicks; the state is
  saved by a checkpointer (SQLite file), so the meeting resumes exactly where it stopped
"""
import os
import sqlite3
import threading
import time
import uuid
from typing import Optional, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from . import analysis
from .auditor import audit, audit_letter
from .knowledge import FIX
from .narrator import FakeNarrator, Narrator, letter_template, make_narrator, rca_facts

MAX_ATTEMPTS = 2   # first draft + one retry with the auditor's feedback, then template fallback


class MeetingState(TypedDict, total=False):
    payload: dict
    inspection: dict
    control: dict
    facts: Optional[dict]
    template: Optional[dict]
    draft: Optional[dict]
    llm_error: Optional[str]
    llm_seconds: float
    attempts: int
    audit: Optional[dict]
    rca: Optional[dict]
    report: dict
    decision: Optional[str]
    outcome: Optional[dict]


def build_graph(narrator: Narrator, checkpointer=None):
    def inspector(state: MeetingState) -> dict:
        return {"inspection": analysis.inspect(state["payload"])}

    def spc(state: MeetingState) -> dict:
        return {"control": analysis.control(state["payload"])}

    def after_spc(state: MeetingState) -> str:
        return "root_cause" if state["control"]["signal"] else "write_report"

    def root_cause(state: MeetingState) -> dict:
        insp, ctrl = state["inspection"], state["control"]
        template = analysis.choose_cause(insp, ctrl)          # the cause is chosen by code
        if template["top_cause"] == "Unclear":                 # nothing to explain: no LLM call
            return {"template": template, "facts": None, "draft": None, "llm_error": None, "attempts": 0}
        facts = rca_facts(analysis.assemble(state["payload"], insp, ctrl, template))
        prev = state.get("audit")
        feedback = "; ".join(prev["issues"]) if prev and not prev["passed"] else None
        t0 = time.perf_counter()
        try:
            draft, err = narrator.write_rca(facts, feedback), None
        except Exception as exc:                               # LLM down, timeout, bad JSON…
            draft, err = None, f"{type(exc).__name__}: {exc}"
        return {"template": template, "facts": facts, "draft": draft, "llm_error": err,
                "llm_seconds": round(state.get("llm_seconds", 0) + time.perf_counter() - t0, 2),
                "attempts": state.get("attempts", 0) + 1}

    def auditor(state: MeetingState) -> dict:
        n = state["attempts"]
        if state["template"]["top_cause"] == "Unclear":
            return {"audit": {"passed": True, "issues": [], "attempts": 0, "fallback": False, "llm_seconds": None,
                              "skipped": "no dominant cause: rule-based message, no LLM needed"},
                    "rca": {**state["template"], "written_by": "rules (no dominant cause)"}}
        if state.get("draft") is None:
            result = {"passed": False, "issues": [f"no draft ({state.get('llm_error')})"]}
        else:
            result = audit(state["draft"], state["facts"], signal=True)
        summary = {**result, "attempts": n, "fallback": False, "llm_seconds": state.get("llm_seconds")}
        if result["passed"]:
            text = state["draft"]["narrative"]
            if not text.startswith("Root-Cause Elf"):
                text = "Root-Cause Elf: " + text            # always show who is speaking
            rca = {**state["template"], "narrative": text, "whys": state["draft"]["whys"],
                   "written_by": narrator.label}
        elif n < MAX_ATTEMPTS and state.get("draft") is not None:
            return {"audit": summary, "rca": None}            # → retry with feedback
        else:
            rca = {**state["template"], "written_by": "template (auditor fallback)"}
            summary["fallback"] = True
        return {"audit": summary, "rca": rca}

    def after_audit(state: MeetingState) -> str:
        return "write_report" if state.get("rca") else "root_cause"

    def write_report(state: MeetingState) -> dict:
        rca = state.get("rca") if state["control"]["signal"] else None
        source = f"LangGraph elves · {narrator.label}"
        report = analysis.assemble(state["payload"], state["inspection"], state["control"], rca, source)
        if rca:
            report["audit"] = state.get("audit")
        return {"report": report}

    def after_report(state: MeetingState) -> str:
        return "santa" if state["report"]["awaiting_santa"] else END

    def santa(state: MeetingState) -> dict:
        # Human in the loop: the graph pauses here until the player decides.
        decision = interrupt({"question": "Stop the line or keep running?",
                              "recommendation": state["report"]["recommendation"],
                              "root_cause": state["report"]["rca"]["top_cause"]})
        return {"decision": decision if decision in ("stop", "continue") else "continue"}

    def fix(state: MeetingState) -> dict:
        cause = state["report"]["rca"]["top_cause"]
        stop = state["decision"] == "stop"
        return {"outcome": {
            "decision": state["decision"],
            "fix_cause": cause if stop else None,
            "note": (f"Santa stops the line. The elves {FIX[cause]}." if stop
                     else "Santa keeps the line running. Ho ho... hope that was right!"),
        }}

    g = StateGraph(MeetingState)
    for name, fn in [("inspector", inspector), ("spc", spc), ("root_cause", root_cause), ("auditor", auditor),
                     ("write_report", write_report), ("santa", santa), ("fix", fix)]:
        g.add_node(name, fn)
    g.add_edge(START, "inspector")
    g.add_edge("inspector", "spc")
    g.add_conditional_edges("spc", after_spc, ["root_cause", "write_report"])
    g.add_edge("root_cause", "auditor")
    g.add_conditional_edges("auditor", after_audit, ["root_cause", "write_report"])
    g.add_conditional_edges("write_report", after_report, ["santa", END])
    g.add_edge("santa", "fix")
    g.add_edge("fix", END)
    return g.compile(checkpointer=checkpointer)


def make_checkpointer(path: Optional[str] = None):
    """SQLite checkpoints (survive a server restart); in-memory if the sqlite saver is not installed."""
    path = path or os.getenv("SQL_CHECKPOINTS", "lab_checkpoints.sqlite")
    try:
        from langgraph.checkpoint.sqlite import SqliteSaver
        return SqliteSaver(sqlite3.connect(path, check_same_thread=False))
    except ImportError:
        try:
            from langgraph.checkpoint.memory import InMemorySaver
        except ImportError:  # older langgraph
            from langgraph.checkpoint.memory import MemorySaver as InMemorySaver
        return InMemorySaver()


class Elves:
    """Facade used by the web server and the evaluation bench."""

    def __init__(self, narrator: Optional[Narrator] = None, checkpointer=None):
        self.narrator = narrator or make_narrator()
        self.graph = build_graph(self.narrator, checkpointer or make_checkpointer())
        self.label = f"LangGraph elves · {self.narrator.label}"
        if hasattr(self.narrator, "warm_up"):           # load the LLM in the background at start-up
            threading.Thread(target=self._warm_up, daemon=True).start()

    def _warm_up(self) -> None:
        try:
            t0 = time.perf_counter()
            self.narrator.warm_up()
            print(f"🔥 {self.narrator.label} loaded in memory ({time.perf_counter() - t0:.1f} s)")
        except Exception as exc:
            print(f"warm-up skipped: {exc}")

    @staticmethod
    def _config(thread_id: str) -> dict:
        return {"configurable": {"thread_id": thread_id}}

    def analyze(self, payload: dict) -> dict:
        """Run the meeting for one round. If the line is out of control the graph pauses at Santa."""
        thread_id = f"{payload['game_id']}-r{payload['round']}-{uuid.uuid4().hex[:6]}"
        fresh = {"payload": payload, "attempts": 0, "llm_seconds": 0.0, "audit": None, "rca": None, "draft": None,
                 "decision": None, "outcome": None}
        state = self.graph.invoke(fresh, self._config(thread_id))
        report = dict(state["report"])
        report["thread_id"] = thread_id
        report["awaiting_santa"] = bool(self.graph.get_state(self._config(thread_id)).next)
        return report

    def decide(self, thread_id: str, decision: str) -> dict:
        """Resume the paused graph with Santa's decision."""
        state = self.graph.invoke(Command(resume=decision), self._config(thread_id))
        return {"thread_id": thread_id, **state["outcome"]}

    def season_letter(self, summary: dict) -> dict:
        """Santa's letter to Mrs Claus, written by the LLM and audited; template if it fails the audit."""
        t0 = time.perf_counter()
        try:
            letter = self.narrator.write_letter(summary)
            check = audit_letter(letter, summary)
        except Exception as exc:
            letter, check = "", {"passed": False, "issues": [f"{type(exc).__name__}: {exc}"]}
        if check["passed"]:
            return {"letter": letter, "source": self.label, "audit": check,
                    "llm_seconds": round(time.perf_counter() - t0, 2)}
        return {"letter": letter_template(summary), "source": "template (auditor fallback)", "audit": check}


def fake_elves() -> Elves:
    """Elves with the deterministic fake model and in-memory checkpoints (tests, CI, evals)."""
    try:
        from langgraph.checkpoint.memory import InMemorySaver
    except ImportError:
        from langgraph.checkpoint.memory import MemorySaver as InMemorySaver
    return Elves(FakeNarrator(), InMemorySaver())
