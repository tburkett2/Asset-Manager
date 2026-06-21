---
name: TheSportsDB free tier 5-event limit
description: TheSportsDB API key "3" hard-limits to 5 events per season query — not usable for full schedules.
---

TheSportsDB free tier (API key `"3"`) returns at most **5 events** per `/eventsnextseason` or `/eventsseason` query, regardless of the actual season size. A full NBA season has 1230 games; you'll only get 5.

**Alternatives that work in Replit production (as of June 2026):**
- **MLB**: `statsapi.mlb.com` — fully accessible, returns complete schedules and box scores
- **WNBA**: ESPN `site.api.espn.com/apis/site/v2/sports/basketball/wnba/scoreboard` — accessible
- **NBA/NFL schedules**: Only 5 games via TheSportsDB; ESPN is blocked; use admin CSV import for more

**Why:** ESPN blocks Replit production IPs on both `www.espn.com` (HTML/WAF) and `site.api.espn.com` for NBA/NFL. TheSportsDB free tier isn't sufficient either.

**How to apply:** If you need full NBA/NFL schedule data, consider a paid TheSportsDB key, a different provider, or direct CSV import via the admin panel.
