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

test("rejects ambiguous saved names, empty rosters and repeated provider names", () => {
  assert.throws(() => planRoster("NBA", "Boston Celtics", [incoming("Sam Jones")], [player(1, "Sam Jones"), player(2, "Sam Jones")]), /Multiple saved players/);
  assert.throws(() => planRoster("NBA", "Boston Celtics", [], []), /empty roster/);
  assert.throws(() => planRoster("NBA", "Boston Celtics", [incoming("Sam Jones Jr.")], [player(1, "Sam Jones Sr.")]), /Conflicting name suffixes/);
  assert.throws(() => planRoster("NBA", "Boston Celtics", [incoming("Sam Jones"), incoming("Sam Jones")], []), /more than once/);
});

test("updates jersey and inactive status; team aliases do not hide absent players", () => {
  const plan = planRoster("NBA", "Boston Celtics", [incoming("Sam Jones")], [
    { ...player(1, "Sam Jones"), activeStatus: false, jerseyNumber: "4" },
    { ...player(2, "Absent Player"), team: "BOS" },
  ]);
  assert.equal(plan.entries[0].action, "update_team");
  assert.deepEqual(plan.toDeactivate.map(p => p.id), [2]);
});

test("repeat sync preserves player IDs, stats and logs; deactivation is opt-in; conflicts roll back", async () => {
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
      const [log] = await tx.insert(playerGameLogsTable).values({ playerId: original.id, gameId: -original.id, gameDate: "1900-01-01", opponent: "Fixture", points: 31 }).returning();
      const roster = [incoming("Jose Fixture"), incoming("New Fixture")];
      const safe = await syncRoster(sport, "New Team", roster, false, tx as any);
      assert.equal(safe.added, 0);
      assert.equal(safe.skipped, 1);
      assert.equal(safe.updated, 1);
      const first = await syncRoster(sport, "New Team", roster, false, tx as any, false);
      assert.equal(first.added, 1);
      assert.equal(first.updated, 0);
      assert.equal(first.deactivated, 0);
      const second = await syncRoster(sport, "New Team", roster, false, tx as any);
      assert.equal(second.added, 0);
      assert.equal(second.updated, 0);
      const rows = await tx.select().from(playersTable).where(eq(playersTable.sport, sport));
      assert.equal(rows.length, 3);
      const saved = rows.find(p => p.id === original.id)!;
      assert.equal(saved.avgPoints, 27);
      assert.equal(saved.gamesPlayed, 12);
      assert.equal(saved.injuryStatus, "out");
      assert.equal(saved.externalId, original.externalId);
      assert.equal(saved.jerseyNumber, "7");
      assert.equal(saved.activeStatus, true);
      assert.equal((await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.id, log.id)))[0].points, 31);
      assert.equal((await syncRoster(sport, "New Team", roster, true, tx as any)).deactivated, 1);
      assert.equal((await tx.select().from(playersTable).where(eq(playersTable.id, absent.id)))[0].activeStatus, false);
      await assert.rejects(syncRoster(sport, "New Team", [incoming("Another Fixture"), ...roster, incoming("New Fixture")], true, tx as any), /more than once/);
      assert.equal((await tx.select().from(playersTable).where(eq(playersTable.sport, sport))).length, 3);
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
});
