"""The browser elves (JS) and the Python engine must produce identical reports."""
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from lab.analysis import analyze_round
from lab.simulator import Factory, Player

ROOT = Path(__file__).resolve().parents[1]
node = shutil.which("node")


def same(a, b, path="report"):
    if isinstance(a, float) or isinstance(b, float):
        assert a is not None and b is not None, path
        assert math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9), f"{path}: {a} != {b}"
    elif isinstance(a, dict):
        assert set(a) == set(b), f"{path}: keys {set(a) ^ set(b)}"
        for k in a:
            same(a[k], b[k], f"{path}.{k}")
    elif isinstance(a, list):
        assert len(a) == len(b), f"{path}: length"
        for i, (x, y) in enumerate(zip(a, b)):
            same(x, y, f"{path}[{i}]")
    else:
        assert a == b, f"{path}: {a!r} != {b!r}"


def scenarios():
    out = []
    for seed, cause in [(1, "Machine"), (2, "Measurement"), (3, "none"), (4, "Environment"), (5, "Method")]:
        f = Factory(seed, cause, player=Player(skill=0.6, false_click=0.02))
        for _ in range(5):
            p = f.play_round()
            out.append(p)
            rep = analyze_round(p)
            if rep["awaiting_santa"]:
                f.decide("stop", rep["rca"]["top_cause"])
    return out


@pytest.mark.skipif(node is None, reason="node is not installed")
def test_js_and_python_elves_agree_on_every_round():
    payloads = scenarios()
    res = subprocess.run([node, str(ROOT / "tests/js/parity.mjs")], input=json.dumps(payloads),
                         capture_output=True, text=True, check=True)
    js = json.loads(res.stdout)
    assert len(js) == len(payloads) == 25
    for p, a in zip(payloads, js):
        same(analyze_round(p), a, f"round {p['game_id']}/{p['round']}")
