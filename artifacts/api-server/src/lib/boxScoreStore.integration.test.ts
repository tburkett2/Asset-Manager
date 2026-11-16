import test, { after } from "node:test";
import assert from "node:assert/strict";
import { db, pool, gamesTable, playerGameLogsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { saveImportedBoxScores } from "./boxScoreStore";
after(() => pool.end());

test("repeat imports preserve row IDs and manual corrections; rejected games leave records unchanged", async () => {
  const rollback = new Error("intentional test rollback");
  try {
    await db.transaction(async tx => {
      const [game] = await tx.insert(gamesTable).values({ sport: "NBA", date: "1900-01-01", homeTeam: "Fixture Home", awayTeam: "Fixture Away", status: "final", homeScore: 50, awayScore: 50 }).returning();
      const rows = Array.from({ length: 10 }, (_, i) => ({ gameId: game.id, playerId: -1000 - i, gameDate: game.date, homeAway: i < 5 ? "home" : "away", opponent: "Fixture", points: i === 0 ? 10.9 : 10, threePointAttempts: 4, plusMinus: -2 }));
      assert.equal((await saveImportedBoxScores(rows, new Map(), tx as any)).synced, 10);
      let logs = await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, game.id));
      const original = logs.find(l => l.playerId === -1000)!;
      assert.equal(original.points, 10, "fractional provider points are truncated before they are stored");
      await tx.update(playerGameLogsTable).set({ threePointAttempts: 9 }).where(eq(playerGameLogsTable.id, original.id));
      assert.equal((await saveImportedBoxScores(rows.map(r => ({ ...r, threePointAttempts: 6 })), new Map(), tx as any)).synced, 10);
      logs = await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, game.id));
      assert.equal(logs.length, 10);
      assert.equal(logs.find(l => l.id === original.id)?.threePointAttempts, 9);
      assert.equal(logs.find(l => l.playerId === -1001)?.threePointAttempts, 6);
      assert.equal((await saveImportedBoxScores(rows.slice(1), new Map(), tx as any)).rejected, 1);
      assert.equal((await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, game.id))).length, 10);
      throw rollback;
    });
  } catch (e) { if (e !== rollback) throw e; }
});
