import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { build } from "esbuild";
import { getTableConfig } from "drizzle-orm/pg-core";

// Native Node tests load TS sources; the application compiler emits JS paths.
const { oddsCaptureStateTable, insertOddsCaptureStateSchema } = await import(
  new URL("../../../../lib/db/src/schema/oddsCaptureState.ts", import.meta.url).href
);

// Resolve the existing DB package's driver without importing its live pool.
const { Pool } = createRequire(new URL("../../../../lib/db/package.json", import.meta.url))("pg");
const enabled = process.env.ODDS_CAPTURE_PG_TEST === "1";

test("PostgreSQL capture failure recovery (isolated schema and lock namespace)", {
  skip: enabled ? false : "Run pnpm --filter @workspace/api-server test:odds:pg",
  timeout: 30_000,
}, async t => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required; integration tests must not silently skip");
  const schema = `capture_test_${randomUUID().replaceAll("-", "")}`;
  const connectionUrl = new URL(process.env.DATABASE_URL);
  // pg gives connection-string options precedence over Pool options.
  // Never allow a supplied search_path to redirect these tests' writes.
  connectionUrl.searchParams.delete("options");
  const pool = new Pool({
    connectionString: connectionUrl.href,
    max: 5, connectionTimeoutMillis: 5000, statement_timeout: 5000,
    options: `-c search_path=${schema},pg_catalog`,
  });
  const observer = await pool.connect();
  const table = `"${schema}"."odds_capture_state"`;
  async function verifySchema(client: any) {
    await client.query("SELECT set_config('search_path', $1, false)", [`"${schema}", pg_catalog`]);
    const result = await client.query("SELECT current_schema() AS schema, current_schemas(false)::text[] AS schemas");
    assert.equal(result.rows[0].schema, schema, "refuse queries outside the isolated schema");
    assert.deepEqual(result.rows[0].schemas, [schema, "pg_catalog"]);
  }
  async function connectIsolated() {
    const client = await pool.connect();
    try {
      await verifySchema(client);
      return client;
    } catch (error) {
      client.release(true);
      throw error;
    }
  }
  const clients = new Set<any>();
  let lockKey: number;
  let afterQuery: ((sql: string, client: any) => Promise<void>) | undefined;
  let beforeQuery: ((sql: string, client: any) => Promise<void>) | undefined;
  const releases: boolean[] = [];
  const errors: Error[] = [];
  // Replace only the lock identity, not its session-level behavior. The two-int
  // namespace cannot overlap production's one-bigint advisory lock.
  const isolatedSql = (sql: string) => sql
    .replace("pg_try_advisory_lock(73429001)", `pg_try_advisory_lock(${lockKey}, 32)`)
    .replace("pg_advisory_unlock(73429001)", `pg_advisory_unlock(${lockKey}, 32)`);
  const adapter = {
    async connect() {
      const client = await connectIsolated();
      clients.add(client);
      client.on("error", (error: Error) => errors.push(error));
      return {
        async query(sql: string, params?: unknown[]) {
          await beforeQuery?.(sql, client);
          const result = await client.query(isolatedSql(sql), params);
          await afterQuery?.(sql, client);
          return result;
        },
        release(destroy = false) {
          releases.push(destroy);
          clients.delete(client);
          client.release(destroy);
        },
      };
    },
  };
  const compiled = await build({
    stdin: {
      contents: `export { runOddsCapture } from "./oddsCaptureScheduler"; export { setPool } from "@workspace/db";`,
      resolveDir: import.meta.dirname,
    },
    bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{
      name: "isolated-postgres",
      setup(build) {
        build.onResolve({ filter: /^@workspace\/db$|^\.\/logger$/ }, args => ({ path: args.path, namespace: "test" }));
        build.onLoad({ filter: /.*/, namespace: "test" }, args => ({
          contents: args.path === "./logger"
            ? "export const logger = { info(){}, warn(){} };"
            : "export let pool; export function setPool(value) { pool = value; }",
        }));
      },
    }],
  });
  async function freshScheduler() {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}#${randomUUID()}`);
    mod.setPool(adapter);
    return mod.runOddsCapture;
  }
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.ODDS_API_KEY;
  process.env.ODDS_API_KEY = "integration-test-only";
  let httpCalls = 0;
  let onHttp: (() => Promise<void>) | undefined;
  globalThis.fetch = async () => {
    httpCalls++;
    await onHttp?.();
    return Response.json({ bookmakers: [] });
  };
  const readState = async () => (await observer.query(
    `SELECT state FROM ${table} WHERE key = 'scheduler'`,
  )).rows[0].state;
  const readRuns = async () => (await observer.query(
    `SELECT state FROM ${table} WHERE key = 'health'`,
  )).rows[0]?.state ?? [];
  async function seed(credits = 0) {
    beforeQuery = afterQuery = undefined;
    onHttp = undefined;
    httpCalls = 0;
    releases.length = 0;
    await observer.query(`DELETE FROM ${table}`);
    const now = Date.now();
    const state = {
      discoveryAt: now, remaining: 1000,
      events: ["one", "two"].map(id => ({
        id, sport: "NBA", home_team: "H", away_team: "A",
        commence_time: new Date(now + 30 * 60_000).toISOString(),
      })),
      attempts: {},
      charges: credits ? [{ at: now, credits, early: false }] : [],
    };
    insertOddsCaptureStateSchema.parse({ key: "scheduler", state });
    await observer.query(`INSERT INTO ${table} (key, state) VALUES ('scheduler', $1)`, [JSON.stringify(state)]);
    return state;
  }
  async function kill(client: any) {
    const result = await observer.query("SELECT pg_terminate_backend($1) AS killed", [client.processID]);
    assert.equal(result.rows[0].killed, true);
  }
  try {
    await observer.query(`CREATE SCHEMA "${schema}"`);
    await verifySchema(observer);
    lockKey = Number((await observer.query("SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = $1", [schema])).rows[0].oid);
    // Build the isolated table from the actual Drizzle definition, not a copy
    // of production data or a LIKE query against a possibly stale live table.
    const config = getTableConfig(oddsCaptureStateTable);
    assert.equal(config.name, "odds_capture_state");
    const columns = config.columns.map(c =>
      `"${c.name}" ${c.getSQLType()}${c.notNull ? " NOT NULL" : ""}${c.primary ? " PRIMARY KEY" : ""}`,
    );
    await observer.query(`CREATE TABLE ${table} (${columns.join(", ")})`);

    await t.test("schema enforces singleton keys and non-null JSONB", async () => {
      const state = await seed();
      assert.deepEqual(await readState(), state);
      await assert.rejects(observer.query(`INSERT INTO ${table} VALUES ('scheduler', '{}')`), { code: "23505" });
      await assert.rejects(observer.query(`INSERT INTO ${table} VALUES ('invalid', NULL)`), { code: "23502" });
    });

    await t.test("two scheduler sessions cannot dispatch concurrently; normal release permits the next run", async () => {
      await seed();
      let entered!: () => void;
      let resume!: () => void;
      const enteredHttp = new Promise<void>(resolve => { entered = resolve; });
      const resumed = new Promise<void>(resolve => { resume = resolve; });
      onHttp = async () => { entered(); await resumed; };
      const run = await freshScheduler();
      const first = run("first", async () => 1);
      try {
        await enteredHttp;
        assert.equal(httpCalls, 1);
        const reserved = await readState();
        assert.equal(reserved.charges[0].credits, 4, "visible from another session before HTTP");
        assert.equal(reserved.attempts["NBA:one"].count, 1);
        assert.equal(await (await freshScheduler())("competing", async () => 1), 0);
        assert.equal(httpCalls, 1);
        assert.deepEqual(await readState(), reserved, "loser must not overwrite reservations");
        assert.equal((await readRuns())[0].reasons.refresh_in_progress, 1);
      } finally { resume(); await first; }
      assert.deepEqual(releases, [false, false]);
      const unlocked = await observer.query("SELECT pg_try_advisory_lock($1::int, 32) AS locked", [lockKey]);
      assert.equal(unlocked.rows[0].locked, true);
      await observer.query("SELECT pg_advisory_unlock($1::int, 32)", [lockKey]);
    });

    await t.test("PostgreSQL releases a session lock when its connection is terminated", async () => {
      const owner = await connectIsolated();
      owner.on("error", (error: Error) => errors.push(error));
      try {
        assert.equal((await owner.query(isolatedSql("SELECT pg_try_advisory_lock(73429001) AS locked"))).rows[0].locked, true);
        assert.equal((await observer.query(isolatedSql("SELECT pg_try_advisory_lock(73429001) AS locked"))).rows[0].locked, false);
        await kill(owner);
        // Termination is asynchronous; bounded retries only concern server lock release.
        let acquired = false;
        for (let i = 0; i < 100 && !acquired; i++) {
          acquired = (await observer.query(isolatedSql("SELECT pg_try_advisory_lock(73429001) AS locked"))).rows[0].locked;
          if (!acquired) await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal(acquired, true);
        await observer.query(isolatedSql("SELECT pg_advisory_unlock(73429001)"));
      } finally { owner.release(true); }
    });

    await t.test("connection loss before reservation prevents dispatch and preserves the previous checkpoint", async () => {
      const initial = await seed();
      beforeQuery = async (sql, client) => {
        if (!sql.includes("VALUES ('scheduler'")) return;
        beforeQuery = undefined;
        await kill(client);
      };
      await assert.rejects((await freshScheduler())("failed-save", async () => 1));
      assert.equal(httpCalls, 0);
      assert.deepEqual(await readState(), initial);
      assert.deepEqual(releases, [true], "broken locked connection must be discarded");
      assert.equal(await (await freshScheduler())("recovered", async () => 1), 2);
      assert.equal(httpCalls, 2);
    });

    await t.test("restart retains committed pre-dispatch charge, cadence and daily budget after connection loss", async () => {
      await seed(196);
      afterQuery = async (sql, client) => {
        if (!sql.includes("VALUES ('scheduler'")) return;
        afterQuery = undefined;
        // The real INSERT has committed. Simulate process loss at the next
        // instruction before runOddsCapture can invoke the HTTP mock.
        await kill(client);
        throw new Error("simulated crash after committed reservation");
      };
      await assert.rejects((await freshScheduler())("crashed", async () => 1), /simulated crash/);
      assert.equal(httpCalls, 0);
      assert.deepEqual(releases, [true]);
      const checkpoint = await readState();
      assert.equal(checkpoint.charges.reduce((sum: number, c: any) => sum + c.credits, 0), 200);
      assert.equal(checkpoint.remaining, 996);
      assert.equal(checkpoint.attempts["NBA:one"].count, 1);
      assert.equal(checkpoint.attempts["NBA:two"], undefined);
      assert.equal(await (await freshScheduler())("restart", async () => 1), 0);
      assert.equal(httpCalls, 0, "restart cannot refund an uncertain request or spend beyond budget");
      assert.deepEqual(await readState(), checkpoint);
      const run = (await readRuns())[0];
      assert.equal(run.reasons.not_due, 1);
      assert.equal(run.reasons.daily_budget, 1);
      assert.equal(run.tickCredits, 0);
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = originalKey;
    for (const client of clients) client.release(true);
    try {
      await observer.query("SELECT pg_advisory_unlock_all()");
      await observer.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      observer.release();
      await pool.end();
    }
  }
});
