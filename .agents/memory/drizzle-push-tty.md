---
name: Drizzle-kit push TTY + unique constraint
description: drizzle-kit push requires an interactive TTY when adding unique constraints to populated tables; workaround is raw SQL via executeSql.
---

## Rule

Never use `pnpm --filter @workspace/db run push` from a non-TTY shell (CI, bash tool) when the migration adds a unique constraint to a table that already has rows. It will hang asking "Do you want to truncate?" with no way to respond.

**Why:** drizzle-kit detects existing rows and prompts for confirmation before adding the unique index, but `process.stdin.isTTY` is false in the bash tool, causing it to error immediately.

**How to apply:** When schema changes add `.unique()` to an existing column, run the migration directly with `executeSql`:

```js
// Add columns first (IF NOT EXISTS is safe to re-run)
await executeSql(`
  ALTER TABLE players ADD COLUMN IF NOT EXISTS external_id TEXT;
  ALTER TABLE games   ADD COLUMN IF NOT EXISTS external_id TEXT;
  -- any other columns
`);

// Add unique constraints idempotently
await executeSql(`
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'players_external_id_unique')
    THEN ALTER TABLE players ADD CONSTRAINT players_external_id_unique UNIQUE (external_id);
    END IF;
  END $$;
`);
```

After the raw SQL migration, run `pnpm run typecheck:libs` to rebuild lib declarations — drizzle's TypeScript types are already correct from the schema file edit; only the DB needs the raw SQL.
