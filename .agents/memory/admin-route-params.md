---
name: Express 5 route param access pattern
description: How to access route params in Express 5 TypeScript without TS2345 string|string[] errors.
---

## Rule
In Express 5, `req.params` is typed as `Record<string, string | string[]>`. Accessing `req.params.id` gives `string | string[]`, which fails `parseInt()` and `eq()` calls.

**Fix:** Always cast: `req.params["id"] as string`

**Why:** Express 5 changed the params type signature. The cast is safe because route params are always single strings at runtime.

**How to apply:** Any time you access a named route param in a handler, use `req.params["paramName"] as string`.
