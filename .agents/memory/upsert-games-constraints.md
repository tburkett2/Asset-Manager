---
name: upsertGames dual unique constraint
description: games table has two unique indexes; ON CONFLICT on one errors if the other fires. Use batch→per-row→UPDATE fallback.
---

The `games` table has two unique indexes:
1. `games_external_id_unique` — `UNIQUE (external_id)`
2. `games_sport_date_teams_uniq` — `UNIQUE (sport, date, home_team, away_team)`

PostgreSQL's `ON CONFLICT (external_id) DO UPDATE` only handles conflicts on `external_id`. If the same (sport, date, homeTeam, awayTeam) already exists with a *different* externalId (seeded/CSV row), the insert throws a unique constraint violation.

**Fix pattern** in `upsertGames`:
1. Try batch insert with `ON CONFLICT (external_id) DO UPDATE`
2. On failure, fall back to per-row upsert  
3. Per-row failure → `UPDATE ... WHERE sport=... AND date=... AND home_team=... AND away_team=...` to claim the externalId on the existing row

**Why:** Seeded data uses the same team abbreviations as the MLB API but has null/different externalIds. Trying to import real MLB schedules always hit this on the first run without the fallback.

**How to apply:** Any time you write an `upsertGames`-style function into a table with multiple unique constraints, implement the batch→per-row→UPDATE fallback chain.
