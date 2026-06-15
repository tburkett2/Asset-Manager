---
name: Vite HMR after Orval codegen
description: Orval's clean-and-replace of generated files breaks Vite HMR; always restart the urbanprops workflow after codegen.
---

## Rule

After running `npx orval --config ./orval.config.ts`, always restart the `artifacts/urbanprops: web` workflow.

**Why:** Orval's `clean: true` setting deletes all files in the output folder before regenerating them. Vite's HMR watcher sees the deletions and marks the modules as missing. Even after Orval writes the new files, the watcher is in a broken state and the browser shows "Failed to reload" errors for every module that imported from the generated barrel.

**How to apply:**
1. Run codegen: `cd lib/api-spec && npx orval --config ./orval.config.ts`
2. Run `pnpm run typecheck:libs` to rebuild lib `.d.ts` declarations
3. Call `restart_workflow("artifacts/urbanprops: web")` — this is mandatory, not optional
4. Optionally also restart the API server if the server imports any codegen output (it does not in this project, but check if that changes)
