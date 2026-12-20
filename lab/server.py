"""Local web server: serves the game and exposes the LangGraph elves.

    python -m lab.server            → http://127.0.0.1:8000

Endpoints (all JSON):
    GET  /api/health                          which elves are answering
    POST /api/rounds                          round payload → report (may pause at Santa)
    POST /api/rounds/{thread_id}/decision     {"decision": "stop" | "continue"} → outcome
    POST /api/season                          season summary → Santa's letter
"""
import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .observability import setup_tracing

WEB = Path(__file__).resolve().parents[1] / "web"

app = FastAPI(title="Santa's Quality Lab", version="0.1.0")
_elves = None


def elves():
    global _elves
    if _elves is None:
        setup_tracing()                 # before LangChain objects are created
        from .graph import Elves
        _elves = Elves()
    return _elves


class Decision(BaseModel):
    decision: Literal["stop", "continue"]


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "elves": elves().label}


# plain `def` endpoints: FastAPI runs them in a thread pool, so a slow CPU LLM call never blocks the server
@app.post("/api/rounds")
def analyze_round(payload: dict) -> dict:
    for key in ("game_id", "round", "toys", "p0", "p0_false"):
        if key not in payload:
            raise HTTPException(422, f"missing field: {key}")
    return elves().analyze(payload)


@app.post("/api/rounds/{thread_id}/decision")
def decide(thread_id: str, body: Decision) -> dict:
    try:
        return elves().decide(thread_id, body.decision)
    except (KeyError, TypeError) as exc:
        raise HTTPException(404, f"no meeting waiting for Santa with id {thread_id}") from exc


@app.post("/api/season")
def season(summary: dict) -> dict:
    return elves().season_letter(summary)


app.mount("/", StaticFiles(directory=WEB, html=True), name="game")   # last: the game itself


def main() -> None:
    import uvicorn

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    print(f"🎄 Santa's Quality Lab → http://{host}:{port}   (elves: {elves().label})")
    uvicorn.run(app, host=host, port=port, log_level="warning")


if __name__ == "__main__":
    main()
