# Evaluation results

Elves: deterministic rules · 20 games per cell · 0.6 s

| Player | Special cause | Found & fixed | Right cause at 1st alarm | Delay (rounds) |
|---|---|---|---|---|
| careful | Machine | 100% | 100% | 0.10 |
| careful | Manpower | 100% | 100% | 0.10 |
| careful | Material | 100% | 100% | 0.15 |
| careful | Method | 100% | 100% | 0.15 |
| careful | Environment | 100% | 100% | 0.15 |
| careful | Measurement | 100% | 100% | 0.00 |
| careful | *healthy factory* | wrong cause blamed: 0.0% of rounds | alarms with no dominant cause: 3.0% | inspection alarms: 0.0% |
| average | Machine | 100% | 100% | 0.10 |
| average | Manpower | 100% | 100% | 0.10 |
| average | Material | 100% | 100% | 0.15 |
| average | Method | 100% | 100% | 0.15 |
| average | Environment | 100% | 100% | 0.15 |
| average | Measurement | 100% | 100% | 0.00 |
| average | *healthy factory* | wrong cause blamed: 0.0% of rounds | alarms with no dominant cause: 3.0% | inspection alarms: 6.0% |
| lazy | Machine | 100% | 100% | 0.10 |
| lazy | Manpower | 100% | 100% | 0.10 |
| lazy | Material | 100% | 100% | 0.15 |
| lazy | Method | 100% | 100% | 0.15 |
| lazy | Environment | 100% | 100% | 0.15 |
| lazy | Measurement | 100% | 100% | 0.00 |
| lazy | *healthy factory* | wrong cause blamed: 0.0% of rounds | alarms with no dominant cause: 3.0% | inspection alarms: 0.0% |

**Auditor Elf** on 60 alarms: catches 100% of injected lies, accepts 100% of honest texts.

## Quality gates (careful and average players)

- ✅ detection: 100.0% (gate ≥ 85%)
- ✅ diagnosis: 100.0% (gate ≥ 90%)
- ✅ false_alarm_rate: 0.0% (gate ≤ 5%)
- ✅ auditor_catch: 100.0% (gate ≥ 100%)
- ✅ auditor_accept: 100.0% (gate ≥ 100%)

- The lazy player (catches nothing) shows that the sleigh audit keeps the SPC honest even when inspection fails.
- On a healthy factory, an *inspection alarm* is not a false alarm: the player throws away more good toys than the workshop history (2%), and the elves rightly blame inspection, not the process.
- *No dominant cause*: the chart raised an alarm but no cause explains ≥ 50% of the defects; the elves say so and advise to watch the next round instead of blaming a cause at random.
