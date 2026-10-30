import type { InsertOddsArchive } from "@workspace/db";

// Pure conversion: the caller supplies response receipt time, never a backdated clock.
export function archiveQuotes(sport: string, eventId: string, eventOdds: any,
  capturedAt: Date, marketStats: Record<string, string>): InsertOddsArchive[] {
  const commenceTime = new Date(eventOdds.commence_time);
  if (!(capturedAt < commenceTime) || eventOdds.id !== eventId ||
      typeof eventOdds.home_team !== "string" || typeof eventOdds.away_team !== "string") return [];
  const rows: InsertOddsArchive[] = [];
  for (const bookmaker of (eventOdds.bookmakers ?? [])) {
    if (typeof bookmaker.key !== "string" || !bookmaker.key.trim()) continue;
    for (const market of (bookmaker.markets ?? [])) {
      if (!marketStats[market.key]) continue;
      const pairs = new Map<string, { playerName: string; lineNumber: number; overPrice: number | null; underPrice: number | null }>();
      for (const outcome of (market.outcomes ?? [])) {
        if (typeof outcome.description !== "string" || !outcome.description.trim() ||
            !Number.isFinite(outcome.point) || !Number.isFinite(outcome.price) ||
            !["Over", "Under"].includes(outcome.name)) continue;
        const key = JSON.stringify([outcome.description, outcome.point]);
        const row = pairs.get(key) ?? { playerName: outcome.description, lineNumber: outcome.point, overPrice: null, underPrice: null };
        if (outcome.name === "Over") row.overPrice = outcome.price;
        else row.underPrice = outcome.price;
        pairs.set(key, row);
      }
      const updated = new Date(market.last_update ?? bookmaker.last_update);
      for (const row of pairs.values()) rows.push({
        ...row, source: "the-odds-api", sport, eventId,
        homeTeam: eventOdds.home_team, awayTeam: eventOdds.away_team,
        commenceTime, capturedAt, bookmaker: bookmaker.key,
        market: market.key, statType: marketStats[market.key],
        sourceUpdatedAt: Number.isFinite(updated.getTime()) ? updated : null,
      });
    }
  }
  return rows;
}
