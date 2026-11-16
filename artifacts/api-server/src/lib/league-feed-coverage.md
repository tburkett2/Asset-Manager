# Additional-league feed coverage

Verified by live JSON requests on 2026-11-15. Free ESPN site API:
`https://site.api.espn.com/apis/site/v2/sports/{path}`.
No key or paid credits required. Hosted-server access is not guaranteed:
ESPN has previously blocked production IPs. Failures must remain visible.

| League | Path | Schedule | Players |
| --- | --- | --- | --- |
| NCAAM | basketball/mens-college-basketball | Daily scoreboard, groups=50, limit=1000 | Teams directory and flat team roster |
| NCAAW | basketball/womens-college-basketball | Daily scoreboard, groups=50, limit=1000 | Teams directory and flat team roster |
| NCAABB | baseball/college-baseball | Daily scoreboard, limit=1000 | **Unsupported current roster** |
| NCAASB | baseball/college-softball | Daily scoreboard, limit=1000 | **Unsupported current roster** |
| ATP | tennis/atp | Tournament groupings, mens-singles only | Participants from imported singles matches |
| WTA | tennis/wta | Tournament groupings, womens-singles only | Participants from imported singles matches |

## Evidence and limitations

- Basketball: `teams?limit=1000` returned 365 men's and 363 women's teams.
  Duke men's `teams/150/roster` returned 15 athletes with season 2027 /
  displayName 2026-27; UConn women's `teams/41/roster` returned 13.
  `scoreboard?dates=20260215&groups=50&limit=1000` returned team competitions.
- Baseball: `teams/99/roster?season=2026` returned 100 athletes including
  historical Nebraska player Joe Acker; the season header is not proof of a
  current roster. Do not enable current-roster imports from this endpoint.
- Softball is under **baseball**, not `/softball`. Alabama's
  `teams/560/roster?season=2026` returned 97 historical/mixed athletes.
  `scoreboard?dates=20260515&limit=1000` returned 32 games.
- Baseball scoreboard `dates=20260515` returned game-level season 2026/type 2.
  Softball returned season 2026/type 3. Use event-level metadata, never the
  scoreboard's global season (which can say preseason for a completed game).
- Tennis `scoreboard?dates=20260515` returns tournaments and nested groupings,
  not top-level team competitions. Both endpoints can include BOTH tours
  and doubles. Filter exact grouping slugs and match dates, and namespace
  by provider + league + event + competition. Do not treat tournament IDs
  as match IDs or rankings as standings. Scores remain null pending tennis
  statistics support.
- Import schedules in explicit seven-day windows. Provider omissions, no
  matches, blocked HTTP responses, invalid payloads and partial roster runs
  are reported. This is not a promise of every NCAA division or every tour.
  The existing Import Pro Leagues bulk operation remains professional-only.
- Preserve legacy/manual identities and values. Baselines apply only to
  rows created by this adapter. Manual changes, including clears, remain
  protected across subsequent imports. No roster deactivation or deletion.
- Existing same-day matchup uniqueness can reject doubleheaders. Report
  these conflicts rather than replacing one game with the other.
- College basketball event years use the ending year, converted to starting
  year locally; baseball/softball retain their playing year. Official
  regular-season opening calendars are not yet verified: standings remain
  disabled by the existing server allowlist. Tennis phases are always unknown.
