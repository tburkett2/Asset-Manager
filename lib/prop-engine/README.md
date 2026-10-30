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
feeds are not assumed interchangeable. Name/team differences and ambiguous doubleheaders are
left unmatched unless resolved by a reviewed mapping (below). Capture must precede both the archived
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

### Verified archive identity mappings

Use `--mappings /path/to/reviewed-mappings.json` with the permanent archive.
Start with `scripts/quote-mappings.example.json` (intentionally empty: no real mappings
are asserted without evidence). This is a read-only reconciliation layer, not a roster
rename or archive update. Never put fabricated fixture mappings into a real evaluation.

The version-1 JSON manifest has `players` and `events` arrays. Every entry requires
`id` (unique mapping label), `source` (exact archive provider namespace), `sport`,
`eventId` (that provider's event ID), positive integer `localId` (internal database
primary key, **not** external_id), `evidence` (reference plus explanation),
`verifiedBy` (reviewer label), and ISO timestamp `verifiedAt`.

Player entries also require `playerName` (exact archived spelling) and `localName`
(expected local spelling). They apply only to that event, not every occurrence of a
name. The archive has no provider player ID; a global name alias would be unsafe for
duplicate names. Verify the player against the event's box score/roster, including
enough information to distinguish namesakes, before recording a mapping.

Event entries also require `homeTeam`, `awayTeam`, `commenceTime` (archived values),
`localHomeTeam`, `localAwayTeam`, `localDate` (YYYY-MM-DD), and `localStartTime`
(ISO timestamp or explicit null when unknown). Verify both event identities against
authoritative schedules/box scores, including doubleheader game number/start and the
schedule timezone. Different team labels or UTC/local calendar dates may then be
mapped explicitly without globally aliasing teams or guessing by date.
These expected values guard against stale mappings; changed schedules require review.
Verification metadata is a human attestation, not automatic authentication of evidence.

For example, the **shape** of a player entry is:
```json
{
  "id": "reviewed-player-example",
  "source": "provider-namespace",
  "sport": "MLB",
  "eventId": "provider-event-id",
  "playerName": "Archived spelling",
  "localId": 123,
  "localName": "Verified local spelling",
  "evidence": "Reference to provider payload and authoritative event box score; namesake distinction",
  "verifiedBy": "reviewer-label",
  "verifiedAt": "2026-10-30T12:00:00Z"
}
```

Multiple entries for the same identity are ambiguous even if their targets agree.
Missing/wrong-sport targets, changed expected identities, and targets contradicting
exact candidates fail closed, without falling back to an exact match. A duplicate-name
or doubleheader mapping may choose one existing exact candidate, not a different one.
No surname guesses, fuzzy spelling matches, or cross-provider ID comparisons occur.

The CLI always reports before/after fully resolved **quote snapshot** counts, gains,
losses and player/event reason totals separately from evaluation line coverage.
The archive fetch includes one UTC day on either side of the requested local-date
window. Resolved mapped games are then scoped by their local schedule date, so a
late local game starting the next UTC day remains eligible at the end of a backtest.
Unresolved rows use their UTC date, plus in-window reviewed event candidates to keep
boundary mapping failures visible. Before/after counts use this same quote cohort.
Add `--reconciliation-report /path/to/report.json` to export the summary, supplied
mapping evidence, and every quote with original identity, local IDs, exact candidates,
mapping IDs and reasons. Repeated snapshots count separately in this report; they
are still collapsed by latest eligible quote during evaluation. These options cannot
be combined with `--lines`, whose externally verified IDs remain the caller's responsibility.

Existing stored props update through normal odds refresh or the admin Recalculate Props action.
The existing odds provider is used; no additional provider is needed. Context loading is bounded to 180 days.
