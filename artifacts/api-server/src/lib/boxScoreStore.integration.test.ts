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
      const firstImport = await saveImportedBoxScores(rows, new Map(), tx as any);
      assert.equal(firstImport.synced, 10);
      assert.deepEqual(firstImport.addedBySport, [{
        sport: "NBA",
        addedValues: 30,
        addedByStat: { points: 10, threePointAttempts: 10, plusMinus: 10 },
      }]);
      let logs = await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, game.id));
      const original = logs.find(l => l.playerId === -1000)!;
      const clearedManually = logs.find(l => l.playerId === -1001)!;
      assert.equal(original.points, 10, "fractional provider points are truncated before they are stored");
      await tx.update(playerGameLogsTable).set({ points: 10.7 }).where(eq(playerGameLogsTable.id, original.id));
      await tx.update(playerGameLogsTable).set({ threePointAttempts: 9 }).where(eq(playerGameLogsTable.id, original.id));
      await tx.update(playerGameLogsTable).set({ threePointAttempts: null }).where(eq(playerGameLogsTable.id, clearedManually.id));
      const secondImport = await saveImportedBoxScores(rows.map((r, index) => ({
        ...r,
        threePointAttempts: 6,
        offensiveRebounds: index === 0 ? 0 : null,
        defensiveRebounds: index === 0 ? 3 : null,
      })), new Map(), tx as any);
      assert.equal(secondImport.synced, 10);
      assert.deepEqual(secondImport.addedBySport, [{
        sport: "NBA",
        addedValues: 2,
        addedByStat: { defensiveRebounds: 1, offensiveRebounds: 1 },
      }], "existing stats and the manual 3PT-attempt correction are not counted as newly added");
      logs = await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, game.id));
      assert.equal(logs.length, 10);
      assert.equal(logs.find(l => l.id === original.id)?.threePointAttempts, 9);
      assert.equal(logs.find(l => l.id === original.id)?.points, 10, "reimport normalizes existing fractional points while preserving other manual fields");
      assert.equal(logs.find(l => l.id === original.id)?.offensiveRebounds, 0, "a real zero stat is counted and saved");
      assert.equal(logs.find(l => l.playerId === -1001)?.threePointAttempts, null, "a manually cleared stat is not restored by the feed");
      assert.equal(logs.find(l => l.playerId === -1002)?.threePointAttempts, 6);
      assert.equal((await saveImportedBoxScores(rows.slice(1), new Map(), tx as any)).rejected, 1);
      assert.equal((await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, game.id))).length, 10);
      throw rollback;
    });
  } catch (e) { if (e !== rollback) throw e; }
});
