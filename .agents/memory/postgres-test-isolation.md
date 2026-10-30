---
name: PostgreSQL test isolation
description: Connection-string precedence can defeat schema-isolated integration tests.
---
Do not rely solely on a node-postgres Pool `options` setting to isolate tests.
Remove conflicting connection-string options and verify the effective schema
on each checked-out session before allowing unqualified application queries.
Schema-qualify test setup and cleanup statements.

**Why:** node-postgres gives URL `options` precedence over the Pool configuration;
a valid database URL can silently redirect a test's search_path outside its
temporary schema.

**How to apply:** Any integration suite using temporary schemas on a shared
database must enforce isolation independently of inherited URL configuration.
