import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// Exercise the real orchestrator with isolated DB/HTTP adapters. No paid API
// requests or writes to application state are made by this test.
async function harness() {
  const result = await build({
    stdin: {
      contents: `export {runOddsCapture} from "./oddsCaptureScheduler"; export {harness} from "@workspace/db";`,
      resolveDir: import.meta.dirname,
    },
    bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{
      name: "capture-test-adapters",
      setup(build) {
        build.onResolve({ filter: /^@workspace\/db$|^\.\/logger$/ }, args => ({ path: args.path, namespace: "test" }));
        build.onLoad({ filter: /.*/, namespace: "test" }, args => ({
          contents: args.path === "./logger"
            ? `export const logger = {info(){}, warn(){}};`
            : `export const harness = {state:null, runs:[], locked:false, releases:0};
               export const pool = {async connect() { return {
                 async query(sql, params) {
                   if(sql.includes("VALUES ('health'")) {
                     harness.runs = [...JSON.parse(params[0]), ...harness.runs].slice(0,30);
                     return {rows:[]};
                   }
                   if(sql.includes("pg_try_advisory_lock")) {
                     if(harness.locked) return {rows:[{locked:false}]};
                     harness.locked = true; return {rows:[{locked:true}]};
                   }
                   if(sql.includes("pg_advisory_unlock")) {harness.locked=false; return {rows:[]};}
                   if(sql.startsWith("SELECT state")) return {rows:harness.state ? [{state:structuredClone(harness.state)}] : []};
                   if(sql.includes("INSERT INTO")) {harness.state=JSON.parse(params[0]);return {rows:[]};}
                   throw new Error("Unexpected query");
                 }, release(){ harness.releases++; }
               };}};`,
        }));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}#${Math.random()}`);
}

test("orchestration reserves before HTTP, rotates full slates, survives restart, and retries empty props", async () => {
  const { runOddsCapture, harness: db } = await harness();
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const originalKey = process.env.ODDS_API_KEY;
  let now = Date.now();
  Date.now = () => now;
  process.env.ODDS_API_KEY = "test-only";
  let calls = 0;
  let discoveries = 0;
  const ids: string[] = [];
  const events = Array.from({ length: 20 }, (_, i) => ({
    id: `game-${i}`, commence_time: new Date(now + 55 * 60_000).toISOString(), home_team: "H", away_team: "A",
  }));
  globalThis.fetch = async (url) => {
    const path = new URL(String(url));
    if (!path.pathname.endsWith("/odds")) {
      discoveries++;
      return Response.json(path.pathname.includes("basketball_nba") ? events : []);
    }
    calls++;
    const id = path.pathname.split("/").at(-2)!;
    ids.push(id);
    assert.ok(db.state.attempts[`NBA:${id}`], "attempt saved before dispatch");
    assert.ok(db.state.charges.length >= calls, "credit reservation saved before dispatch");
    return Response.json({ bookmakers: [] }, { headers: { "x-requests-remaining": "10000" } });
  };
  try {
    await runOddsCapture("cron", async () => 0);
    assert.equal(calls, 12, "48-credit tick cap");
    assert.equal(db.runs[0].tickCredits, 48);
    assert.equal(db.runs[0].reasons.tick_budget, 8);
    assert.equal(db.runs[0].skippedEvents.length, 20);
    assert.ok(!JSON.stringify(db.runs).includes("test-only"));
    assert.equal(discoveries, 4);
    // Equivalent to another process reading the durable checkpoint.
    db.state = JSON.parse(JSON.stringify(db.state));
    await runOddsCapture("admin", async () => 0);
    assert.equal(new Set(ids).size, 20, "all games beyond ten get a turn");
    assert.equal(discoveries, 4, "manual refresh cannot bypass discovery cooldown");
    await runOddsCapture("startup", async () => 0);
    assert.equal(calls, 20, "restart doesn't reset cadence");
    now += 15 * 60_000;
    await runOddsCapture("cron", async () => 0);
    assert.equal(calls, 32, "empty responses get a final-hour retry");
    db.locked = true;
    await runOddsCapture("admin", async () => 0);
    assert.equal(calls, 32, "concurrent caller is skipped");
    assert.equal(db.runs[0].reasons.refresh_in_progress, 1);
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    if (originalKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = originalKey;
  }
});

test("429 stops the batch and persisted backoff stops subsequent invocations", async () => {
  const { runOddsCapture, harness: db } = await harness();
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.ODDS_API_KEY;
  process.env.ODDS_API_KEY = "test-only";
  let calls = 0;
  db.state = {
    discoveryAt: Date.now(), attempts: {}, charges: [],
    events: ["one", "two"].map(id => ({ id, sport: "NBA", commence_time: new Date(Date.now() + 1800000).toISOString() })),
  };
  globalThis.fetch = async () => { calls++; return new Response("", { status: 429, headers: { "retry-after": "1800" } }); };
  try {
    await runOddsCapture("cron", async () => { throw new Error("must not consume"); });
    assert.equal(calls, 1);
    assert.equal(db.state.charges.length, 1);
    assert.equal(db.runs[0].reasons.provider_http_429, 1);
    assert.equal(db.runs[0].skippedEvents[0].eventId, "one");
    await runOddsCapture("admin", async () => 0);
    assert.equal(calls, 1);
    assert.equal(db.locked, false);
    assert.equal(db.releases, 2);
    assert.ok(db.runs[0].reasons.provider_backoff);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = originalKey;
  }
});

test("missing credentials are recorded and history is bounded without HTTP", async () => {
  const { runOddsCapture, harness: db } = await harness();
  const originalKey = process.env.ODDS_API_KEY;
  delete process.env.ODDS_API_KEY;
  try {
    for (let i = 0; i < 35; i++) await runOddsCapture("admin", async () => { throw new Error("unexpected"); });
    assert.equal(db.runs.length, 30);
    assert.equal(db.runs[0].reasons.missing_api_key, 1);
    assert.equal(db.state, null);
  } finally {
    if (originalKey !== undefined) process.env.ODDS_API_KEY = originalKey;
  }
});

test("event details are bounded while reason counts remain complete", async () => {
  const { runOddsCapture, harness: db } = await harness();
  const originalKey = process.env.ODDS_API_KEY;
  process.env.ODDS_API_KEY = "test-only";
  db.state = {
    discoveryAt: Date.now(), attempts: {}, charges: [],
    events: Array.from({length: 250}, (_, i) => ({
      id: String(i), sport: "NBA", commence_time: new Date(Date.now() - 60000).toISOString(),
    })),
  };
  try {
    await runOddsCapture("cron", async () => 0);
    assert.equal(db.runs[0].skippedEvents.length, 200);
    assert.equal(db.runs[0].omittedEvents, 50);
    assert.equal(db.runs[0].reasons.already_started, 250);
  } finally {
    if (originalKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = originalKey;
  }
});
