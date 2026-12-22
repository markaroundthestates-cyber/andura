# Metabolic Engine (phase F1)

Pure, offline TypeScript: no UI, no store
access, no `Date.now()` — every input is explicit and days are array indices.

## Model

State per day `t`: `W` = trend body weight (kg), `T` = TDEE in **logged kcal/day**.

```
W[t+1] = W[t] + (I[t] - T[t]) / rho + w_W
T[t+1] = T[t] + w_T                       (random walk)
y[t]   = W[t] + v,  v ~ N(0, sigmaV^2)    (weigh-in days only; daily water noise)
```

- `rho` default 7700 kcal/kg, `sigmaV` default 0.7 kg (parameters). The other
  defaults (e.g. `sigmaT` 20 kcal/day) were picked on synthetic data only, before
  any real-data run, and must not be tuned on the data used to validate them.
- A weigh-in on day `t` is taken before that day's intake `I[t]`.
- Missing intake day: `I` = running mean of the last logged days, and the W process
  variance is inflated by `(missingIntakeSd / rho)^2`.
- Estimate-flagged days are kept, with the intake sd multiplied by
  `estimateSdMultiplier`.
- Kalman filter forward + RTS smoother. Output per day: W mean/sd, T mean/sd.
- 14-day prediction from an origin given the (known, as-planned) future intake:
  mean + predictive interval (state uncertainty + `sigmaV`).

### Units and under-logging

TDEE is measured in logged kcal. A systematic under-log is absorbed as a kcal
offset at the current intake level: `T_logged = T_true - unloggedKcal`. If the
under-log is multiplicative (log = b x true intake) and intake changes a lot,
`T_logged` shifts by `(1 - b) x deltaIntake`. The synthetic tests define the
truth in exactly these terms.

### Not implemented: water/glycogen at intake increases

When intake rises (diet break, refeed, reverse diet) glycogen + water add weight
quickly that is not tissue. This cannot be validated on a cut-only history, so it
is not modelled. Extension point: the W transition in `model.ts`
(`transition()`), where a short-lived extra state (water) driven by positive
intake changes would be added. Until then, predictions after an intake increase
will under-predict weight for 1-2 weeks.

## Status (pure function `metabolicStatus`)

- **Calibrare**: fewer than 14 days of data or fewer than 6 weigh-ins.
  Also (summary.ts, 2026-12-16) while the food log cannot carry an estimate:
  fewer than 14 closed logged days, or the last closed logged day is more than
  `LOGGING_GAP_DAYS` (14) before today ("food logging paused"). Then there is no
  B2, no engine and no backtest; the weigh-ins still chart. Today's partial day
  never starts a new logging stretch.
- **Provizoriu**: enough data, not (yet) validated.
- **Validat**: only from verified predictions: at least 4 non-overlapping 14-day
  windows, coverage of the 80% interval within [65%, 95%], and engine MAE lower
  than baseline B2 on those windows.

## Baselines (same future intake given to all models)

- **B1**: OLS linear trend over the weigh-ins of the last 28 days, extrapolated.
- **B2**: maintenance `M = mean logged kcal - rho x slope` over the last 28 days
  (fixed); prediction = regression weight at origin + `sum(I_future - M) / rho`.
  As the shown estimate (`guardedB2`, 2026-12-16; the formula and the backtest
  baseline are unchanged) it needs at least 4 weigh-ins spanning at least 14 days
  in the 28-day window, logged food on at least 70% of the intake window, and a
  result within 800..6000 logged kcal; otherwise no estimate. An unknown 80%
  range stays unknown (null), never a zero-width range.

### The 80% range of B2

Display only: it is not in the ledger and moves no forecast. Until 2026-12-22 it was the plain
standard error of the slope, which takes every weigh-in as independent evidence. Water carries
over from one day to the next, so on synthetic people it held the truth far less often than
80%. It now assumes that 60% of today's water deviation is still there tomorrow, and uses
Student t because the scale noise itself is estimated from a few weigh-ins.

Share of synthetic people whose true maintenance today is inside the range (scale noise
0.7 kg, cut, 3000 each; half-width in kcal):

| Water carried to the next day | 3 a week: before | after | daily: before | after |
|---|---|---|---|---|
| 0% | 76% (±258) | 92% (±417) | 77% (±161) | 98% (±331) |
| 30% | 68% (±249) | 88% (±403) | 64% (±156) | 93% (±320) |
| 60% | 56% (±230) | 78% (±371) | 46% (±144) | 78% (±295) |
| 80% | 44% (±194) | 64% (±313) | 32% (±121) | 58% (±249) |

A sudden undeclared +1.5 kg of water two weeks ago stays outside it (8% before, 21% after at 3
a week): the range covers scatter, not a shift. That is what declared changes are for.

The 60% is an assumption, not a measurement: with less carry-over the range is wider than
needed, with more (80%) it is still too narrow. No single width is right for both.

