import { statKeyForType } from "@workspace/prop-engine";
import { validateMappings, reconcileArchivedRow } from "./quoteMappings.js";

// Require provenance on imported files too. A timestamp alone is not a sportsbook quote.
export function validQuote(row) {
  return ["source", "sport", "eventId", "playerName", "market", "statType", "bookmaker"]
    .every((key) => typeof row[key] === "string" && row[key].trim()) &&
    Number.isFinite(row.line) &&
    (Number.isFinite(row.overPrice) || Number.isFinite(row.underPrice)) &&
    Number.isFinite(Date.parse(row.capturedAt)) &&
    Date.parse(row.capturedAt) < Date.parse(row.commenceTime) &&
    (row.sourceUpdatedAt == null || Date.parse(row.sourceUpdatedAt) <= Date.parse(row.capturedAt));
}

export async function loadArchivedLines(pool, sport, start, end, manifest = { version: 1, players: [], events: [] }) {
  const mappings = validateMappings(manifest);
  const targets = { players: [], events: [] };
  // Look up internal primary keys only; external_id belongs to another provider namespace.
  if (mappings.players.length) {
    targets.players = (await pool.query("SELECT id, sport, name FROM players WHERE id = ANY($1::int[])",
      [mappings.players.map((m) => m.localId)])).rows;
  }
  if (mappings.events.length) {
    targets.events = (await pool.query("SELECT id, sport, home_team, away_team, date, start_time FROM games WHERE id = ANY($1::int[])",
      [mappings.events.map((m) => m.localId)])).rows;
  }
  const { rows } = await pool.query(`
    SELECT o.*, p.ids AS player_ids, g.ids AS game_ids
    FROM odds_archive o
    LEFT JOIN LATERAL (
      SELECT array_agg(id) AS ids FROM players
      WHERE sport = o.sport AND name = o.player_name
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT array_agg(id) AS ids FROM games
      WHERE sport = o.sport AND home_team = o.home_team AND away_team = o.away_team
        AND date = (o.commence_time AT TIME ZONE 'UTC')::date
        AND (start_time IS NULL OR ABS(EXTRACT(EPOCH FROM start_time - o.commence_time)) < 60)
    ) g ON true
    WHERE o.sport = $1 AND o.commence_time >= ($2::date - 1) AT TIME ZONE 'UTC'
      AND o.commence_time < ($3::date + 2) AT TIME ZONE 'UTC'
    ORDER BY o.captured_at DESC, o.id DESC`, [sport, start, end]);
  return rows.flatMap((r) => {
    const reconciliation = reconcileArchivedRow(r, mappings, targets);
    const dateString = (date) => date instanceof Date ? date.toISOString().slice(0, 10) : date;
    const inWindow = (date) => date >= start && date <= end;
    const utcDate = Number.isFinite(Date.parse(r.commence_time))
      ? new Date(r.commence_time).toISOString().slice(0, 10) : null;
    const mappedGame = reconciliation.event.reason === "verified_mapping"
      ? targets.events.find((g) => g.id === reconciliation.event.id) : null;
    // Resolved events belong to their local schedule day, not the provider's UTC day.
    // Unresolved rows keep UTC scope, plus reviewed in-window candidates so failures
    // at date boundaries remain visible in the report rather than disappearing.
    const candidateDates = mappings.events.filter((m) => m.source === r.source &&
      m.sport === r.sport && m.eventId === r.event_id).map((m) => m.localDate);
    if (mappedGame ? !inWindow(dateString(mappedGame.date)) :
      utcDate !== null && !inWindow(utcDate) && !candidateDates.some(inWindow)) return [];
    return {
    archiveId: r.id, homeTeam: r.home_team, awayTeam: r.away_team,
    source: r.source, sport: r.sport, eventId: r.event_id, playerName: r.player_name,
    market: r.market, bookmaker: r.bookmaker, statType: r.stat_type,
    line: r.line_number, overPrice: r.over_price, underPrice: r.under_price,
    capturedAt: r.captured_at, commenceTime: r.commence_time, sourceUpdatedAt: r.source_updated_at,
    // Never guess by surname, choose the first match, or conflate provider event IDs.
    playerId: reconciliation.player.id,
    gameId: reconciliation.event.id,
    matchedPlayerName: reconciliation.player.localName ?? r.player_name,
    reconciliation,
  };
  });
}

export function selectHistoricalLine(lines, actual, stat, bookmaker) {
  return lines.filter((l) => validQuote(l) &&
    l.sport === actual.sport &&
    (l.playerName === actual.name || (l.reconciliation?.player.reason === "verified_mapping" &&
      l.matchedPlayerName === actual.name)) &&
    Number.isInteger(l.playerId) && Number.isInteger(l.gameId) &&
    l.playerId === actual.playerId && l.gameId === actual.gameId &&
    statKeyForType(l.statType) === statKeyForType(stat) &&
    (!bookmaker || l.bookmaker === bookmaker) &&
    // Recorded event start is usable when the local schedule has no start time.
    // When both exist, respect the earlier cutoff.
    Date.parse(l.capturedAt) < Math.min(Date.parse(l.commenceTime),
      actual.gameStart ? Date.parse(actual.gameStart) : Infinity))
    .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt) ||
      a.bookmaker.localeCompare(b.bookmaker) || a.eventId.localeCompare(b.eventId) || a.line - b.line)[0];
}

export function settleLine(actual, line, pickOver) {
  if (actual === line) return "pushes";
  return pickOver === (actual > line) ? "wins" : "losses";
}
