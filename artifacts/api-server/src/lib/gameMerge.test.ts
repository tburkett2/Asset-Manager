import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  db, pool, gamesTable, mergedGameAliasesTable, playerGameLogsTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { mergeGameRecords } from "./gameMerge";

after(() => pool.end());

test("merging duplicate games moves logs, fills only blank stats, fixes reversed home-away and keeps feed aliases", async () => {
  const rollback = new Error("test rollback");
  try {
    await db.transaction(async tx => {
      const sport = `TEST-GAME-MERGE-${randomUUID()}`;
      const [keeper] = await tx.insert(gamesTable).values({
        externalId: `game-keeper-${randomUUID()}`,
        sport,
        date: "2026-11-01",
        homeTeam: "Team Alpha",
        awayTeam: "Team Beta",
        status: "final",
        isCompleted: true,
        homeScore: 81,
        awayScore: 74,
      }).returning();
      const duplicateExternalId = `game-duplicate-${randomUUID()}`;
      const [duplicate] = await tx.insert(gamesTable).values({
        externalId: duplicateExternalId,
        sport,
        date: "2026-11-02",
        homeTeam: "Team Beta",
        awayTeam: "Team Alpha",
        status: "final",
        isCompleted: true,
        homeScore: 74,
        awayScore: 81,
      }).returning();
      const keeperPlayerId = -keeper.id;
      const movedPlayerId = -duplicate.id;
      const [keeperLog] = await tx.insert(playerGameLogsTable).values({
        playerId: keeperPlayerId,
        gameId: keeper.id,
        gameDate: keeper.date,
        opponent: "Team Beta",
        homeAway: "home",
        points: 14,
        rebounds: null,
      }).returning();
      await tx.insert(playerGameLogsTable).values([
        {
          playerId: keeperPlayerId,
          gameId: duplicate.id,
          gameDate: duplicate.date,
          opponent: "Team Alpha",
          homeAway: "home",
          points: 20,
          rebounds: 7,
        },
        {
          playerId: movedPlayerId,
          gameId: duplicate.id,
          gameDate: duplicate.date,
          opponent: "Team Alpha",
          homeAway: "home",
          points: 9,
        },
      ]);

      const result = await mergeGameRecords(keeper.id, duplicate.id, tx as any);
      assert.equal(result.keptGameId, keeper.id);
      assert.equal(result.removedGameId, duplicate.id);
      assert.equal(result.logsMoved, 1);
      assert.equal(result.logsCombined, 1);
      assert.deepEqual(new Set(result.affectedPlayerIds), new Set([keeperPlayerId, movedPlayerId]));

      const remainingGames = await tx.select().from(gamesTable).where(eq(gamesTable.sport, sport));
      assert.equal(remainingGames.length, 1);
      assert.equal(remainingGames[0]!.id, keeper.id);
      assert.equal(remainingGames[0]!.adminVerified, true);

      const mergedLogs = await tx.select().from(playerGameLogsTable)
        .where(inArray(playerGameLogsTable.playerId, [keeperPlayerId, movedPlayerId]));
      assert.equal(mergedLogs.length, 2);
      const combined = mergedLogs.find(log => log.playerId === keeperPlayerId)!;
      assert.equal(combined.id, keeperLog.id);
      assert.equal(combined.gameId, keeper.id);
      assert.equal(combined.gameDate, keeper.date);
      assert.equal(combined.points, 14, "the selected keeper's populated stat wins");
      assert.equal(combined.rebounds, 7, "blank keeper stats are filled from the duplicate");
      const moved = mergedLogs.find(log => log.playerId === movedPlayerId)!;
      assert.equal(moved.gameId, keeper.id);
      assert.equal(moved.gameDate, keeper.date);
      assert.equal(moved.homeAway, "away", "home/away is corrected when source games reverse sides");

      const [alias] = await tx.select().from(mergedGameAliasesTable)
        .where(eq(mergedGameAliasesTable.externalId, duplicateExternalId));
      assert.equal(alias.gameId, keeper.id);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});

test("refuses to merge different matchups or games more than two days apart", async () => {
  const rollback = new Error("test rollback");
  try {
    await db.transaction(async tx => {
      const sport = `TEST-GAME-MERGE-${randomUUID()}`;
      const [first] = await tx.insert(gamesTable).values({
        sport, date: "2026-11-01", homeTeam: "Alpha", awayTeam: "Beta",
      }).returning();
      const [otherTeams] = await tx.insert(gamesTable).values({
        sport, date: "2026-11-02", homeTeam: "Alpha", awayTeam: "Gamma",
      }).returning();
      const [tooFar] = await tx.insert(gamesTable).values({
        sport, date: "2026-11-05", homeTeam: "Beta", awayTeam: "Alpha",
      }).returning();

      await assert.rejects(
        mergeGameRecords(first.id, otherTeams.id, tx as any),
        /same sport and teams/,
      );
      await assert.rejects(
        mergeGameRecords(first.id, tooFar.id, tx as any),
        /more than two days apart/,
      );
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
