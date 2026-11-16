---
name: Safe roster identity updates
description: Roster updates must preserve existing player identity and history.
---
The user wants a way to update team rosters without adding duplicate players.

**Why:** Roster changes should not split one player's stats across multiple records or discard their saved history.

**How to apply:** Default roster maintenance to updating existing players only. Skip unmatched names unless an admin explicitly enables additions. Keep matching league-scoped, reject ambiguous identities instead of guessing, and preserve player IDs, provider identifiers, stats and logs. Deactivation must be an explicit opt-in, never deletion.
