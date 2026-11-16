---
name: Game duplicate review
description: Rules for identifying and removing likely duplicate schedule games and correcting dates.
---

Possible duplicate game matches should be advisory, not automatic: same teams within two days can still represent valid back-to-back games or a same-day doubleheader. Show the records side by side and require an explicit admin action before changing or deleting one.

When correcting a game's date, synchronize the date stored on its player game logs in the same transaction. Deleting a game must clearly warn that its attached player logs will also be removed.

An admin can mark both games in a candidate pair as correct. Hide a fully approved pair by default, but keep new/unreviewed matchups discoverable. Approval protects date, start time, and teams from schedule imports while scores/status can continue to refresh; keep the action reversible.

When an admin confirms two records are the same game, merge logs into the selected keeper before removing the duplicate record. Preserve the keeper's nonblank stats, fill its blank stats from the duplicate, and reroute provider IDs so imports do not recreate the removed row.

**Why:** The user needs to clean up games whose dates can be one or two days off, preserve valid repeated matchups and box scores, and keep approved schedules from being overwritten.

**How to apply:** Any admin schedule duplicate detection, game review, merging, removal, or date correction workflow.
