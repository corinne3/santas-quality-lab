"""Behaviour of the deterministic elves on simulated factories."""
from lab.analysis import analyze_round
from lab.simulator import Factory, Player, play_game


def test_healthy_factory_mostly_raises_no_alarm():
    alarms = sum(r["signal"] for s in range(20) for r in play_game(s, "none", analyze_round)["rounds"])
    assert alarms <= 3          # 100 rounds, false alarm rate kept low


def test_each_special_cause_is_found_by_the_right_elf():
    for cause in ["Machine", "Manpower", "Material", "Method", "Environment", "Measurement"]:
        found = 0
        for seed in range(10):
            t = play_game(seed, cause, analyze_round)
            found += t["fixed"]
        assert found >= 8, cause


def test_lazy_player_does_not_hide_a_process_drift():
    # the sleigh audit makes the blue chart follow the real process
    found = sum(play_game(s, "Machine", analyze_round, player=Player(skill=0.0))["fixed"] for s in range(10))
    assert found >= 8


def test_measurement_alarm_comes_from_false_rejects_and_scale_bias():
    f = Factory(11, "Measurement", drift_start=2)
    f.play_round()
    rep = analyze_round(f.play_round())
    assert rep["signal"] and rep["scale_suspect"]
    assert rep["rca"]["top_cause"] == "Measurement"
    assert rep["chart_false"]["newHits"] and rep["rejects"]["false_by_scale"] > 10


def test_no_dominant_cause_is_reported_as_unclear_not_blamed():
    # an alarm where defects are spread over several causes: the elves must not pick one at random
    toys = []
    def add(rnd, sub, defects, n=20):
        for i in range(n):
            d = defects[i] if i < len(defects) else None
            toys.append({"round": rnd, "subgroup": sub, "toy": "bear", "defect": d, "ejected": bool(d),
                         "ejected_by": "player" if d else None, "reading_g": 400.0, "reference_g": 400.0 if d else None})
    add(1, 0, ["paint", "missing", "crack", "tag", "frost", "paint"])      # 30 % > UCL 25 %
    add(1, 1, ["missing", "crack", "tag", "frost", "paint", "missing"])    # but no cause ≥ 50 %
    payload = {"game_id": "t", "round": 1, "p0": 0.075, "p0_false": 0.02, "toys": toys, "stops": []}
    rep = analyze_round(payload)
    assert rep["signal"] and rep["rca"]["top_cause"] == "Unclear"
    assert rep["recommendation"] == "watch" and "false alarm" in rep["rca"]["narrative"]
