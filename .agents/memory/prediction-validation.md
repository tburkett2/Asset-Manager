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
