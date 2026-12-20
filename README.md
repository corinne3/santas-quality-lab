# 🎄 Santa's Quality Lab

**Six Sigma meets agentic AI.** A Christmas quality-control game where you catch defective toys, read live
control charts, and let a team of **LangGraph elves** find the root cause, while **Santa (you) stays the human in the loop**.

▶️ **[Play it in your browser](https://corinne3.github.io/santas-quality-lab/)**, no install needed (the online version uses rule-based elves).
To run the LangGraph elves with a local LLM, see [Run locally](#run-locally).

![Gameplay and the elves' quality meeting](docs/game.gif)

---

## Why this project

I spent more than 25 years in the semiconductor industry (reliability, failure analysis, Six Sigma Master Black Belt,
then industrial data science) before leading AI projects. This project puts both worlds in one small, honest system:

- **Real SPC, not decoration**: p-charts against a historical p̄, Western Electric rules, rules restarting after a
  corrective action, Pareto, 5 Whys, the 6M of Ishikawa, and a **measurement-system trap** (biased scale, Gage R&R).
- **Agentic AI with guardrails**: the code decides, the LLM narrates, and an **Auditor Elf** rejects any text that
  contradicts the data.
- **Production habits on a laptop**: a human-in-the-loop interrupt with checkpoints, tracing, an evaluation bench with
  quality gates, CI/CD, Docker. All free, CPU-only, 8 GB of RAM.

## How it plays

| | |
|---|---|
| 🧸 **Inspect** | Toys roll toward Santa's sleigh. Click the ones with a visible defect (paint smear, missing part, crack, wrong tag, frost). |
| ⚖️ **Weigh** | An automatic checkweigher rejects toys outside 400 ± 10 g. Rejected toys are re-weighed on a **lab scale** (reference). |
| 🛷 **Audit** | Mrs Claus audits the sleigh after each round, so defects you miss are still counted: the charts follow the **real process**, and your inspection efficiency is measured separately. |
| 📈 **Monitor** | Two live p-charts: *% defective toys* and *% good toys thrown away* (false rejects). |
| 🧝 **Meet** | After each round the elves hold a quality meeting: verdict, key numbers, root cause, 5 Whys. |
| 🎅 **Decide** | When the process is out of control, Santa decides: **stop the line and fix**, or keep running. |

A hidden **special cause** (one of the 6M) starts at round 2 or 3 and gets worse. Will you see it in the data?
In *Demo mode* you can pick it, for example **Measurement**: the scale starts lying, and good toys are thrown away.

## Architecture in one picture

```mermaid
flowchart LR
    subgraph Browser["Browser (HTML/JS/SVG)"]
        G[Game] -->|round data| R{Backend up?}
        R -->|no| L[Local rules elves]
    end
    R -->|yes| API[FastAPI]
    subgraph Elves["LangGraph elves' meeting"]
        I[Inspector<br/><i>code</i>] --> S[SPC<br/><i>code</i>]
        S -->|in control| W[Write report]
        S -->|out of control| RC[Root cause<br/><i>LLM writes</i>]
        RC --> AU[Auditor<br/><i>code guardrail</i>]
        AU -->|rejected, 1 retry| RC
        AU --> W
        W -->|alarm| SA[Santa<br/><i>interrupt: human in the loop</i>] --> F[Fix]
    end
    API --> I
    RC -.-> O[(Ollama<br/>qwen2.5:1.5b)]
    Elves -.traces.-> P[(Arize Phoenix)]
```

Details, design choices and limits: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Key design choices

1. **The code decides, the LLM narrates.** Statistics, alarms and the root cause are computed in Python. The small
   local model only writes the explanation and the Whys, from facts it is given.
2. **A deterministic Auditor Elf** checks every LLM text: right cause, only numbers from the data, no "all good" during
   an alarm, exactly 5 Whys, a real root cause in Why 5. One retry with its feedback, then a safe template.
3. **"I don't know" is an answer.** If no cause explains at least 50% of the defects, the elves say *no dominant cause,
   possible false alarm* instead of blaming one at random.
4. **Structured outputs.** Ollama is given a JSON schema, so the model cannot forget a field.
5. **One engine, two languages.** The SPC engine exists in Python (agents) and JavaScript (offline game). A parity test
   checks they give identical reports on thousands of simulated rounds.

## Observability: where does the time go?

Every meeting is traced with Arize Phoenix (`SQL_TRACING=1`). In this Measurement alarm, all the code (inspector, SPC,
auditor) takes **< 150 ms**, and the LLM takes **34 s**: a first draft rejected by the Auditor Elf (22.9 s), then an
accepted second draft (11.2 s).

![Phoenix trace of an elves' meeting](docs/phoenix-trace.png)

<details><summary>The exact prompt sent to the model (facts imposed by the code)</summary>

![Phoenix LLM span](docs/phoenix-llm.png)

</details>

## Evaluation

`python -m evals.run_evals` simulates hundreds of games (6 special causes and a healthy factory, played by a careful,
an average and a *lazy* player who catches nothing). The CI fails if a quality gate fails.

| Gate (careful and average players) | Result | Gate |
|---|---|---|
| Special cause found and fixed | **100%** | ≥ 85% |
| Right root cause at the first alarm | **100%** | ≥ 90% |
| Healthy factory: wrong cause blamed | **0%** of rounds | ≤ 5% |
| Auditor catches injected lies | **100%** | 100% |
| Auditor accepts honest texts | **100%** | 100% |

Even the lazy player's factories are diagnosed, thanks to the sleigh audit. Alarms with no dominant cause (about 3% of
rounds on a healthy factory) are reported honestly as possible false alarms. Full table: [evals/results.md](evals/results.md).
`--judge` adds an optional LLM-as-judge, compared with the deterministic auditor.

## Run locally

Requirements: Python 3.12, [Ollama](https://ollama.com) (optional: without it the elves fall back to a fake model).

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
ollama pull qwen2.5:1.5b
.venv\Scripts\python -m lab.server            # → http://127.0.0.1:8000
```

```powershell
.venv\Scripts\python -m pytest -q             # 41 tests: SPC, JS/Python parity, auditor, graph, API
.venv\Scripts\python -m evals.run_evals       # evaluation bench + quality gates
```

Tracing (optional):

```powershell
.venv\Scripts\python -m pip install -r requirements-observability.txt
.venv\Scripts\python -m phoenix.server.main serve      # terminal 1 → http://localhost:6006
$env:SQL_TRACING="1"; .venv\Scripts\python -m lab.server   # terminal 2
```

Docker (game and elves; Ollama on the host): `docker build -t santas-quality-lab . && docker run -p 8000:8000 santas-quality-lab`.

## Learn SPC with Santa

New to control charts? **[docs/LEARN-SPC.md](docs/LEARN-SPC.md)** explains everything the game shows: p-charts, UCL,
Western Electric rules, the 6M, false rejects, measurement-system analysis, process capability vs. inspection efficiency.

## Project layout

| Path | What |
|---|---|
| `web/` | The game (HTML/JS/SVG, no framework), offline rule-based elves |
| `lab/spc.py`, `lab/analysis.py` | Statistical engine and deterministic analysis |
| `lab/graph.py` | LangGraph meeting, checkpoints, human-in-the-loop interrupt |
| `lab/narrator.py`, `lab/auditor.py` | LLM writer (Ollama / fake) and the guardrail |
| `lab/server.py` | FastAPI backend serving the game and the elves |
| `lab/simulator.py`, `evals/` | Headless factory simulator and evaluation bench |
| `tests/` | pytest suite and the JS/Python parity check |
| `.github/workflows/ci.yml` | Tests, evals, Docker smoke test, GitHub Pages deploy |

## Built with

LangGraph · LangChain-Ollama · Ollama (qwen2.5:1.5b) · FastAPI · Arize Phoenix / OpenInference · pytest ·
GitHub Actions · Docker · vanilla JavaScript and SVG. Developed with AI pair-programming (Claude).

## License

MIT © 2026 Corinne Bergès. The Santa drawing and all game art are original SVG.
