# 🎓 Learn SPC with Santa

A short guide to everything the game shows. No statistics background needed.

---

## 1. The workshop in one sentence

Toys are made by a **process**. Every process makes a few defects by pure chance (**common causes**). Sometimes
something goes wrong, like a clogged nozzle or a biased scale, and the defect rate jumps (**special cause**).
**Statistical Process Control (SPC)** is the art of telling the two apart *from the data*, before reacting.

> Reacting to common-cause noise wastes time and can make things worse (*tampering*).
> Ignoring a special cause lets defects reach customers.

## 2. The 6M: where problems come from

The Ishikawa (fishbone) diagram sorts causes into six families. In the game each one has a signature:

| M | In the workshop | What you see |
|---|---|---|
| **Machine** | Paint nozzle clogs | Grey paint smears (and under-filled toys, caught by the scale) |
| **Manpower** | New elves skip a step | Missing part (dashed outline) |
| **Material** | Dry pine batch | Cracked wood |
| **Method** | Old naughty/nice list loaded | Wrong tag (red ✗) |
| **Environment** | Buffer zone near the cold stable | Frost patches |
| **Measurement** | The line scale is biased | Nothing on the toys! Good toys are thrown away by the scale |

Measurement is the sneaky one: the product is fine, **the instrument lies**.

## 3. Reading the p-chart

A **p-chart** follows a *proportion*: here, the % of defective toys in each batch of 20 (a *subgroup*).

```
 50% ┤                         ●   ← special cause: far above the limit
 25% ┤- - - - - - - - - - - - - - - UCL (alarm limit)
     │        ●         ●
 7.5%┤━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ p̄ (normal level)
  0% ┤  ●   ●     ●   ●
       R1    R2    R3
```

- **p̄ (centre line)**: the workshop's normal level, from history: 7.5% defective toys.
- **UCL (Upper Control Limit)**: p̄ + 3 standard deviations ≈ **25%** for batches of 20.
  A point above it happens by chance only about once in a few hundred batches.
- Why "3 sigma"? It is a trade-off: tight enough to catch real problems, wide enough not to cry wolf all the time.
- With small batches (n = 20) each toy weighs 5%, so the chart is jumpy. That is normal.

The game shows **two charts**:
- 🔵 **% defective toys (caught + shipped)**: the health of the *process*.
- 🟠 **% good toys thrown away (false rejects)**: the health of the *inspection and measurement*. Normal level: 2%.

## 4. The Western Electric rules

A single point above the UCL is not the only warning. Patterns can be unlikely too:

| Rule | Pattern | What it suggests |
|---|---|---|
| 1 | 1 point above the UCL (3σ) | A sudden, large problem |
| 2 | 2 of 3 points above 2σ | A medium shift |
| 3 | 4 of 5 points above 1σ | A small but persistent shift |
| 4 | 8 points in a row above p̄ | A slow drift |

More rules mean faster detection **and more false alarms**: about 1 round in 50 on a healthy workshop.
That is why the elves sometimes say *"no single cause stands out, possible false alarm"*.

## 5. After a line stop

When Santa stops the line and fixes a cause, the process **has changed**. Old points no longer describe it, so:
- the rules **restart** from the fix (the SPC elf says "since the Machine fix after round 2");
- old alarms stay on the chart as **hollow red points** (handled);
- a 🛑 marker shows when the fix happened;
- the next round makes only 30 toys: stopping costs production.

## 6. Pareto and 5 Whys: from alarm to root cause

- **Pareto** (bar chart sorted by size): which cause explains most defects this round. The elves name a cause only if it
  explains **at least 50%** and is not tied with another.
- **5 Whys**: ask "why?" again and again, from the **symptom** (Why 1: "11 toys came out with frost damage") to the
  **root cause** in the organisation (Why 5: "No temperature check in the layout-change procedure").
  A good Why 5 says what is *missing* (a check, a schedule, a standard). "Environment" alone is not a root cause.

## 7. Measurement System Analysis (MSA)

Before trusting a chart, trust the instrument.
- **Bias (accuracy)**: does the scale read the true value on average? The inspector elf re-weighs rejected toys on a
  **lab scale** (reference) and averages the difference. The tile *Line scale vs lab* shows it with a gauge:
  the green zone is ±5 g = 25% of the 20 g tolerance.
- **Repeatability**: does it give the same reading twice? The game's scale has ±1.5 g of noise.
- A **Gage R&R** study measures both before a scale is used in production.

When the scale reads 14 g too light, a perfect 400 g toy shows 386 g and is rejected. The fix is to **recalibrate the
scale**, not to blame the toys or the elves.

## 8. Process capability vs. inspection efficiency

Two different questions:
- **Is the process good?** Count *all* defects made. The sleigh audit by Mrs Claus finds the ones you missed,
  so the blue chart is right even if you catch nothing.
- **Is the inspection good?** *Inspection caught X%* = defects stopped ÷ defects made.

Inspection does not improve quality, it only sorts. A process that is never fixed keeps the children safe only by
throwing toys away: that is **scrap**, and it costs money.

## 9. PPM and the sigma level

At the end of the season:
- **PPM** = defective toys that reached children per million delivered.
- **Sigma level** = how many standard deviations fit between the process and failure, with the usual 1.5σ shift.
  3σ ≈ 66,800 ppm; 4σ ≈ 6,210 ppm; 6σ = 3.4 ppm (the "Six Sigma" target).

## 10. Try these experiments

1. **Demo mode → Machine.** Stop the line at the first alarm. Then replay the same factory and keep running. Compare the endings.
2. **Demo mode → Measurement.** Watch the orange chart and the lab scale. Who is to blame?
3. **Catch nothing for a whole round.** The process alarm still fires, thanks to the sleigh audit.
4. **Random cause, careful play.** Can you name the cause from the charts before the elves do?
5. **Throw away good toys on purpose.** The elves will blame *Inspection*, not the process.
