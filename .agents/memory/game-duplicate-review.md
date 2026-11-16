---
name: Game duplicate review
description: Rules for identifying and removing likely duplicate schedule games and correcting dates.
---

Possible duplicate game matches should be advisory, not automatic: same teams within two days can still represent valid back-to-back games or a same-day doubleheader. Show the records side by side and require an explicit admin action before changing or deleting one.

When correcting a game's date, synchronize the date stored on its player game logs in the same transaction. Deleting a game must clearly warn that its attached player logs will also be removed.

**Why:** The user needs to clean up games whose dates can be one or two days off, while preserving valid repeated matchups and being aware of data loss.

**How to apply:** Any admin schedule duplicate detection, game removal, or date correction workflow.
