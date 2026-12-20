# 🎄 Santa's Quality Lab

*Six Sigma meets agentic AI.* A Christmas quality-control game: catch defective toys, read the control charts,
and let a team of **LangGraph elves** find the root cause — while **Santa stays the human in the loop**.

> Work in progress — the full README (architecture, screenshots, user guide) is coming.

## Play

- **Offline / GitHub Pages**: open `web/index.html` in a browser. The elves are simple local rules.
- **With the LangGraph elves** (local, free, CPU-only):

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
ollama pull qwen2.5:1.5b
.venv\Scripts\python -m lab.server        # → http://127.0.0.1:8000
```

The footer of the game shows which elves are answering.

## Test and evaluate

```powershell
.venv\Scripts\python -m pytest -q                       # unit, JS/Python parity, graph, API
.venv\Scripts\python -m evals.run_evals                 # evaluation bench + quality gates
.venv\Scripts\python -m evals.run_evals --graph         # same, through the full LangGraph meeting
.venv\Scripts\python -m evals.run_evals --judge         # + optional LLM-as-judge (needs Ollama)
```

## What is inside

| Part | Where | Notes |
|---|---|---|
| Game (HTML/JS/SVG, no framework) | `web/` | 6M defects, checkweigher + lab scale, sleigh audit, live p-charts |
| Statistical engine | `lab/spc.py`, `lab/analysis.py` | p-charts vs historical p̄, Western Electric rules, segments after a line stop, Pareto, scale bias |
| Elves' meeting (LangGraph) | `lab/graph.py` | inspector → SPC → root cause (LLM) → **Auditor Elf** → Santa (`interrupt`) → fix |
| LLM | `lab/narrator.py` | Ollama `qwen2.5:1.5b`; a deterministic fake model for tests and CI. *The code decides, the LLM narrates.* |
| Guardrail | `lab/auditor.py` | checks every LLM text against the data; one retry, then a safe template |
| API | `lab/server.py` | FastAPI; the game falls back to local rules if it is not running |
| Evaluation | `evals/` | simulated games: detection, diagnosis, false alarms, auditor catch rate |
| Observability | `lab/observability.py` | optional Arize Phoenix traces (`SQL_TRACING=1`) |

## License

MIT — © 2026 Corinne Bergès
