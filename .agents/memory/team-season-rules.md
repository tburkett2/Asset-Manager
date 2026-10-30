---
name: Team display and seasonal standings
description: Full team-name requirement and non-destructive season resets.
---
The user wants all team names expanded to full names and standings to reset each new season.

**Why:** Explicit product requirements; existing historical results must not be deleted to achieve a reset.

**How to apply:** Keep aliases sport-scoped (ATL differs across leagues), preserve provider identifiers and raw quote payloads, and make filters accept old abbreviations as well as full-name labels. Use season-aware queries instead of clearing game records. Current opening-month windows are an approximation because games lack official season/phase metadata; do not describe them as exact opening-day or regular-season-only standings.
