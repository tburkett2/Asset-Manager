# Pre-game capture operations

The five-minute cron and startup/admin refreshes share the same scheduler.
The scheduler discovers all four sports through the provider's quota-free
`/events` endpoint at most once per five minutes (four requests per discovery).
It does not assume season dates or truncate a sport's slate.

## Capture policy

- Rolling 24-hour lookahead, independent of UTC midnight.
- Attempt every six hours initially, hourly within six hours of start, and
  every 15 minutes in the final hour. Empty/error responses remain retryable.
- Due events across all sports are ordered by fewest previous attempts, then
  earliest start. Budget-deferred events retain their place.
- Limits in `oddsCapturePolicy.ts`: 48 credits per invocation, 200 per rolling
  24 hours, 5,000 per rolling 30 days, and a 25-credit provider reserve.
- Early attempts may use at most 100 credits per rolling 24 hours; the rest is
  available for final-hour requests. This does not guarantee coverage when
  provider quota is exhausted or the slate exceeds the available budget.
- US-region requests reserve one credit per requested market before dispatch.
  Empty responses, failures and timeouts conservatively retain that charge.
- Provider remaining-quota headers are honored; HTTP 429/401/403 suspend
  requests for at least 15 minutes, or longer when Retry-After requires it.
  Free discovery can refresh remaining-quota information after backoff.

## Persistence and safety

`odds_capture_state` is a Drizzle-managed singleton checkpoint with attempts,
discovered events, credit reservations and provider backoff. Run the normal
database schema push before starting the updated server; the post-merge setup
already includes it. A PostgreSQL session advisory lock serializes cron,
startup, manual requests and other instances sharing this database. Do not
delete the checkpoint to retry a refresh: that would discard quota accounting.

HTTP calls time out after 15 seconds. Started events are rejected both before
dispatch and after receipt. The archive additionally validates the provider's
event identity and start time, using the actual receipt timestamp. Neither
missing quotes nor capture timestamps are invented.

## Observability

Structured server logs include `triggeredBy`, `sport`, `eventId`, and `reason`
for per-event skips, plus a completion summary with reason counts, reserved
credits and reported remaining quota. Reasons distinguish not-due, invalid or
started events, horizon exclusions, early-budget reservation, tick/day/month
budgets, provider reserve/backoff, discovery failures, HTTP/request failures,
processing failures and no eligible quotes. Credentials and provider URLs are
never logged.

Tests: `pnpm --filter @workspace/api-server test:odds`.

Real PostgreSQL failure tests: `pnpm --filter @workspace/api-server test:odds:pg`.
This opt-in suite requires `DATABASE_URL` and permission to create a schema and
terminate its own database sessions. It creates a randomly named schema using
the actual Drizzle checkpoint definition, restricts search_path to that schema
and pg_catalog, and drops only that schema in cleanup. A separate two-integer
advisory-lock namespace avoids the live scheduler lock. Every provider HTTP
request is mocked and the API key is replaced with a dummy for the test.
Connection-string `options` are removed before applying test options, and each
checked-out session verifies its effective schema before scheduler queries.
No application tables or scheduler checkpoints are read or changed.
The suite checks real session exclusion and connection-drop lock release,
failed pre-dispatch writes, and restart recovery from a committed reservation
before dispatch. Ordinary `test:odds` skips these database tests explicitly.
If a test process is forcibly killed, its `capture_test_*` schema may remain;
remove only the specific abandoned test schema, never the application checkpoint.

Admins can view Quote Capture Health under Admin → Tools. The admin-only
`GET /api/odds/capture-health` returns current rolling budget usage, last-known
provider quota/backoff and the latest 30 completed invocation summaries.
Each summary retains at most 200 event-reason entries, with an explicit omitted
count; aggregate counts include all reasons and are not unique-event counts.
Normal cadence/window exclusions are distinct from capture failures.
Manual refresh invalidates the health query, and it polls every 30 seconds.

History uses a separate `health` row in `odds_capture_state`, atomically bounded
without touching quota state. No additional migration is needed. It stores
only selected event identifiers, timings and reason codes, never request URLs,
credentials, raw responses or exception text. Missing-key and concurrent-run
skips are recorded. A database outage or process termination can prevent a
summary from being recorded; the timestamps indicate the last recorded run,
not a guarantee that the scheduler is currently healthy. Health persistence
failures emit a credential-free warning and do not undo capture reservations.
This view does not reconcile historical player/game identities.
