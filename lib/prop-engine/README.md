# Prop projection engine

Pure JavaScript, shared by API recalculation/odds synchronization and the Node backtest.

## Model
- Most recent 30 valid observations; exponential half-life of 5 games.
- Robust outlier weights (median absolute deviation) and reduced-minutes downweighting.
  Reduced minutes can reflect injuries or role changes, not only blowouts; no claim of causal classification.
- Basketball rest heuristic: 0 rest days ×0.95; 2+ rest days ×1.02. Other sports remain neutral.
- Home/away split adjustment is shrunk toward 1 and bounded to ±10%.
- Positional defense is estimated from stat production per minute allowed to the same position,
  relative to the league, with minimum samples and shrinkage.
- Pace uses estimated possessions (FGA − OREB + TOV + 0.44×FTA), only when box scores
  account for at least 95% of regulation player minutes. Factors default to 1 when coverage is insufficient.
- Box–Muller normal simulation uses 10,000 deterministic seeded samples.
  Counts are rounded, most stats floored at zero; yardage and plus/minus can be negative.
  This is a heuristic normal approximation, especially imperfect for low counts and innings pitched.
  Probability calibration is not established by implementation tests.

`predictProp(logs, statKey, line, context)` returns projection, uncertainty, sample size,
factor warnings, and unconditional over/under/push probabilities. Existing stored two-way
probabilities are conditional on no push to preserve the current UI contract.
`avgStatValue` on props now contains the adjusted projection; player season/rolling averages remain descriptive.
Missing observations return `insufficient_data`; legacy stored fields retain neutral 50/50 and LOW confidence.

## Backtest
```
node scripts/backtestProps.js --sport WNBA --days 30
node scripts/backtestProps.js --sport WNBA --days 30 --end 2026-06-14
node scripts/backtestProps.js --sport NBA --stats points,rebounds --lines /path/to/historical-lines.json
pnpm --filter @workspace/prop-engine test
```

Requires the existing DATABASE_URL, reads only, never updates player data.
Each target is held out, including all observations on the same date; minimum five prior valid stats.
The report compares model MAE to an unweighted last-20-game baseline.
Historical team membership comes from game/log data; position uses the current roster since
historical position snapshots do not exist. Logs are not ingestion-time versioned.
Historical win rate uses the latest available pre-tipoff sportsbook line per player/game/stat.
Without a known tipoff time, only lines captured before the game date are eligible.
Pushes are excluded from the win/loss denominator. Missing lines yield N/A, not invented lines.
The existing odds cache is purged periodically, so historical odds coverage can be zero.
Optional JSON line rows: `{ "playerId": 1, "gameId": 2, "statType": "points",
"line": 22.5, "capturedAt": "2026-06-01T12:00:00Z" }`.
Only supply authentic sportsbook history with verified timestamps.

Existing stored props update through normal odds refresh or the admin Recalculate Props action.
No schema migration or external provider is needed. Context loading is bounded to 180 days.
