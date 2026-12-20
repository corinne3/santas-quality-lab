# Architecture — Santa's Quality Lab

This document explains how the system is built, why, and where its limits are.

## 1. Goals and constraints

| Goal | Constraint that shaped the design |
|---|---|
| A game anyone can play from a link | Static page on GitHub Pages: no server, no API key |
| Real agentic AI (LangGraph, LLM, human in the loop) | CPU-only laptop, 8 GB RAM, no paid API, nothing running overnight |
| Statistically correct SPC | Small subgroups (n = 20), few rounds (5), a human inspector who makes mistakes |
| Trustworthy LLM output | A 1.5 B-parameter model hallucinates numbers and drops fields |
| Reproducible, testable | Seeded games, a fake model, a headless simulator |

## 2. Components

```mermaid
flowchart TB
    subgraph web["web/ — the game (static)"]
        game[game.js<br/>conveyor, checkweigher, sleigh audit, meetings UI]
        art[art.js<br/>original SVG art]
        charts[charts.js<br/>p-charts, Pareto]
        spcjs[spc.js<br/>stats mirror]
        local[elves-local.js<br/>rule-based elves]
        remote[elves-remote.js<br/>backend proxy + fallback]
    end
    subgraph lab["lab/ — Python"]
        server[server.py<br/>FastAPI]
        graph[graph.py<br/>LangGraph meeting]
        analysis[analysis.py<br/>inspector, SPC, cause choice]
        spc[spc.py<br/>p-chart, rules, Pareto, bias]
        narrator[narrator.py<br/>Ollama / fake model]
        auditor[auditor.py<br/>guardrail]
        knowledge[knowledge.py<br/>6M, 5 Whys, fixes]
        sim[simulator.py]
    end
    evals[evals/run_evals.py]
    remote -->|HTTP JSON| server --> graph
    graph --> analysis --> spc
    graph --> narrator
    graph --> auditor
    evals --> sim
    evals --> graph
```

The **same report format** is produced by `elves-local.js` and by the Python elves, so the UI does not care which one
answered. `elves-remote.js` checks `/api/health` when the page loads: if the backend answers, the LangGraph elves are
used, otherwise the local rules. Any backend error during a game also falls back to the local rules, so a game never blocks.

## 3. The elves' meeting (LangGraph)

```mermaid
stateDiagram-v2
    [*] --> inspector
    inspector --> spc
    spc --> write_report: in control
    spc --> root_cause: out of control
    root_cause --> auditor
    auditor --> root_cause: rejected (1 retry, with feedback)
    auditor --> write_report: accepted, or template fallback
    write_report --> [*]: no alarm
    write_report --> santa: alarm
    santa --> fix: resume with "stop" or "continue"
    fix --> [*]
```

| Node | Type | Role |
|---|---|---|
| `inspector` | code | Reject bin (player vs. checkweigher), sleigh audit, lab re-weigh, scale bias with a 95% interval |
| `spc` | code | Two p-charts (defects, false rejects) against historical p̄; Western Electric rules; rules restart after each line stop |
| `root_cause` | **LLM** | Writes the narrative and Why 2 to Why 5. The cause, the numbers and Why 1 are given by code. Skipped when no cause dominates. |
| `auditor` | code | Checks the text against the data (see §5). One retry with feedback, then a safe template. |
| `write_report` | code | Assembles the report sent to the game |
| `santa` | `interrupt()` | Pauses the graph until the player clicks. State is saved by a SQLite checkpointer, keyed by thread id. |
| `fix` | code | Applies the decision (which cause is fixed, downtime) |

**Why LangGraph?** The meeting is a state machine with a loop (retry), a conditional path (alarm or not) and a pause for a
human that must survive between two HTTP requests. LangGraph gives these three things natively: conditional edges,
`interrupt()` / `Command(resume=…)`, and checkpointers. A plain chain could not pause; an agent framework without
explicit state would make the retry and the audit harder to test.

## 4. Statistics

- **p-chart, Phase II**: limits come from the workshop history (p̄ = 7.5% defective, 2% false rejects), not from the
  current data, so a drift cannot hide inside its own limits. UCL = p̄ + 3·√(p̄(1−p̄)/n), with n = 20 per subgroup.
