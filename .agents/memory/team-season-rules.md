---
name: Team display and seasonal standings
description: Full team-name requirement and non-destructive season resets.
---
The user wants all team names expanded to full names and standings to reset each new season.

**Why:** Explicit product requirements; existing historical results must not be deleted to achieve a reset.

**How to apply:** Keep aliases sport-scoped (ATL differs across leagues), preserve provider identifiers and raw quote payloads, and make filters accept old abbreviations as well as full-name labels. Use season-aware queries instead of clearing game records.

Unclassified legacy games must remain saved but must not be assumed regular-season games. Do not infer phase from scores or box-score completion. Season keys use the starting year even across New Year.

**Why:** Providers mix preseason, postseason, and exhibition games into schedules. Counting unknown games would give falsely confident standings; verified provider metadata or explicit admin classification is safer than guessing.

**How to apply:** Keep future opening dates authoritative rather than extrapolating months. Refresh the documented calendar when league schedules are released; do not hide a missing calendar with an estimated rollover.

Historical standings should not imply that current rosters, injuries, or performer rankings are historical snapshots.

**Why:** Season selection is for team records and schedules; the app does not preserve season-specific roster or injury snapshots.

**How to apply:** Carry the selected starting year into team detail records and navigation, and label the remaining current-data sections explicitly. Offer older seasons only when their boundaries are verified.