## Validation protocol (`validate.ts`) — PRE-DECLARED

Declared before running on any real data.

- Origins every 14 days, so horizons (days 1..14 after the origin) never overlap.
  The first origin needs at least 28 days of history.
- Error per horizon = mean absolute error over the actual weigh-ins inside days
  1..14 of that horizon; horizons with 0 weigh-ins are skipped.
- Model MAE = mean of the per-horizon errors (each horizon weighs the same).
- Coverage = share of all horizon weigh-ins inside the engine's 80% interval.
- Paired comparison: per-horizon difference `engine - bestBaseline` (best =
  baseline with the lower MAE), moving-block bootstrap over horizons, block
  length 2, 4000 resamples, seeded RNG, 90% percentile CI of the mean difference.

**Win rule:** the engine counts as better only if its MAE is at least 10% lower
than the best baseline (`maeEngine <= 0.9 x maeBest`) **and** the 90% bootstrap CI
of the difference lies entirely below 0. Otherwise the conclusion is
**"ship the simple model"**. With fewer than 2 horizons, the verdict is
"insufficient data".

**Amendment (2026-12-16).** With fewer than 4 horizons, or a single distinct
bootstrap block start, there is no CI and the verdict is "insufficient data".
With 2 horizons and block length 2 every resample was the same series, so the
"CI" had zero width and could not support a win. This only makes winning harder;
the win rule itself is unchanged.

Every report keeps two things apart:
(a) measured weight-prediction error (verifiable on real data), and
(b) the model's TDEE interval (a model interval; TDEE accuracy is only verifiable
on synthetic data, where the truth is known).

## Decision (2026-12-16)

On the first real-data backtest the engine did not meet the pre-declared win rule
(too few non-overlapping horizons to separate the models). The fixed-maintenance
baseline (B2) is the official estimate; the engine runs in shadow and is
re-compared as new weigh-ins arrive. No tuning on the real data.

## One official reading (M1)

`reading.ts` decides what today may show; the feed, the dashboard and the app screen all use it.

- `metabolic_clean_input_v1`: a weigh-in over 10% away from the median of its
  neighbours is left out until another within 3% confirms it (`clean.ts`). The log is untouched
  and all models get the same series. Half-logged food days are used as logged, never guessed.
- `metabolic_honest_status_v1`: `Validat` cannot come from the backtest, because the
  backtest knows the calories eaten after the prediction date. A declared change suspends B2,
  its trend and the shadow engine together; afterwards B2 uses only the clean days.

- `metabolic_screen_v1`: the APK screen. It needs the two flags above, rounds to
  10 kcal and shows no rate, chart or backtest.

### Why the alarm does not hold the number

The CUSUM alarm for undeclared changes was measured on synthetic people with nothing changing
(500 runs of 180 days each, water noise around the trend):

| Scale noise, weigh-ins | False alarms per year | Time without a number |
|---|---|---|
| 0.4 kg, daily | 0 | 0% |
| 0.7 kg, 3 a week | 0.8 | 4% |
| 0.7 kg, daily | 3.1 | 12% |
| 1.0 kg, 3 a week | 7.8 | 37% |
| 1.0 kg, daily | 20.6 | 63% |

It also caught a real +1 kg of water within 30 days only about half the time. So only a change
the user declares holds the number; the alarm stays advisory.

## Prospective ledger (`ledger.ts`, `metabolic_forecast_ledger_v1`) — DECLARED BEFORE THE FIRST FORECAST

Declared 2026-12-20 (D188). It replaces nothing above: same 14-day windows, same error, same
win rule. What is new is that the forecasts are written down before the outcome.

- **Origins:** every other Monday, 2026-12-21 first. The forecast is written 1 or 2 days later
  (the origin day must be closed) from data up to the origin only: later weigh-ins, food and
  events are not read, not even to judge a typing slip. Written later than that = missed.
- **Candidate:** V2 alone. **Reference:** the simple model. With unknown future food B2's
  forecast is exactly the B1 trend line (its maintenance is the mean intake minus that slope),
  so "best of B1 and B2" is one line here, not two.
- **Scored** 17 days after the origin with the cleaned weigh-ins of days 1..14. A window
  counts with at least 3. They are read straight from the log: a pause in food logging, even
  a long one, takes no weigh-in out of the score.
- **Verdict:** once, on the first 12 counted windows; later ones never change it. Win rule
  unchanged (MAE at least 10% lower **and** 90% CI below 0). The outcome is "proven" or "not
  proven", never "worse". Until then callers may show only how many windows are done.
- **Reported next to it, without deciding:** coverage of the 80% interval, the error once the
  food really eaten is put in, and how many windows had a declared change (0 = proven for
  steady periods only).
- **Nothing disappears:** missed, skipped, thin and other-version windows stay in the report.
- **`LEDGER_MODEL`** changes with anything that changes the numbers; the count restarts. A
  golden test fails first.
- The first write of a window wins on every device. Events are not stored, only the regime.
