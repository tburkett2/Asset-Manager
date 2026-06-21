/**
 * One-time migration: normalize WNBA player team abbreviations to full names.
 * Idempotent — rows already storing a full name are unaffected.
 * Run: tsx src/scripts/normalize-wnba-teams.ts
 */

import { eq, and, sql } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";

const WNBA_TEAM_FULL_NAMES: Record<string, string> = {
  ATL: "Atlanta Dream",
  CHI: "Chicago Sky",
  CON: "Connecticut Sun",
  DAL: "Dallas Wings",
  GSV: "Golden State Valkyries",
  IND: "Indiana Fever",
  LAS: "Los Angeles Sparks",
  LVA: "Las Vegas Aces",
  MIN: "Minnesota Lynx",
  NYL: "New York Liberty",
  PDX: "Portland Fire",
  PHO: "Phoenix Mercury",
  SEA: "Seattle Storm",
  TOR: "Toronto Tempo",
  WAS: "Washington Mystics",
};

async function run() {
  console.log("=== WNBA team name normalization ===\n");

  // Before snapshot
  const before = await db
    .select({ team: playersTable.team, count: sql<number>`count(*)::int` })
    .from(playersTable)
    .where(eq(playersTable.sport, "WNBA"))
    .groupBy(playersTable.team)
    .orderBy(playersTable.team);

  console.log("Before:");
  before.forEach(r => console.log(`  ${r.team}: ${r.count}`));

  let totalUpdated = 0;
  for (const [abbr, fullName] of Object.entries(WNBA_TEAM_FULL_NAMES)) {
    const result = await db
      .update(playersTable)
      .set({ team: fullName })
      .where(and(eq(playersTable.sport, "WNBA"), eq(playersTable.team, abbr)))
      .returning({ id: playersTable.id });
    if (result.length > 0) {
      console.log(`  Updated ${result.length} rows: ${abbr} → "${fullName}"`);
      totalUpdated += result.length;
    }
  }

  // After snapshot
  const after = await db
    .select({ team: playersTable.team, count: sql<number>`count(*)::int` })
    .from(playersTable)
    .where(eq(playersTable.sport, "WNBA"))
    .groupBy(playersTable.team)
    .orderBy(playersTable.team);

  console.log(`\nTotal rows updated: ${totalUpdated}`);
  console.log("\nAfter:");
  after.forEach(r => console.log(`  ${r.team}: ${r.count}`));

  const abbrevStillRemaining = after.filter(r =>
    Object.keys(WNBA_TEAM_FULL_NAMES).includes(r.team)
  );
  if (abbrevStillRemaining.length) {
    console.warn("\nWARN: Some abbreviations remain:", abbrevStillRemaining);
  } else {
    console.log("\nAll WNBA team names are now full names. ✓");
  }

  process.exit(0);
}

run().catch(err => {
  console.error("Migration failed:", err);
  process.exit(1);
});
