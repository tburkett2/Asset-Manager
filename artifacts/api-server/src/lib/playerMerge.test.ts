import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, pool, playersTable, playerGameLogsTable, propLinesTable, savedPlayersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { mergePlayerRecords } from "./playerMerge";

after(() => pool.end());

test("approved player merge combines colliding game logs and preserves linked records", async () => {
  const rollback = new Error("test rollback");
  try {
    await db.transaction(async tx => {
      const sport = `TEST-MERGE-${randomUUID()}`;
      const [keeper] = await tx.insert(playersTable).values({
        sport, name: "Jordan Example", team: "Old Team", position: "G",
        avgPoints: 10, avgRebounds: null, activeStatus: true,
      }).returning();
      const [duplicate] = await tx.insert(playersTable).values({
        sport, name: "Jordan Example", team: "Old Team", position: "F",
        externalId: `merge-${randomUUID()}`, avgPoints: 99, avgRebounds: 5, activeStatus: true,
      }).returning();
      const [keeperLog] = await tx.insert(playerGameLogsTable).values({
        playerId: keeper.id, gameId: -keeper.id, gameDate: "1900-01-01", opponent: "Opponent",
        points: null, rebounds: 2,
      }).returning();
      await tx.insert(playerGameLogsTable).values([
        { playerId: duplicate.id, gameId: -keeper.id, gameDate: "1900-01-01", opponent: "Opponent", points: 24, rebounds: 8, plusMinus: -4 },
        { playerId: duplicate.id, gameId: -duplicate.id, gameDate: "1900-01-02", opponent: "Other", points: 18 },
      ]);
      await tx.insert(propLinesTable).values({
        playerId: duplicate.id, statType: "points", lineNumber: 20,
        calculatedOverProb: 55, calculatedUnderProb: 45,
      });
      await tx.insert(savedPlayersTable).values([
        { playerId: keeper.id, userId: `user-${sport}` },
        { playerId: duplicate.id, userId: `user-${sport}` },
        { playerId: duplicate.id, userId: `other-${sport}` },
      ]);

      const result = await mergePlayerRecords(keeper.id, [duplicate.id], "New Team", tx as any);
      assert.deepEqual(result, {
        kept: keeper.id, deleted: 1, logsReassigned: 2, propsReassigned: 1, savedReassigned: 1,
      });

      const mergedPlayers = await tx.select().from(playersTable).where(eq(playersTable.sport, sport));
      assert.equal(mergedPlayers.length, 1);
      assert.equal(mergedPlayers[0]!.team, "New Team");
      assert.equal(mergedPlayers[0]!.avgPoints, 10);
      assert.equal(mergedPlayers[0]!.avgRebounds, 5);
      assert.equal(mergedPlayers[0]!.externalId, duplicate.externalId);

      const logs = await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.playerId, keeper.id));
      assert.equal(logs.length, 2);
      const collision = logs.find(log => log.id === keeperLog.id)!;
      assert.equal(collision.points, 24);
      assert.equal(collision.rebounds, 2);
      assert.equal(collision.plusMinus, -4);
      assert.equal((await tx.select().from(propLinesTable).where(eq(propLinesTable.playerId, keeper.id))).length, 1);
      assert.equal((await tx.select().from(savedPlayersTable).where(eq(savedPlayersTable.playerId, keeper.id))).length, 2);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
