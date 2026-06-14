---
name: Orval void body for no-body POST
description: POST endpoints with no requestBody are typed as void in Orval mutations
---

# Orval void body for no-body POST

When an OpenAPI POST endpoint has no `requestBody`, Orval generates the mutation with a `void` body type.

**Why:** Orval treats the absence of a requestBody as a signal that no data is passed, typing the argument as `void` to prevent accidental passing of data.

**Fix:** Call the mutation with no arguments:
- WRONG: `await mutateAsync({})` — TS2345: `{}` is not assignable to `void`
- CORRECT: `await mutateAsync()` — pass nothing

**How to apply:** Any Orval-generated mutation hook for a POST endpoint without a requestBody in the OpenAPI spec must be called with zero arguments.
