import assert from "node:assert/strict";
import test, { after } from "node:test";
import { and, asc, eq } from "drizzle-orm";
import { db, pool, gamePlayByPlayTable, gamesTable } from "@workspace/db";
import { orderGamePlayByPlay } from "./gamePlayByPlay";

after(() => pool.end());

test("database events stay with a date-corrected game and updates/deletes remain game-scoped", async () => {
  const rollback = new Error("intentional play-by-play test rollback");
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    await db.transaction(async tx => {
      const [game] = await tx.insert(gamesTable).values({
        sport: "NBA",
        date: "1900-01-01",
        homeTeam: `PBP Home ${token}`,
        awayTeam: `PBP Away ${token}`,
        status: "final",
      }).returning();
      const [otherGame] = await tx.insert(gamesTable).values({
        sport: "NBA",
        date: "1900-01-01",
        homeTeam: `PBP Other Home ${token}`,
        awayTeam: `PBP Other Away ${token}`,
        status: "final",
      }).returning();
      const inserted = await tx.insert(gamePlayByPlayTable).values([
        { gameId: game.id, segment: "Q1", sequence: 2, gameClock: "10:00", description: "Second play" },
        { gameId: game.id, segment: "Q1", sequence: 1, gameClock: "11:00", description: "First play" },
      ]).returning();
      const [firstPlay, secondPlay] = inserted;
      const stored = await tx.select().from(gamePlayByPlayTable)
        .where(eq(gamePlayByPlayTable.gameId, game.id))
        .orderBy(asc(gamePlayByPlayTable.sequence), asc(gamePlayByPlayTable.id));
      assert.deepEqual(orderGamePlayByPlay(stored).map(event => event.description), ["First play", "Second play"]);

      const wrongGameUpdate = await tx.update(gamePlayByPlayTable)
        .set({ description: "Should not change" })
        .where(and(
          eq(gamePlayByPlayTable.id, firstPlay.id),
          eq(gamePlayByPlayTable.gameId, otherGame.id),
        )).returning();
      assert.equal(wrongGameUpdate.length, 0);

      const updated = await tx.update(gamePlayByPlayTable)
        .set({ sequence: 3, description: "Corrected play" })
        .where(and(
          eq(gamePlayByPlayTable.id, firstPlay.id),
          eq(gamePlayByPlayTable.gameId, game.id),
        )).returning();
      assert.equal(updated[0]?.description, "Corrected play");

      await tx.update(gamesTable).set({ date: "1900-01-02" }).where(eq(gamesTable.id, game.id));
      const afterDateCorrection = await tx.select().from(gamePlayByPlayTable)
        .where(and(
          eq(gamePlayByPlayTable.id, firstPlay.id),
          eq(gamePlayByPlayTable.gameId, game.id),
        ));
      assert.equal(afterDateCorrection[0]?.description, "Corrected play");

      const wrongGameDelete = await tx.delete(gamePlayByPlayTable).where(and(
        eq(gamePlayByPlayTable.id, secondPlay.id),
        eq(gamePlayByPlayTable.gameId, otherGame.id),
      )).returning();
      assert.equal(wrongGameDelete.length, 0);

      const deleted = await tx.delete(gamePlayByPlayTable).where(and(
        eq(gamePlayByPlayTable.id, secondPlay.id),
        eq(gamePlayByPlayTable.gameId, game.id),
      )).returning();
      assert.equal(deleted.length, 1);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
