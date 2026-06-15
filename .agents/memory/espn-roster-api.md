---
name: ESPN production IP block + roster API structure
description: ESPN blocks Replit production IPs at the WAF level. Alternative per-sport APIs and ESPN API response shape for NBA rosters.
---

## ESPN production block

Both `www.espn.com` (HTML) and `site.api.espn.com` (API) return non-200 from Replit production (datacenter) IPs — AWS WAF challenge (1987 bytes). Works fine from the dev workspace.

## Working cloud-friendly alternatives by sport

- **MLB**: `https://statsapi.mlb.com/api/v1/teams?sportId=1&season=2025` → get team ID → `https://statsapi.mlb.com/api/v1/teams/{id}/roster?rosterType=active&season=2025`. No API key. Fields: `roster[].person.fullName`, `.position.abbreviation`, `.jerseyNumber`.
- **NFL**: `https://api.sleeper.app/v1/players/nfl` — returns all NFL players (~14 MB). Filter by `v.team === 'KC'` and `v.active`. Fields: `full_name`, `position`, `number`. ESPN NFL slugs (`ne`, `kc`, `sf`) uppercase to Sleeper team abbreviations.
- **NBA / WNBA**: Use `site.api.espn.com` with full browser headers (works from dev, may be blocked in prod). Athletes array in the response is FLAT — each element IS the athlete object with `displayName`, `jersey`, `position.abbreviation` directly. No `items` wrapper and no `athlete` wrapper.

## ESPN NBA roster response structure

```json
{
  "team": { "displayName": "Los Angeles Lakers", "abbreviation": "LAL" },
  "athletes": [
    { "displayName": "LeBron James", "jersey": "23", "position": { "abbreviation": "SF" }, ... },
    ...
  ]
}
```

**Why:** ESPN changed their roster API from a grouped `{ position, items: [...] }` format to a flat array. The `athlete` wrapper used in older ESPN content API responses does not appear here.

**How to apply:** When parsing `site.api.espn.com` roster responses, iterate `data.athletes` directly — no need to look for `items` sub-arrays or `athlete` key wrappers.
