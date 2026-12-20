"""The Auditor Elf accepts honest texts and catches contradictions with the data."""
import pytest

from lab.analysis import analyze_round
from lab.auditor import audit, audit_letter
from lab.narrator import FakeNarrator, letter_template, rca_facts
from lab.simulator import Factory


def alarm_report(cause: str, seed: int = 3) -> dict:
    f = Factory(seed, cause, drift_start=2)
    for _ in range(5):
        rep = analyze_round(f.play_round())
        if rep["signal"]:
            return rep
    raise AssertionError(f"no alarm for {cause}")


CAUSES = ["Machine", "Manpower", "Material", "Method", "Environment", "Measurement"]


@pytest.mark.parametrize("cause", CAUSES)
def test_honest_text_passes(cause):
    rep = alarm_report(cause)
    facts = rca_facts(rep)
    assert audit(FakeNarrator().write_rca(facts), facts)["passed"]
    # the deterministic template used as fallback must pass too
    assert audit({"narrative": rep["rca"]["narrative"], "whys": rep["rca"]["whys"]}, facts)["passed"]


@pytest.mark.parametrize("lie", ["cause", "number"])
def test_lies_are_caught(lie):
    facts = rca_facts(alarm_report("Machine"))
    res = audit(FakeNarrator(lie=lie).write_rca(facts), facts)
    assert not res["passed"] and res["issues"]


def test_common_words_are_not_mistaken_for_causes():
    facts = rca_facts(alarm_report("Material"))
    draft = {"narrative": "Root-Cause Elf: Material is the root cause; incoming material inspection was paused "
                          "and the machine kept running.",
             "whys": ["a", "b", "c", "d", "Incoming inspection was paused by the supplier team"]}
    assert audit(draft, facts)["passed"]


def test_all_clear_text_during_an_alarm_is_rejected():
    facts = rca_facts(alarm_report("Method"))
    draft = {"narrative": "Root-Cause Elf: Method looks fine, the line is in control.", "whys": list("abcde")}
    assert "everything is fine" in " ".join(audit(draft, facts)["issues"])


def test_wrong_number_of_whys_is_rejected():
    facts = rca_facts(alarm_report("Method"))
    assert not audit({"narrative": "Root-Cause Elf: Method.", "whys": ["a", "b"]}, facts)["passed"]


def test_letter_audit():
    s = {"delivered": 162, "escaped": 3, "caught": 38, "false_rejects": 2, "ppm": 18518.5, "sigma": 3.59,
         "drift_cause": "Machine", "drift_fixed": True, "fixed_round": 3}
    assert audit_letter(letter_template(s), s)["passed"]
    bad = "Dear Mrs Claus, we delivered 999 toys and only 1 defect. Ho ho ho"
    assert not audit_letter(bad, s)["passed"]


def test_why5_that_only_repeats_the_cause_is_rejected():
    facts = rca_facts(alarm_report("Environment"))
    whys = ["5 toys came out with frost", "Toys wait near the door", "Buffer zone moved", "Layout changed",
            "Environment is the root cause."]
    res = audit({"narrative": "Root-Cause Elf: Environment is the root cause.", "whys": whys}, facts)
    assert not res["passed"] and "why 5" in res["issues"][0]
    whys[4] = "No temperature check in the layout-change procedure"
    assert audit({"narrative": "Root-Cause Elf: Environment is the root cause.", "whys": whys}, facts)["passed"]
