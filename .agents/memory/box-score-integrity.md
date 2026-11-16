---
name: Box score import integrity
description: Free-feed scope and protection of manual and legacy stats.
---
The user selected “Improve existing free feeds,” not a paid provider.

**Why:** Explicit choice after discussing provider reliability and missing statistics.

**How to apply:** Keep free providers as the default. Never replace a game's entire log set with a partial response. Legacy fields have unknown provenance: preserve existing values rather than assuming they came from a feed. Provider corrections may update only fields unchanged since the last import; protect manually changed fields, including clears. Do not equate provider-specific IDs across NBA and ESPN. Free feeds can still be unavailable; report failures rather than claiming complete coverage.

Individual game-log point totals must display and save as whole numbers; discard fractional portions with truncation, never rounding.

**Why:** The user specified that a displayed value such as 9.1 should be shown as 9, without rounding up or down.

**How to apply:** Normalize imported/manual points and format them consistently in game-log and box-score views; leave other decimal stats such as minutes unchanged.
