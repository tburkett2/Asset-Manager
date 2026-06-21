import {
  importMlbPlayers, importNflPlayers, importNbaPlayers, importWnbaPlayers,
  importMlbSchedule, importNflSchedule, importNbaSchedule, importWnbaSchedule,
  importMlbBoxScores, importNbaBoxScores, importWnbaBoxScores, importNflBoxScores,
} from "../lib/dataImport";
import { db, playersTable } from "@workspace/db";
import { recalcPlayerProps, autoCreatePropLines, clearStaleAverages } from "../lib/recalc";

async function run() {
  console.log("=== UrbanProps data import script ===\n");

  // 1. Import players for all sports
  console.log("--- Importing players ---");
  const playerResults = await Promise.allSettled([
    importMlbPlayers(),
    importNflPlayers(),
    importWnbaPlayers(),
    importNbaPlayers(),
  ]);
  playerResults.forEach((r) => {
    if (r.status === "fulfilled") {
      const { sport, type, synced, errors, message } = r.value;
      console.log(`  ${sport} ${type}: synced=${synced}, errors=${errors}${message ? ` (${message.slice(0, 80)})` : ""}`);
    } else {
      console.log(`  ERROR: ${r.reason}`);
    }
  });

  // 2. Import schedules — use 2025-03-01 to cover current and recent seasons
  console.log("\n--- Importing schedules ---");
  const fromDate = "2025-03-01";
  const scheduleResults = await Promise.allSettled([
    importMlbSchedule(fromDate),
    importNflSchedule(fromDate),
    importNbaSchedule(fromDate),
    importWnbaSchedule(fromDate),
  ]);
  scheduleResults.forEach((r) => {
    if (r.status === "fulfilled") {
      const { sport, type, synced, errors, message } = r.value;
      console.log(`  ${sport} ${type}: synced=${synced}, errors=${errors}${message ? ` (${message.slice(0, 80)})` : ""}`);
    } else {
      console.log(`  ERROR: ${r.reason}`);
    }
  });

  // 3. Import box scores for all four sports (most recent 50 completed games each)
  console.log("\n--- Importing box scores (last 50 games per sport) ---");
  const boxResults = await Promise.allSettled([
    importMlbBoxScores(fromDate, 50),
    importNbaBoxScores(fromDate, 50),
    importWnbaBoxScores(fromDate, 50),
    importNflBoxScores(fromDate, 50),
  ]);
  boxResults.forEach((r) => {
    if (r.status === "fulfilled") {
      const { sport, type, synced, errors, message } = r.value;
      console.log(`  ${sport} ${type}: synced=${synced}, errors=${errors}${message ? ` (${message.slice(0, 80)})` : ""}`);
    } else {
      console.log(`  ERROR: ${r.reason}`);
    }
  });

  // 4. Recalc props and auto-create for all players with game logs
  console.log("\n--- Recalculating props for all players ---");
  const allPlayers = await db.select({ id: playersTable.id }).from(playersTable);
  const playerIds = allPlayers.map((p) => p.id);
  let totalRecalc = 0;
  for (const pid of playerIds) {
    totalRecalc += await recalcPlayerProps(pid);
  }
  const created = await autoCreatePropLines(playerIds);
  console.log(
    `  Recalculated ${totalRecalc} existing prop lines, auto-created ${created} new ones for ${playerIds.length} players`
  );

  // 5. Clear placeholder averages for players with no game logs
  console.log("\n--- Clearing stale averages for players without game logs ---");
  const cleared = await clearStaleAverages();
  console.log(`  Cleared averages for ${cleared} players with no game logs`);

  console.log("\n=== Import complete ===");
  process.exit(0);
}

run().catch((err) => {
  console.error("Import failed:", err);
  process.exit(1);
});
