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
node scripts/backtestProps.js --sport NBA --days 30 --bookmaker draftkings
node scripts/backtestProps.js --sport NBA --stats points,rebounds --lines /path/to/historical-lines.json
pnpm --filter @workspace/prop-engine test
```

Requires the existing DATABASE_URL, reads only, never updates player data.
Each target is held out, including all observations on the same date; minimum five prior valid stats.
The report compares model MAE to an unweighted last-20-game baseline.
Historical team membership comes from game/log data; position uses the current roster since
historical position snapshots do not exist. Logs are not ingestion-time versioned.
Historical win rate reads permanent `odds_archive`, not the expiring cache or current props.
Odds refresh appends real pre-game observations with provider event/player/market/bookmaker
identity, both available American prices, response receipt time, event start, and provider update time.
Repeated refreshes retain distinct observations; replaying the same observation is idempotent.
No old cache data or past quotes are fabricated/backfilled. Coverage starts with new refreshes.
Run `pnpm --filter @workspace/db push` to add the archive table before restarting the API.

The report uses one latest eligible quote per player/game/stat, not one result per refresh.
Use `--bookmaker` to evaluate one book; otherwise ties use bookmaker name then event ID then line.
Matching requires an unambiguous exact player name/sport and exact event teams/UTC date;
when a local start time exists it must agree within a minute. Provider IDs from different
feeds are not assumed interchangeable. Name/team aliases and ambiguous doubleheaders are
left unmatched and reported rather than guessed. Capture must precede both the archived
event start and the local start (if known). Provider update time cannot replace capture time.
Pushes are excluded from the win/loss denominator. The selected side must have a quoted price.
Coverage is matched lines / evaluable projections, including pushes and unavailable-side quotes;
`graded` is wins + losses + pushes. Invalid, unmatched, missing, and unavailable-side counts
are reported separately. Zero graded outcomes yield N/A, not invented win rates.

Optional `--lines` JSON rows require the same provenance:
`{ "source": "the-odds-api", "sport": "NBA", "eventId": "provider-event-id",
"playerName": "Verified Player Name", "playerId": 1, "gameId": 2,
"market": "player_points", "statType": "points", "bookmaker": "draftkings",
"line": 22.5, "overPrice": -110, "underPrice": -110,
"capturedAt": "2026-06-01T12:00:00Z", "commenceTime": "2026-06-01T23:00:00Z" }`.
Only supply authentic sportsbook history with verified timestamps and local IDs; the script
checks format and eligibility but cannot independently authenticate external files.
Run `pnpm --filter @workspace/scripts test:odds` for quote eligibility/selection/settlement tests.

Existing stored props update through normal odds refresh or the admin Recalculate Props action.
The existing odds provider is used; no additional provider is needed. Context loading is bounded to 180 days.
