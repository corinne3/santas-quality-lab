"""Unit tests of the statistical engine on hand-checked cases."""
import math

import pytest

from lab import spc


def pts(ds, n=20):
    return [(f"R{i // 2 + 1}-{i % 2 + 1}", n, d) for i, d in enumerate(ds)]


def test_p_chart_limits_match_textbook_formula():
    c = spc.p_chart(pts([2]), 0.075)
    s = math.sqrt(0.075 * 0.925 / 20)
    assert c.points[0].ucl == pytest.approx(0.075 + 3 * s)      # ≈ 25.2 %
    assert c.points[0].ucl == pytest.approx(0.2517, abs=1e-4)
    assert c.points[0].lcl == 0.0                                 # clipped at 0
    assert c.points[0].p == pytest.approx(0.10)


def test_in_control_process_triggers_no_rule():
    assert spc.p_chart(pts([1, 2, 1, 0, 2, 1, 2, 1]), 0.075).rules == []


def test_rule1_one_point_above_ucl():
    hits = spc.p_chart(pts([1, 2, 7]), 0.075).rules
    assert [(h.rule, h.index) for h in hits] == [(1, 2)]


def test_rule2_two_of_three_above_2_sigma():
    # 2σ limit ≈ 19.3 % -> 4/20 = 20 % is above 2σ but below UCL
    hits = spc.p_chart(pts([1, 4, 4]), 0.075).rules
    assert (2, 2) in [(h.rule, h.index) for h in hits]
    assert all(h.rule != 1 for h in hits)


def test_rule4_eight_points_above_centre():
    hits = spc.p_chart(pts([2] * 8), 0.075).rules          # 10 % > 7.5 % eight times
    assert (4, 7) in [(h.rule, h.index) for h in hits]


def test_segments_restart_rules_after_a_line_stop():
    points = pts([1, 1, 7, 6, 2, 1])                         # rounds 1..3, alarm in round 2
    rounds = [1, 1, 2, 2, 3, 3]
    c = spc.segmented_chart(points, rounds, 0.075, stop_rounds=[2], current_round=3)
    assert c.window_start == 4
    assert c.new_hits == []                                  # round 3 is clean
    assert {h.index for h in c.rules if h.handled} == {2, 3}  # old alarms remembered


def test_new_hits_only_report_the_current_round():
    points = pts([1, 1, 7, 1])
    c = spc.segmented_chart(points, [1, 1, 2, 2], 0.075, [], current_round=2)
    assert [h.index for h in c.new_hits] == [2]


def test_pareto_sorted_with_cumulative_share():
    par = spc.pareto({"Material": 1, "Machine": 6, "Method": 0, "Manpower": 3})
    assert [r["key"] for r in par["rows"]] == ["Machine", "Manpower", "Material"]
    assert par["total"] == 10
    assert par["rows"][-1]["cum"] == pytest.approx(1.0)


def test_sigma_level_of_six_sigma_is_capped_at_6():
    assert spc.sigma_level(0, 100)["sigma"] == pytest.approx(6.0, abs=1e-3)
    assert spc.sigma_level(66_807, 1_000_000)["sigma"] == pytest.approx(3.0, abs=0.01)


def test_scale_bias_detects_a_biased_scale_only():
    ok = spc.scale_bias([0.5, -1.0, 1.2, -0.3, 0.8])
    bad = spc.scale_bias([-14.2, -13.1, -15.0, -14.6, -13.9])
    few = spc.scale_bias([-14.0])
    assert not ok["suspect"] and bad["suspect"] and not few["suspect"]
    assert bad["bias"] == pytest.approx(-14.16)
    assert few["half"] is None
