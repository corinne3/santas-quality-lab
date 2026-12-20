"""HTTP API used by the game (FastAPI), with the fake model."""
import pytest

pytest.importorskip("fastapi")
pytest.importorskip("langgraph")
pytest.importorskip("httpx")

from fastapi.testclient import TestClient    # noqa: E402

from lab.analysis import analyze_round        # noqa: E402
from lab.simulator import Factory             # noqa: E402


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("SQL_MODEL", "fake")
    monkeypatch.setenv("SQL_CHECKPOINTS", str(tmp_path / "cp.sqlite"))
    from lab import server
    server._elves = None
    return TestClient(server.app)


def test_health_and_game_page(client):
    assert client.get("/api/health").json()["elves"].startswith("LangGraph elves")
    assert "Santa's Quality Lab" in client.get("/").text


def test_round_pause_and_decision_roundtrip(client):
    f = Factory(3, "Machine", drift_start=2)
    for _ in range(5):
        p = f.play_round()
        if analyze_round(p)["signal"]:
            break
    rep = client.post("/api/rounds", json=p).json()
    assert rep["awaiting_santa"]
    out = client.post(f"/api/rounds/{rep['thread_id']}/decision", json={"decision": "stop"}).json()
    assert out["fix_cause"] == "Machine"
    assert client.post(f"/api/rounds/{rep['thread_id']}/decision", json={"decision": "maybe"}).status_code == 422


def test_bad_payload_is_rejected(client):
    assert client.post("/api/rounds", json={"round": 1}).status_code == 422


def test_season_letter(client):
    s = {"delivered": 160, "escaped": 4, "caught": 30, "false_rejects": 1, "ppm": 25000.0, "sigma": 3.46,
         "drift_cause": "Machine", "drift_fixed": True, "fixed_round": 3}
    assert client.post("/api/season", json=s).json()["letter"].startswith("Dear Mrs Claus")
