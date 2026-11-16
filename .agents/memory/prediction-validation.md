---
name: Prediction validation boundaries
description: Pure JavaScript scope and honest historical evaluation for prop model upgrades.
---
The user requested strictly JavaScript/Node.js for prediction math and backtesting, not Python.

**Why:** This was an explicit constraint in the supplied upgrade brief.

**How to apply:** Keep new calculation implementations and evaluation scripts in JavaScript; existing TypeScript integration code need not be converted.

Do not substitute generated reference lines or today's odds for historical sportsbook lines, and do not claim a more complex model is more accurate without held-out evidence.

**Why:** The initial available WNBA evaluation did not outperform the simple baseline and lacked historical sportsbook quotes. Sophistication alone is not evidence of improvement.

**How to apply:** Preserve walk-forward date cutoffs, report baseline errors and sample sizes, show N/A when betting outcomes cannot be evaluated, and validate tuning on a separate holdout period.

Prefer missing historical-line coverage to guessed player or event matches. Provider event IDs from different feeds are not interchangeable, and a quote's provider update time is not proof that this app observed it before tipoff.

**Why:** False identity matches or backdated observation times can make historical win rates look valid while introducing hindsight.

**How to apply:** Keep observed receipt times separate from provider times, preserve unmatched raw identities, and only expand matching with verified mappings rather than surname or date-only guesses.

Player-name reconciliation must be scoped to a provider event, not a global spelling alias, when the archive lacks a provider player ID.

**Why:** The same name can identify different athletes; a spelling verification for one event does not establish identity across seasons or other games.

**How to apply:** Require event-specific review evidence when extending reconciliation; keep provider identity and local identity separate and surface conflicts rather than selecting a fallback.

Do not present an LLM's recommendation confidence as the chance a parlay wins. Estimate all-leg success from the selected-side prop probabilities, label the independence assumption, and keep AI confidence separate.

**Why:** The user asked for both a success percentage and an AI confidence level; conflating them would imply a calibrated probability the model does not provide.

**How to apply:** For future parlay analysis, show the model-based combined estimate and the AI recommendation confidence as distinct measures, and disclose correlation limits.
