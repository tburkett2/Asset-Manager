---
name: Additional college and tennis leagues
description: Requested league scope and separation of league availability from feed support.
---
The user requested men's and women's college basketball, women's and men's tennis, college softball, and college baseball as leagues.

**Why:** These are part of the product's requested coverage, not replacements for existing professional leagues.

**How to apply:** Preserve each league separately. Treat men's/women's tennis as ATP/WTA unless the user specifies college tennis. League registration does not imply verified live-feed, prediction, or season-calendar support; expose limitations rather than borrowing another league's data or inventing season boundaries.

ESPN college baseball and softball roster season headers do not establish that the athletes are current. Live checks on 2026-11-15 returned large mixed historical rosters even with an explicit season.

**Why:** Importing those responses as active rosters would misrepresent former players as current. Unsupported coverage is preferable to silently importing unreliable data.

**How to apply:** Require independent current-roster evidence before enabling these feeds. ESPN softball lives under the baseball API family. ESPN tennis scoreboards can include both tours and doubles regardless of the requested tour; select the exact singles grouping and actual match dates.
