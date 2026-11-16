import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, pool, playersTable, playerGameLogsTable, type Player } from "@workspace/db";
import { eq } from "drizzle-orm";
import { planRoster, rosterNameKey, syncRoster } from "./rosterSync";

after(() => pool.end());
const incoming = (name: string) => ({ name, jersey: "7", position: "G" });
const player = (id: number, name: string, sport = "NBA") => ({
  id, name, sport, team: "Boston Celtics", activeStatus: true, position: "G", jerseyNumber: "7",
}) as Player;

test("matches accents, punctuation, suffix variants, and transfers within a league", () => {
  assert.equal(rosterNameKey("José O’Neal"), rosterNameKey("Jose O'Neal"));
  const plan = planRoster("NBA", "New York Knicks", [incoming("Jose O'Neal")], [player(1, "José O’Neal Jr.")]);
  assert.equal(plan.entries[0].player?.id, 1);
  assert.equal(plan.entries[0].action, "update_team");
  assert.equal(planRoster("NBA", "Boston Celtics", [incoming("Sam Jones")], [player(2, "Sam Jones", "NFL")]).entries[0].action, "add");
});

test("flags ambiguous saved names, rejects empty rosters, and collapses repeated provider rows", () => {
  const ambiguous = planRoster("NBA", "Boston Celtics", [incoming("Sam Jones")], [player(1, "Sam Jones"), player(2, "Sam Jones")]);
  assert.equal(ambiguous.entries[0].action, "duplicate");
  assert.deepEqual(ambiguous.entries[0].duplicateCandidates?.map(p => p.id), [1, 2]);
  assert.throws(() => planRoster("NBA", "Boston Celtics", [], []), /empty roster/);
  assert.equal(planRoster("NBA", "Boston Celtics", [incoming("Sam Jones Jr.")], [player(1, "Sam Jones Sr.")]).entries[0].action, "duplicate");
  assert.equal(planRoster("NBA", "Boston Celtics", [incoming("Sam Jones"), incoming("Sam Jones")], []).entries.length, 1);
});

test("updates jersey and inactive status; team aliases identify players moved to Free Agent", () => {
  const plan = planRoster("NBA", "Boston Celtics", [incoming("Sam Jones")], [
    { ...player(1, "Sam Jones"), activeStatus: false, jerseyNumber: "4" },
    { ...player(2, "Absent Player"), team: "BOS" },
  ]);
  assert.equal(plan.entries[0].action, "update_team");
  assert.deepEqual(plan.toFreeAgent.map(p => p.id), [2]);
});

test("roster sync adds newcomers, moves absent players to Free Agent, and preserves history", async () => {
  const rollback = new Error("test rollback");
  const sport = `TEST-ROSTER-${randomUUID()}`;
  try {
    await db.transaction(async tx => {
      const [original] = await tx.insert(playersTable).values({
        sport, name: "José Fixture Jr.", team: "Old Team", position: "F",
        avgPoints: 27, gamesPlayed: 12, injuryStatus: "out", activeStatus: false,
        externalId: `test-roster-${randomUUID()}`,
      }).returning();
      const [absent] = await tx.insert(playersTable).values({ sport, name: "Absent Fixture", team: "New Team", position: "F" }).returning();
      await tx.insert(playersTable).values([
        { sport, name: "Shared Fixture", team: "New Team", position: "F" },
        { sport, name: "Shared Fixture", team: "New Team", position: "G" },
      ]);
      const [log] = await tx.insert(playerGameLogsTable).values({ playerId: original.id, gameId: -original.id, gameDate: "1900-01-01", opponent: "Fixture", points: 31 }).returning();
      const roster = [incoming("Jose Fixture"), incoming("New Fixture"), incoming("Shared Fixture")];
      const first = await syncRoster(sport, "New Team", roster, true, tx as any, false);
      assert.equal(first.added, 1);
      assert.equal(first.updated, 1);
      assert.equal(first.duplicateSkipped, 1);
      assert.equal(first.movedToFreeAgent, 1);
      const second = await syncRoster(sport, "New Team", roster, true, tx as any, false);
      assert.equal(second.added, 0);
      assert.equal(second.updated, 0);
      assert.equal(second.alreadyCurrent, 2);
      assert.equal(second.duplicateSkipped, 1);
      const rows = await tx.select().from(playersTable).where(eq(playersTable.sport, sport));
      assert.equal(rows.length, 5);
      const saved = rows.find(p => p.id === original.id)!;
      assert.equal(saved.avgPoints, 27);
      assert.equal(saved.gamesPlayed, 12);
      assert.equal(saved.injuryStatus, "out");
      assert.equal(saved.externalId, original.externalId);
      assert.equal(saved.jerseyNumber, "7");
      assert.equal(saved.activeStatus, true);
      assert.equal((await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.id, log.id)))[0].points, 31);
      assert.equal((await tx.select().from(playersTable).where(eq(playersTable.id, absent.id)))[0].team, "Free Agent");
      assert.equal(rows.filter(p => p.name === "Shared Fixture").every(p => p.team === "New Team"), true);
      await syncRoster(sport, "New Team", [incoming("Another Fixture"), ...roster, incoming("New Fixture")], true, tx as any, false);
      assert.equal((await tx.select().from(playersTable).where(eq(playersTable.sport, sport))).length, 6);
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
});
