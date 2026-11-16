import { eq, inArray, sql } from "drizzle-orm";
import { db, playersTable, type Player } from "@workspace/db";
import { fullTeamName } from "./teamNames";

export interface RosterPlayer { name: string; jersey: string; position: string }
export class RosterConflict extends Error {}

export function rosterNameKey(name: string) {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function rosterPositionKey(position: string) {
  return position.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function baseNameKey(name: string) {
  return rosterNameKey(name.replace(/\s+(jr\.?|sr\.?|ii|iii|iv|v)\s*$/i, ""));
}

/** Never use fuzzy similarity or pick the last player from an ambiguous name map. */
export function planRoster(sport: string, team: string, roster: RosterPlayer[], existing: Player[]) {
  if (!roster.length) throw new RosterConflict("The provider returned an empty roster. No changes were made.");
  const scoped = existing.filter(p => p.sport === sport);
  const seen = new Set<string>();
  const matched = new Set<number>();
  const uniqueRoster = roster.filter(incoming => {
    const nameKey = rosterNameKey(incoming.name);
    if (!nameKey) throw new RosterConflict("The roster contains a player without a name. No changes were made.");
    // Providers sometimes repeat a row. Keep the first copy rather than aborting
    // every other safe roster update. Identical names at different positions
    // remain separate roster entries.
    const key = `${nameKey}:${rosterPositionKey(incoming.position)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const entries = uniqueRoster.map(incoming => {
    const key = rosterNameKey(incoming.name);
    const exact = scoped.filter(p => rosterNameKey(p.name) === key);
    const candidates = exact.length ? exact : scoped.filter(p => baseNameKey(p.name) === baseNameKey(incoming.name));
    const duplicateCandidates = (players: Player[]) => players.map(p => ({
      id: p.id, name: p.name, team: p.team, position: p.position, jerseyNumber: p.jerseyNumber,
    }));
    const matchingPosition = incoming.position
      ? candidates.filter(p => rosterPositionKey(p.position) === rosterPositionKey(incoming.position))
      : [];
    const distinctSavedPositions = new Set(candidates.map(p => rosterPositionKey(p.position))).size > 1;
    const positionCandidates = matchingPosition.length
      ? matchingPosition
      : incoming.position && candidates.length > 1 && distinctSavedPositions
        ? []
        : candidates;
    if (positionCandidates.length > 1) {
      positionCandidates.forEach(p => matched.add(p.id));
      return { incoming, player: undefined, action: "duplicate" as const, duplicateCandidates: duplicateCandidates(positionCandidates) };
    }
    const player = positionCandidates[0];
    const incomingSuffix = incoming.name.match(/\s+(jr\.?|sr\.?|ii|iii|iv|v)\s*$/i)?.[1]?.replace(".", "").toLowerCase();
    const savedSuffix = player?.name.match(/\s+(jr\.?|sr\.?|ii|iii|iv|v)\s*$/i)?.[1]?.replace(".", "").toLowerCase();
    if (incomingSuffix && savedSuffix && incomingSuffix !== savedSuffix) {
      matched.add(player!.id);
      return { incoming, player: undefined, action: "duplicate" as const, duplicateCandidates: duplicateCandidates([player!]) };
    }
    if (player && matched.has(player.id)) {
      return { incoming, player: undefined, action: "duplicate" as const, duplicateCandidates: duplicateCandidates([player]) };
    }
    if (player) matched.add(player.id);
    const changed = player && (player.team !== team || !player.activeStatus ||
      (incoming.position && incoming.position !== player.position) ||
      (incoming.jersey && incoming.jersey !== player.jerseyNumber));
    return { incoming, player, duplicateCandidates: [], action: !player ? "add" as const : changed ? "update_team" as const : "none" as const };
  });
  return {
    entries,
    toFreeAgent: scoped.filter(p => p.team !== "Free Agent" &&
      fullTeamName(sport, p.team) === team && !matched.has(p.id)),
  };
}

/** Re-read under a transaction lock so repeated/concurrent roster syncs reuse IDs. */
export async function syncRoster(
  sport: string, team: string, roster: RosterPlayer[], moveRemovedToFreeAgent: boolean,
  database: typeof db = db, updateExistingOnly = false, previewedUpdates = 0,
) {
  return database.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"roster-sync:" + sport}))`);
    const existing = await tx.select().from(playersTable).where(eq(playersTable.sport, sport)).for("update");
    const plan = planRoster(sport, team, roster, existing);
    let added = 0, updated = 0, skipped = 0, alreadyCurrent = 0, duplicateSkipped = 0;
    for (const { incoming, player, action } of plan.entries) {
      if (action === "duplicate") { duplicateSkipped++; continue; }
      if (action === "add") {
        if (updateExistingOnly) { skipped++; continue; }
        await tx.insert(playersTable).values({
          name: incoming.name.trim(), sport, team, position: incoming.position || "N/A",
          jerseyNumber: incoming.jersey || null, activeStatus: true,
        });
        added++;
      } else if (action === "update_team" && player) {
        // Only roster fields are writable here. Preserve stats, injuries and provider IDs.
        await tx.update(playersTable).set({
          team, activeStatus: true,
          ...(incoming.position ? { position: incoming.position } : {}),
          ...(incoming.jersey ? { jerseyNumber: incoming.jersey } : {}),
        }).where(eq(playersTable.id, player.id));
        updated++;
      } else if (action === "none") {
        alreadyCurrent++;
      }
    }
    const ids = moveRemovedToFreeAgent ? plan.toFreeAgent.map(p => p.id) : [];
    if (ids.length) await tx.update(playersTable).set({ team: "Free Agent" }).where(inArray(playersTable.id, ids));
    return { added, updated, alreadyCurrent, skipped, duplicateSkipped, previewedUpdates, movedToFreeAgent: ids.length, teamName: team, sport };
  });
}
