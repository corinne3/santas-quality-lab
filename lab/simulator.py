"""Headless simulation of the workshop, with the same rules as ``web/js/game.js``.

Used by the tests (JS/Python parity) and by the evaluation bench (step 7):
it produces the exact payloads the game sends to the elves, without a browser.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Callable

from .knowledge import DEFECTS, SIX_M

SPECIAL = {"Machine": "paint", "Manpower": "missing", "Material": "crack",
           "Method": "tag", "Environment": "frost", "Measurement": None}


@dataclass
class Config:
    rounds: int = 5
    toys_per_round: int = 40
    toys_after_stop: int = 30
    subgroup: int = 20
    p0: float = 0.075
    p0_false: float = 0.02
    base_rate: float = 0.0125
    drift_rate: float = 0.20
    drift_growth: float = 0.06
    bias_start: float = -14.0
    bias_growth: float = -4.0
    gauge_noise: float = 1.5
    weight_sd: float = 3.0
    spec: dict = field(default_factory=lambda: {"target": 400, "lsl": 390, "usl": 410})


@dataclass
class Player:
    """How the human inspector behaves: chance to catch a visible defect, chance to throw a good toy."""
    skill: float = 0.8
    false_click: float = 0.0


class Factory:
    def __init__(self, seed: int, cause: str | None = None, drift_start: int | None = None,
                 cfg: Config | None = None, player: Player | None = None):
        self.cfg = cfg or Config()
        self.rng = random.Random(seed)
        self.seed = seed
        self.cause = cause if cause is not None else self.rng.choice(SIX_M)   # "none" = healthy factory
        self.drift_start = drift_start or 2 + self.rng.randrange(2)
        self.player = player or Player()
        self.toys: list[dict] = []
        self.stops: list[dict] = []
        self.fixed = False
        self.round = 0

    # --- process -----------------------------------------------------------
    def _drift_on(self) -> bool:
        return self.cause not in (None, "none") and self.round >= self.drift_start and not self.fixed

    def _rates(self) -> dict[str, float]:
        r = {d: self.cfg.base_rate for d in DEFECTS}
        special = SPECIAL.get(self.cause)
        if special and self._drift_on():
            r[special] += self.cfg.drift_rate + self.cfg.drift_growth * (self.round - self.drift_start)
        return r

    def _bias(self) -> float:
        if self.cause == "Measurement" and self._drift_on():
            return self.cfg.bias_start + self.cfg.bias_growth * (self.round - self.drift_start)
        return 0.0

    def _defect(self) -> str | None:
        u, acc = self.rng.random(), 0.0
        for d, p in self._rates().items():
            acc += p
            if u < acc:
                return d
        return None

    def play_round(self) -> dict:
        """Produce one round and return the payload the game would send to the elves."""
        self.round += 1
        c = self.cfg
        n = c.toys_after_stop if self.stops and self.stops[-1]["round"] == self.round - 1 else c.toys_per_round
        for i in range(n):
            defect = self._defect()
            ref = 372 + 12 * self.rng.random() if defect == "underfill" else c.spec["target"] + c.weight_sd * self.rng.gauss(0, 1)
            reading = ref + self._bias() + c.gauge_noise * self.rng.gauss(0, 1)
            toy = {"round": self.round, "subgroup": i // c.subgroup, "toy": self.rng.choice(["bear", "ball", "block"]),
                   "defect": defect, "reading_g": round(reading, 1), "reference_g": round(ref, 1),
                   "ejected": False, "ejected_by": None}
            if reading < c.spec["lsl"] or reading > c.spec["usl"]:
                toy.update(ejected=True, ejected_by="scale")
            elif defect and defect != "underfill" and self.rng.random() < self.player.skill:
                toy.update(ejected=True, ejected_by="player")
            elif not defect and self.rng.random() < self.player.false_click:
                toy.update(ejected=True, ejected_by="player")
            self.toys.append(toy)
        return self.payload()

    def payload(self) -> dict:
        return {
            "game_id": f"sim-{self.seed}", "round": self.round, "p0": self.cfg.p0, "p0_false": self.cfg.p0_false,
            "subgroup_size": self.cfg.subgroup, "spec_g": self.cfg.spec,
            "since_round": self.stops[-1]["round"] + 1 if self.stops else 1, "stops": list(self.stops),
            "toys": [{**t, "reference_g": t["reference_g"] if t["ejected"] else None,
                      "found_in": "reject bin" if t["ejected"] else "sleigh audit"} for t in self.toys],
        }

    def decide(self, decision: str, fix_cause: str | None) -> None:
        """Santa's decision after a meeting. Stopping fixes the drift only if the right cause is fixed."""
        if decision == "stop":
            self.stops.append({"round": self.round, "cause": fix_cause})
            if fix_cause == self.cause:
                self.fixed = True


def play_game(seed: int, cause: str | None, analyze: Callable[[dict], dict],
              policy: Callable[[dict], str] = lambda rep: "stop" if rep["recommendation"] == "stop" else "continue",
              **kw) -> dict:
    """Play a full game with an elves function and a Santa policy; return a trace for evaluation."""
    f = Factory(seed, cause, **kw)
    trace = {"seed": seed, "cause": f.cause, "drift_start": f.drift_start, "rounds": []}
    for _ in range(f.cfg.rounds):
        rep = analyze(f.play_round())
        decision = policy(rep) if rep.get("awaiting_santa") else "none"
        fix = rep["rca"]["top_cause"] if rep.get("rca") and decision == "stop" else None
        trace["rounds"].append({"round": f.round, "signal": rep["signal"], "top_cause": fix or (rep["rca"] or {}).get("top_cause"),
                                "decision": decision, "report": rep})
        if decision != "none":
            f.decide(decision, fix)
    trace["fixed"] = f.fixed
    return trace
