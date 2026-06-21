import {
  importMlbPlayers, importNflPlayers, importNbaPlayers, importWnbaPlayers,
  importMlbSchedule, importNflSchedule, importNbaSchedule, importWnbaSchedule,
  importMlbBoxScores,
} from "../lib/dataImport";
import { db, playersTable } from "@workspace/db";
import { recalcPlayerProps, autoCreatePropLines } from "../lib/recalc";

async function run() {
  console.log("=== UrbanProps data import script ===\n");

  // 1. Import players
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
      console.log(`  ${sport} ${type}: synced=${synced}, errors=${errors}${message ? ` (${message.slice(0,80)})` : ""}`);
    } else {
      console.log(`  ERROR: ${r.reason}`);
    }
  });

  // 2. Import schedules — use 2025-03-01 for current-season data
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
      console.log(`  ${sport} ${type}: synced=${synced}, errors=${errors}${message ? ` (${message.slice(0,80)})` : ""}`);
    } else {
      console.log(`  ERROR: ${r.reason}`);
    }
  });

  // 3. Import MLB box scores — last 50 completed games
  console.log("\n--- Importing MLB box scores (last 50 games) ---");
  const mlbBoxResult = await importMlbBoxScores(fromDate, 50);
  console.log(`  MLB boxscores: synced=${mlbBoxResult.synced}, errors=${mlbBoxResult.errors}${mlbBoxResult.message ? ` (${mlbBoxResult.message.slice(0,80)})` : ""}`);

  // 4. Recalc + auto-create all props for players with game logs
  console.log("\n--- Recalculating props for all players ---");
  const allPlayers = await db.select({ id: playersTable.id }).from(playersTable);
  const playerIds = allPlayers.map((p) => p.id);
  let totalRecalc = 0;
  for (const pid of playerIds) {
    totalRecalc += await recalcPlayerProps(pid);
  }
  const created = await autoCreatePropLines(playerIds);
  console.log(`  Recalculated ${totalRecalc} existing prop lines, auto-created ${created} new ones for ${playerIds.length} players`);

  console.log("\n=== Import complete ===");
  process.exit(0);
}

run().catch((err) => {
  console.error("Import failed:", err);
  process.exit(1);
});
