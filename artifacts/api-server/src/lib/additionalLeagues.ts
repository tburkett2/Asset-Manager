import { db, leaguesTable } from "@workspace/db";

/** Add missing leagues without overwriting administrator settings or existing data. */
export async function ensureAdditionalLeagues() {
  await db.insert(leaguesTable).values([
    { name: "NCAAM", displayName: "Men's College Basketball", sport: "NCAAM" },
    { name: "NCAAW", displayName: "Women's College Basketball", sport: "NCAAW" },
    { name: "WTA", displayName: "Women's Tennis", sport: "WTA" },
    { name: "ATP", displayName: "Men's Tennis", sport: "ATP" },
    { name: "NCAASB", displayName: "College Softball", sport: "NCAASB" },
    { name: "NCAABB", displayName: "College Baseball", sport: "NCAABB" },
  ]).onConflictDoNothing({ target: leaguesTable.name });
}