- **Western Electric rules** (upper side only: we only care about *more* defects): 1 point beyond 3σ; 2 of 3 beyond 2σ;
  4 of 5 beyond 1σ; 8 in a row above the centre line.
- **Segments**: after a line stop, the process has changed, so the rules restart. Older signals stay visible as
  "handled" (hollow red points), and the SPC elf states its window ("since the Machine fix after round 2").
- **Process capability vs. inspection efficiency**: the sleigh audit adds missed defects to the defect chart, so the
  chart follows the real process even if the player catches nothing; the inspector's catch rate is reported separately.
- **Measurement system**: the line scale can drift (bias). Toys in the reject bin are re-weighed on a reference scale;
  the bias is suspect when |bias| ≥ 25% of the tolerance (5 g of 20 g) *and* its 95% interval excludes zero.
- **Dominant cause**: a cause is named only if it explains ≥ 50% of the round's defects with no tie. Otherwise the
  verdict is *no dominant cause, possible false alarm*, with the advice to watch the next round.

## 5. LLM and guardrails

| Risk with a small model | Mitigation |
|---|---|
| Wrong cause, invented numbers | The cause and the numbers are decided by code and given as facts; the auditor checks every number in the text against the data (±1 point for %, ±0.15 for grams) and rejects other 6M names |
| Says "all good" during an alarm | Regex check for all-clear phrases when a signal is active |
| Missing or extra Whys | Ollama **structured outputs** (JSON schema with required keys `why2`…`why5`); Why 1 is the observed fact, written by code |
| Shallow root cause ("Environment") | Why 5 must contain at least 3 meaningful words beyond the cause name |
| Slow or crashing model | Timeout; on error the template is used and the game continues. Model warm-up at start and `keep_alive` |
| Hallucination in the season letter | The letter is audited too (key numbers present, no unknown number) |

The auditor is deterministic on purpose: fast, explainable, testable. An **LLM-as-judge** is available in the
evaluation bench (`--judge`) to compare with it, but it is not in the game loop (a second 20 s call per round would be
too slow on a CPU).

## 6. Observability

`SQL_TRACING=1` registers Arize Phoenix with OpenInference auto-instrumentation: FastAPI request → LangGraph → each
node → ChatOllama (prompt, response, tokens, latency). Typical alarm round on a laptop CPU: code < 150 ms, LLM 10–35 s.

## 7. Testing and evaluation

| Level | What | Where |
|---|---|---|
| Unit | p-chart limits, each Western Electric rule, segments, Pareto, sigma level, bias | `tests/test_spc.py` |
| Parity | Browser elves and Python elves give identical reports (25 rounds in CI; 1,500 checked during development) | `tests/test_parity.py`, `tests/js/parity.mjs` |
| Behaviour | Each cause found; lazy player; measurement trap; no dominant cause | `tests/test_analysis.py` |
| Guardrail | Honest texts pass; injected lies, all-clear texts, bad Whys fail | `tests/test_auditor.py` |
| Graph | Routing, pause and resume, retry then accept, fallback, crashing LLM | `tests/test_graph.py` |
| API | Health, round, decision, season letter, validation errors | `tests/test_server.py` |
| Evaluation | 420 simulated games per run, quality gates | `evals/run_evals.py` |

Parity needed care: JavaScript `Math.round` and `toFixed` round halves up while Python rounds half to even, and
Python 3.12's `sum()` is compensated while JavaScript's reduce is not. The Python side mirrors JavaScript exactly.

## 8. CI/CD

GitHub Actions on every push: tests → evaluation gates (rules, then the full graph with the fake model) → Docker build
and smoke test → deploy `web/` to GitHub Pages (main branch only).

## 9. Limits and next steps

- The defect rates and the drift are simulated; real data would need Phase I limits and overdispersion checks (Laney p′).
- Western Electric rules raise more false alarms than a single 3σ rule; the dominant-cause rule mitigates the
  consequence, not the alarm rate itself.
- The root cause is chosen from the Pareto of one round; a real RCA would combine rounds, a fishbone and experiments.
- A 1.5 B model on CPU takes 10–35 s per alarm. A 3 B model writes better text but is about twice as slow.
- Single-user local server; the SQLite checkpointer is not meant for many concurrent games.
