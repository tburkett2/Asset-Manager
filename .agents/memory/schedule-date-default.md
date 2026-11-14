---
name: Schedule default date cutoff
description: User-requested default hides future games unless dates are explicitly entered.
---
On the Schedule page, show only games up to today's date unless the user specifically enters a different date.

**Why:** The user explicitly requested this default.

**How to apply:** Keep this behavior specific to Schedule browsing; do not restrict backend schedule imports or future-game capture. Either explicit date boundary overrides the default, and clearing date filters restores it.

The user also requested a calendar at the top showing yesterday, today, and upcoming games on their dates. This calendar is an explicit exception to the list's default cutoff; its future games must remain visible independently of the list filters.
