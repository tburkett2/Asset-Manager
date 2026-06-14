---
name: Orval inline request body collision
description: Why inline request body schemas in OpenAPI cause TS2308 and how to fix it
---

# Orval inline request body collision

When a POST endpoint uses an **inline** schema for its request body (not a `$ref`), Orval generates a type named `{OperationId}Body` in BOTH:
- `lib/api-zod/src/generated/api.ts` (as a Zod schema)
- `lib/api-zod/src/generated/types/` (as a TypeScript interface)

Both are barrel-exported from `lib/api-zod/src/index.ts`, causing TS2308 name collision.

**Why:** Orval synthesizes the name from the operationId when there's no named schema to use.

**Fix:** Use a `$ref` to a named component schema, but give the schema a name that is NOT `{OperationId}Body`. For example, for `operationId: capturePaypalOrder`, use `$ref: "#/components/schemas/PaypalCaptureInput"` (not `CapturePaypalOrderBody`).

**How to apply:** Any POST/PUT/PATCH with a request body — always use a named `$ref` schema from components. Name it after the domain concept (e.g. `PaypalCaptureInput`, `ParlayInput`) not after the operation.

Note: inline **response** schemas do NOT cause this collision — only inline request body schemas do.
