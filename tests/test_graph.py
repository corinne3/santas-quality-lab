"""The LangGraph meeting: routing, auditor retry/fallback, human-in-the-loop pause and resume."""
import pytest

pytest.importorskip("langgraph")

from lab.analysis import analyze_round                      # noqa: E402
from lab.graph import Elves, fake_elves                      # noqa: E402
from lab.narrator import FakeNarrator                        # noqa: E402
from lab.simulator import Factory                            # noqa: E402

try:
    from langgraph.checkpoint.memory import InMemorySaver    # noqa: E402
except ImportError:  # pragma: no cover
    from langgraph.checkpoint.memory import MemorySaver as InMemorySaver


def first_alarm_payload(cause="Machine", seed=3):
    f = Factory(seed, cause, drift_start=2)
    for _ in range(5):
        p = f.play_round()
        if analyze_round(p)["signal"]:
            return p
    raise AssertionError("no alarm")


def test_quiet_round_goes_straight_to_the_report():
    elves = fake_elves()
    rep = elves.analyze(Factory(1, "none").play_round())
    assert not rep["signal"] and not rep["awaiting_santa"] and rep["rca"] is None
    assert rep["source"].startswith("LangGraph elves")


def test_alarm_pauses_at_santa_then_resumes_with_his_decision():
    elves = fake_elves()
    rep = elves.analyze(first_alarm_payload("Machine"))
    assert rep["awaiting_santa"] and rep["rca"]["top_cause"] == "Machine"
    assert rep["audit"]["passed"] and rep["audit"]["attempts"] == 1
    out = elves.decide(rep["thread_id"], "stop")
    assert out["decision"] == "stop" and out["fix_cause"] == "Machine"
    assert "paint machine" in out["note"]


def test_graph_report_equals_the_deterministic_report_except_texts():
    p = first_alarm_payload("Measurement")
    det, rep = analyze_round(p), fake_elves().analyze(p)
    for k in ("signal", "chart", "chart_false", "pareto", "scale_bias_g", "rules_triggered", "inspector", "spc"):
        assert rep[k] == det[k], k
    assert rep["rca"]["top_cause"] == det["rca"]["top_cause"] == "Measurement"


def test_auditor_rejects_a_lie_then_accepts_the_corrected_draft():
    narrator = FakeNarrator(lie="cause")          # lies on the first draft only
    rep = Elves(narrator, InMemorySaver()).analyze(first_alarm_payload("Method"))
    assert rep["audit"]["passed"] and rep["audit"]["attempts"] == 2 and narrator.calls == 2


def test_auditor_falls_back_to_the_template_when_the_llm_keeps_lying():
    narrator = FakeNarrator(lie="always")
    rep = Elves(narrator, InMemorySaver()).analyze(first_alarm_payload("Method"))
    assert rep["audit"]["fallback"] and rep["rca"]["written_by"].startswith("template")
    assert rep["rca"]["top_cause"] == "Method" and narrator.calls == 2


def test_a_crashing_llm_never_blocks_the_game():
    class Down(FakeNarrator):
        def write_rca(self, facts, feedback=None):
            raise TimeoutError("ollama too slow")
    rep = Elves(Down(), InMemorySaver()).analyze(first_alarm_payload("Material"))
    assert rep["awaiting_santa"] and rep["audit"]["fallback"]
    assert "TimeoutError" in rep["audit"]["issues"][0]


def test_full_games_with_the_graph_find_every_cause():
    elves = fake_elves()
    for cause in ["Machine", "Manpower", "Material", "Method", "Environment", "Measurement"]:
        f = Factory(7, cause, drift_start=2)
        for _ in range(5):
            rep = elves.analyze(f.play_round())
            if rep["awaiting_santa"]:
                out = elves.decide(rep["thread_id"], "stop")
                f.decide("stop", out["fix_cause"])
        assert f.fixed, cause


def test_season_letter_is_audited():
    s = {"delivered": 160, "escaped": 4, "caught": 30, "false_rejects": 1, "ppm": 25000.0, "sigma": 3.46,
         "drift_cause": "Machine", "drift_fixed": True, "fixed_round": 3}
    out = fake_elves().season_letter(s)
    assert out["audit"]["passed"] and out["letter"].startswith("Dear Mrs Claus")
