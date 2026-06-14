---
name: Orval codegen collision rule
description: Why endpoints with both path params AND query params cause TS2308 name collisions in generated code, and how to fix it.
---

## Rule
When an OpenAPI endpoint has **both path params AND query params**, Orval generates `{OperationId}Params` in two places: `api.ts` and `types/{operationId}Params.ts`. The barrel re-export in `index.ts` then hits TS2308 (duplicate export).

**Why:** Orval emits a params type for path params into `types/` and a query params schema into `api.ts` — same name, different files.

**How to apply:**
- For list/filter endpoints: use only query params (no path params), OR only path params.
- Preferred pattern: make filter values path segments — e.g. `/leaderboards/{sport}/{statType}` instead of `/leaderboards/{sport}?statType=`.
- If you must have both, give the operation a unique operationId that won't collide.
- After any codegen run that fails, delete stale `types/` files before re-running.
