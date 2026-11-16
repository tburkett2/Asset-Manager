---
name: Safe roster identity updates
description: Roster updates must preserve existing player identity and history.
---
The user wants a way to update team rosters without adding duplicate players.

**Why:** Roster changes should not split one player's stats across multiple records or discard their saved history.

**How to apply:** Add unmatched incoming roster players, update matches in place, and move players missing from the refreshed team roster to the neutral `Free Agent` team. Preserve player IDs, provider identifiers, stats and logs. Ambiguous matches must not abort other safe roster updates or create/move the ambiguous record; surface them in Dedup using accent- and punctuation-insensitive names. Require an explicit keeper choice and confirmation before merging records.
