import { db, playersTable, gamesTable, playerGameLogsTable, mergedGameAliasesTable } from "@workspace/db";
import { sql, eq, and, gte, desc, asc, inArray, isNull } from "drizzle-orm";
import { recalcPlayerProps, autoCreatePropLines } from "./recalc";
import { resolveWnbaTeamName } from "./wnbaTeams";
import { espnMetadata, officialBasketballMetadata, mlbMetadata, nflverseMetadata, seasonYear } from "./gameSeasonMetadata";
import { saveImportedBoxScores } from "./boxScoreStore";
import { importBasketballBoxScores } from "./basketballImport";
import { gameSidesReversed, normalizedGameTeamKey } from "./gameDuplicates";

export const importNbaBoxScores = (fromDate?: string, limit = 10, gameIds?: number[]) =>
  importBasketballBoxScores("NBA", fromDate, limit, gameIds);
export const importWnbaBoxScores = (fromDate?: string, limit = 10, gameIds?: number[]) =>
  importBasketballBoxScores("WNBA", fromDate, limit, gameIds);

export interface SportImportResult {
  sport: string;
  type: string;
  synced: number;
  errors: number;
  addedValues?: number;
  addedByStat?: Record<string, number>;
  message?: string;
}

const ESPN_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Referer": "https://www.espn.com/",
};

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function espnDateStr(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function mapStatus(s: string): string {
  const l = s.toLowerCase();
  if (l.includes("final") || l.includes("complete")) return "final";
  if (l.includes("progress") || l.includes("live") || l.includes("in_game")) return "live";
  return "scheduled";
}

async function upsertPlayers(rows: any[]): Promise<number> {
  if (!rows.length) return 0;
  const BATCH = 50;
  let count = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);

    // For rows that carry an externalId, first try to "claim" any existing
    // same-name/sport row that has no externalId yet (e.g. seeded placeholders).
    // This prevents a second duplicate row from being created on each import.
    const withExtId = batch.filter((r) => r.externalId);
    for (const row of withExtId) {
      await db.update(playersTable)
        .set({
          externalId:   row.externalId,
          team:         row.team,
          position:     row.position,
          jerseyNumber: row.jerseyNumber ?? null,
          activeStatus: row.activeStatus ?? true,
        })
        .where(and(
          eq(playersTable.name,  row.name),
          eq(playersTable.sport, row.sport),
          isNull(playersTable.externalId),
        ));
    }

    // Standard upsert: insert new rows; update on externalId conflict.
    await db.insert(playersTable).values(batch).onConflictDoUpdate({
      target: playersTable.externalId,
      set: {
        name:         sql`excluded.name`,
        team:         sql`excluded.team`,
        position:     sql`excluded.position`,
        jerseyNumber: sql`excluded.jersey_number`,
        activeStatus: sql`excluded.active_status`,
      },
    });
    count += batch.length;
  }
  return count;
}

const GAMES_CONFLICT_SET = {
  season:      sql`coalesce(excluded.season, games.season)`,
  phase:       sql`case when excluded.phase = 'unknown' then games.phase else excluded.phase end`,
  status:      sql`excluded.status`,
  homeScore:   sql`excluded.home_score`,
  awayScore:   sql`excluded.away_score`,
  isCompleted: sql`excluded.is_completed`,
  venue:       sql`excluded.venue`,
  startTime:   sql`case when games.admin_verified then games.start_time else excluded.start_time end`,
} as const;

async function upsertGames(rows: any[]): Promise<number> {
  if (!rows.length) return 0;
  // Deduplicate by externalId — keep last occurrence (most complete/final data)
  const deduped = [...new Map(rows.filter(r => r.externalId).map(r => [r.externalId, r])).values()];
  if (!deduped.length) return 0;
  let count = 0;
  const aliasRows = await db.select().from(mergedGameAliasesTable)
    .where(inArray(mergedGameAliasesTable.externalId, deduped.map(row => row.externalId)));
  const keeperIds = [...new Set(aliasRows.map(alias => alias.gameId))];
  const keeperGames = keeperIds.length
    ? await db.select().from(gamesTable).where(inArray(gamesTable.id, keeperIds))
    : [];
  const keeperById = new Map(keeperGames.map(game => [game.id, game]));
  const rowByExternalId = new Map(deduped.map(row => [row.externalId, row]));
  const aliasedExternalIds = new Set<string>();

  for (const alias of aliasRows) {
    const incoming = rowByExternalId.get(alias.externalId);
    const keeper = keeperById.get(alias.gameId);
    if (!incoming || !keeper) continue;
    const normalizesSame = normalizedGameTeamKey(incoming.homeTeam) === normalizedGameTeamKey(keeper.homeTeam) &&
      normalizedGameTeamKey(incoming.awayTeam) === normalizedGameTeamKey(keeper.awayTeam);
    const reversed = gameSidesReversed(keeper, incoming);
    const orientationKnown = normalizesSame || reversed;
    const finalAlreadySaved = keeper.isCompleted && !incoming.isCompleted;
    const update: Record<string, unknown> = {
      season: incoming.season ?? keeper.season,
      phase: incoming.phase === "unknown" ? keeper.phase : incoming.phase,
      status: finalAlreadySaved ? keeper.status : incoming.status,
      isCompleted: keeper.isCompleted || incoming.isCompleted,
      venue: incoming.venue ?? keeper.venue,
      homeScore: orientationKnown
        ? ((reversed ? incoming.awayScore : incoming.homeScore) ?? keeper.homeScore)
        : keeper.homeScore,
      awayScore: orientationKnown
        ? ((reversed ? incoming.homeScore : incoming.awayScore) ?? keeper.awayScore)
        : keeper.awayScore,
    };
    if (!keeper.adminVerified) update["startTime"] = incoming.startTime ?? null;
    await db.update(gamesTable).set(update as any).where(eq(gamesTable.id, keeper.id));
    aliasedExternalIds.add(alias.externalId);
    count++;
  }

  const rowsToUpsert = deduped.filter(row => !aliasedExternalIds.has(row.externalId));
  const BATCH = 50;
  for (let i = 0; i < rowsToUpsert.length; i += BATCH) {
    const batch = rowsToUpsert.slice(i, i + BATCH);
    try {
      await db.insert(gamesTable).values(batch).onConflictDoUpdate({
        target: gamesTable.externalId,
        set:    GAMES_CONFLICT_SET,
      });
      count += batch.length;
    } catch {
      // Batch failed — likely (sport, date, home_team, away_team) unique violation from
      // a seeded/CSV row with a different externalId. Fall back to per-row upsert.
      for (const row of batch) {
        try {
          await db.insert(gamesTable).values(row).onConflictDoUpdate({
            target: gamesTable.externalId,
            set:    GAMES_CONFLICT_SET,
          });
          count++;
        } catch {
          // Row conflicts on (sport, date, homeTeam, awayTeam) with a different externalId.
          // Update the existing row to claim this externalId and sync its scores.
          try {
            await db.update(gamesTable)
              .set({
                externalId:  row.externalId,
                season: row.season ?? undefined,
                phase: row.phase === "unknown" ? undefined : row.phase,
                status:      row.status,
                homeScore:   row.homeScore ?? null,
                awayScore:   row.awayScore ?? null,
                isCompleted: row.isCompleted,
                venue:       row.venue ?? null,
              })
              .where(
                sql`sport = ${row.sport} AND date = ${row.date} AND home_team = ${row.homeTeam} AND away_team = ${row.awayTeam}`
              );
            count++;
          } catch { /* truly unresolvable — skip */ }
        }
      }
    }
  }
  return count;
}

// ─── MLB ─────────────────────────────────────────────────────────────────────

async function getMlbTeamMap(): Promise<Record<number, string>> {
  const year = new Date().getFullYear();
  const res = await fetch(`https://statsapi.mlb.com/api/v1/teams?sportId=1&season=${year}`, {
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json() as any;
  const map: Record<number, string> = {};
  for (const t of data.teams ?? []) map[Number(t.id)] = t.abbreviation ?? t.teamName;
  return map;
}

export async function importMlbPlayers(): Promise<SportImportResult> {
  let errors = 0;
  try {
    const year = new Date().getFullYear();
    const teamMap = await getMlbTeamMap();
    const rows: any[] = [];

    for (const [teamId, abbr] of Object.entries(teamMap)) {
      try {
        const res = await fetch(
          `https://statsapi.mlb.com/api/v1/teams/${teamId}/roster?rosterType=active&season=${year}`,
          { signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;
        for (const entry of data.roster ?? []) {
          rows.push({
            externalId:   `mlb-${entry.person.id}`,
            name:         entry.person.fullName,
            team:         abbr,
            sport:        "MLB",
            position:     entry.position?.abbreviation ?? "P",
            jerseyNumber: entry.jerseyNumber ? String(entry.jerseyNumber) : null,
            activeStatus: true,
          });
        }
      } catch { errors++; }
    }

    const synced = await upsertPlayers(rows);
    return { sport: "MLB", type: "players", synced, errors };
  } catch (e: any) {
    return { sport: "MLB", type: "players", synced: 0, errors: errors + 1, message: e.message };
  }
}

export async function importMlbSchedule(fromDate?: string): Promise<SportImportResult> {
  let errors = 0;
  try {
    const teamMap = await getMlbTeamMap();
    const today = new Date();
    const start = fromDate ? new Date(fromDate) : (() => { const d = new Date(today); d.setDate(today.getDate() - 30); return d; })();
    const end   = new Date(start); end.setDate(start.getDate() + 365);

    const res = await fetch(
      `https://statsapi.mlb.com/api/v1/schedule?sportId=1&startDate=${formatDate(start)}&endDate=${formatDate(end)}&gameTypes=R,P,S`,
      { signal: AbortSignal.timeout(20_000) }
    );
    if (!res.ok) throw new Error(`MLB schedule API returned ${res.status}`);
    const data = await res.json() as any;

    const rows: any[] = [];
    for (const dateEntry of data.dates ?? []) {
      for (const g of dateEntry.games ?? []) {
        const homeId = Number(g.teams?.home?.team?.id);
        const awayId = Number(g.teams?.away?.team?.id);
        const homeTeam = teamMap[homeId] ?? g.teams?.home?.team?.name ?? String(homeId);
        const awayTeam = teamMap[awayId] ?? g.teams?.away?.team?.name ?? String(awayId);
        const statusStr = g.status?.detailedState ?? "Scheduled";
        rows.push({
          externalId:  `mlb-${g.gamePk}`,
          ...mlbMetadata(g.season, g.gameType),
          sport:       "MLB",
          date:        g.officialDate,
          homeTeam,
          awayTeam,
          homeScore:   g.teams?.home?.score ?? null,
          awayScore:   g.teams?.away?.score ?? null,
          isCompleted: statusStr.toLowerCase().includes("final"),
          status:      mapStatus(statusStr),
          venue:       g.venue?.name ?? null,
          startTime:   g.gameDate ? new Date(g.gameDate) : null,
        });
      }
    }

    const synced = await upsertGames(rows);
    return { sport: "MLB", type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: "MLB", type: "schedule", synced: 0, errors: errors + 1, message: e.message };
  }
}

// ─── NFL ─────────────────────────────────────────────────────────────────────

export async function importNflPlayers(): Promise<SportImportResult> {
  try {
    const res = await fetch("https://api.sleeper.app/v1/players/nfl", {
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Sleeper NFL returned ${res.status}`);
    const data = await res.json() as Record<string, any>;

    const rows = Object.entries(data)
      .filter(([, p]) => p.active && p.team && p.full_name)
      .map(([id, p]) => ({
        externalId:   `sleeper-nfl-${id}`,
        name:         p.full_name as string,
        team:         p.team as string,
        sport:        "NFL",
        position:     (p.position as string) ?? "OL",
        jerseyNumber: p.number != null ? String(p.number) : null,
        activeStatus: true,
      }));

    const synced = await upsertPlayers(rows);
    return { sport: "NFL", type: "players", synced, errors: 0 };
  } catch (e: any) {
    return { sport: "NFL", type: "players", synced: 0, errors: 1, message: e.message };
  }
}

// ─── NFL Schedule (ESPN scoreboard primary → TheSportsDB fallback) ────────────
//
// ESPN NFL scoreboard returns full-season coverage via week+seasontype params.
// Produces externalIds as `nfl-{espnEventId}` (numeric) — consistent with the
// NFL box score importer's numeric-ID guard.

async function importNflScheduleEspn(fromDate?: string): Promise<SportImportResult> {
  let errors = 0;
  const rows: any[] = [];
  const seen = new Set<string>();

  try {
    const year = parseInt(currentNflSeason()); // e.g. 2024

    // Regular season weeks 1–18 + 4 playoff rounds (seasontype=3 weeks 1–4)
    const requests: Array<{ seasontype: number; week: number }> = [
      ...Array.from({ length: 18 }, (_, i) => ({ seasontype: 2, week: i + 1 })),
      ...Array.from({ length: 4  }, (_, i) => ({ seasontype: 3, week: i + 1 })),
    ];

    for (const { seasontype, week } of requests) {
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=${week}&seasontype=${seasontype}&year=${year}&limit=50`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        for (const event of data.events ?? []) {
          const externalId = `nfl-${event.id}`;
          if (seen.has(externalId)) continue;
          seen.add(externalId);

          const comp = event.competitions?.[0];
          if (!comp) continue;
          const home = comp.competitors?.find((t: any) => t.homeAway === "home");
          const away = comp.competitors?.find((t: any) => t.homeAway === "away");
          const statusName = event.status?.type?.name ?? "STATUS_SCHEDULED";
          const dateStr = event.date?.slice(0, 10) ?? "";
          if (fromDate && dateStr < fromDate) continue;

          rows.push({
            externalId,
            sport:       "NFL",
            ...espnMetadata("NFL", event.season ?? { year, type: seasontype }),
            date:        dateStr || formatDate(new Date()),
            homeTeam:    home?.team?.abbreviation ?? "?",
            awayTeam:    away?.team?.abbreviation ?? "?",
            homeScore:   home?.score != null ? parseInt(home.score) : null,
            awayScore:   away?.score != null ? parseInt(away.score) : null,
            isCompleted: statusName === "STATUS_FINAL",
            status:      mapStatus(statusName),
            venue:       comp.venue?.fullName ?? null,
            startTime:   event.date ? new Date(event.date) : null,
          });
        }
      } catch { errors++; }
    }

    const synced = await upsertGames(rows);
    return { sport: "NFL", type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: "NFL", type: "schedule", synced: 0, errors: errors + 1, message: e.message };
  }
}

export async function importNflSchedule(fromDate?: string): Promise<SportImportResult> {
  // ── Primary: ESPN NFL scoreboard (full season when accessible) ─────────────
  const espnResult = await importNflScheduleEspn(fromDate);
  if (espnResult.synced > 0 || espnResult.errors === 0) return espnResult;

  // ── Fallback: nflverse GitHub releases CSV (full season, no ESPN dependency) ─
  const nflverseResult = await importNflScheduleNflverse(fromDate);
  if (nflverseResult.synced > 0) return nflverseResult;

  // ── Last resort: TheSportsDB ───────────────────────────────────────────────
  return importTheSportsDbSchedule("4391", currentNflSeason(), "NFL", fromDate);
}

// Parse a single CSV line, handling quoted fields with embedded commas
function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const ch of line) {
    if (ch === '"') { inQuotes = !inQuotes; }
    else if (ch === "," && !inQuotes) { result.push(current); current = ""; }
    else { current += ch; }
  }
  result.push(current);
  return result;
}

async function importNflScheduleNflverse(fromDate?: string): Promise<SportImportResult> {
  // nflverse-data publishes a full NFL schedule CSV at each GitHub release
  try {
    const res = await fetch(
      "https://github.com/nflverse/nflverse-data/releases/download/schedules/schedules.csv",
      {
        headers: { "User-Agent": "Mozilla/5.0", "Accept": "text/csv, text/plain, */*" },
        signal: AbortSignal.timeout(30_000),
        redirect: "follow",
      }
    );
    if (!res.ok) throw new Error(`nflverse schedules.csv returned ${res.status}`);

    const text = await res.text();
    const lines = text.split("\n").filter(l => l.trim());
    if (lines.length < 2) throw new Error("nflverse: empty CSV");

    const hdrs = parseCSVLine(lines[0]).map(h => h.trim().replace(/"/g, ""));
    const col  = (name: string) => hdrs.indexOf(name);

    const currentSeason = currentNflSeason();
    const rows: any[] = [];

    for (const line of lines.slice(1)) {
      const c = parseCSVLine(line).map(v => v.trim().replace(/"/g, ""));
      if (!c.length) continue;
      const season = c[col("season")] ?? "";
      if (season !== currentSeason) continue;
      const dateStr = c[col("gameday")] ?? "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      if (fromDate && dateStr < fromDate) continue;

      const awayScoreRaw = c[col("away_score")] ?? "";
      const homeScoreRaw = c[col("home_score")] ?? "";
      const isCompleted  = awayScoreRaw !== "" && homeScoreRaw !== "" &&
                           !isNaN(parseInt(awayScoreRaw));

      rows.push({
        externalId:  `nfl-nflverse-${c[col("game_id")] ?? dateStr}`,
        ...nflverseMetadata(season, c[col("game_type")]),
        sport:       "NFL",
        date:        dateStr,
        homeTeam:    c[col("home_team")] || "?",
        awayTeam:    c[col("away_team")] || "?",
        homeScore:   isCompleted ? parseInt(homeScoreRaw) : null,
        awayScore:   isCompleted ? parseInt(awayScoreRaw) : null,
        isCompleted,
        status:      isCompleted ? "final" : "scheduled",
        venue:       c[col("stadium")] || null,
        startTime:   null,
      });
    }

    if (!rows.length) throw new Error("nflverse: 0 rows matched current season");
    const synced = await upsertGames(rows);
    return { sport: "NFL", type: "schedule", synced, errors: 0, message: "nflverse CSV" };
  } catch (e: any) {
    return { sport: "NFL", type: "schedule", synced: 0, errors: 1, message: e.message };
  }
}

// ─── NBA ─────────────────────────────────────────────────────────────────────

export async function importNbaPlayers(): Promise<SportImportResult> {
  let errors = 0;
  try {
    const teamsRes = await fetch(
      "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams?limit=40",
      { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
    );
    if (!teamsRes.ok) throw new Error(`ESPN NBA teams returned ${teamsRes.status}`);
    const teamsData = await teamsRes.json() as any;
    const teams: Array<{ id: string; abbr: string }> =
      (teamsData.sports?.[0]?.leagues?.[0]?.teams ?? []).map((t: any) => ({
        id: t.team.id as string,
        abbr: t.team.abbreviation as string,
      }));

    const rows: any[] = [];
    for (const { id, abbr } of teams) {
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${id}/roster`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;
        for (const a of data.athletes ?? []) {
          rows.push({
            externalId:   `espn-nba-${a.id}`,
            name:         a.displayName ?? `${a.firstName ?? ""} ${a.lastName ?? ""}`.trim(),
            team:         abbr,
            sport:        "NBA",
            position:     a.position?.abbreviation ?? "G",
            jerseyNumber: a.jersey ?? null,
            activeStatus: true,
          });
        }
      } catch { errors++; }
    }

    const synced = await upsertPlayers(rows);
    return { sport: "NBA", type: "players", synced, errors };
  } catch (e: any) {
    return {
      sport: "NBA", type: "players", synced: 0, errors: errors + 1,
      message: `ESPN may be blocked in production. ${e.message}`,
    };
  }
}

// ─── WNBA ────────────────────────────────────────────────────────────────────

export async function importWnbaPlayers(): Promise<SportImportResult> {
  try {
    const res = await fetch("https://api.sleeper.app/v1/players/wnba", {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Sleeper WNBA returned ${res.status}`);
    const data = await res.json() as Record<string, any>;

    const rows = Object.entries(data)
      .filter(([, p]) => p.active && p.team && p.full_name)
      .map(([id, p]) => ({
        externalId:   `sleeper-wnba-${id}`,
        name:         p.full_name as string,
        team:         resolveWnbaTeamName(p.team as string),
        sport:        "WNBA",
        position:     (p.position as string) ?? "G",
        jerseyNumber: p.number != null ? String(p.number) : null,
        activeStatus: true,
      }));

    const synced = await upsertPlayers(rows);
    return { sport: "WNBA", type: "players", synced, errors: 0 };
  } catch (e: any) {
    return { sport: "WNBA", type: "players", synced: 0, errors: 1, message: e.message };
  }
}

// ─── NBA Schedule (ESPN scoreboard primary → cdn.nba.com fallback → TheSportsDB) ─
//
// ESPN NBA scoreboard produces externalIds as `nba-{espnEventId}` — consistent with
// the NBA box score importer. cdn.nba.com returns the full season schedule (1,400+
// games) but uses a different gameId format; used as fallback for season-wide coverage.

function currentNbaSeason(): string {
  const now = new Date();
  const year = now.getFullYear();
  // Season spans Oct–Jun; before September use previous year as start
  return now.getMonth() >= 9 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

function currentNflSeason(): string {
  const now = new Date();
  const year = now.getFullYear();
  return now.getMonth() >= 6 ? String(year) : String(year - 1);
}

async function importNbaScheduleEspn(fromDate?: string): Promise<SportImportResult> {
  let errors = 0;
  const rows: any[] = [];
  const seen = new Set<string>();

  try {
    const today = new Date();
    // NBA season: Oct through Jun — sample every 10 days over a 240-day window
    const offsets = Array.from({ length: 25 }, (_, i) => (i - 12) * 10);
    const datesToFetch = offsets.map(o => {
      const d = new Date(today); d.setDate(today.getDate() + o);
      return espnDateStr(d);
    });

    for (const dateStr of datesToFetch) {
      try {
        const isoDate = `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}`;
        if (fromDate && isoDate < fromDate) continue;

        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dateStr}&limit=50`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        for (const event of data.events ?? []) {
          const externalId = `nba-${event.id}`;
          if (seen.has(externalId)) continue;
          seen.add(externalId);

          const comp = event.competitions?.[0];
          if (!comp) continue;
          const home = comp.competitors?.find((t: any) => t.homeAway === "home");
          const away = comp.competitors?.find((t: any) => t.homeAway === "away");
          const statusName = event.status?.type?.name ?? "STATUS_SCHEDULED";

          rows.push({
            externalId,
            sport:       "NBA",
            ...espnMetadata("NBA", event.season),
            date:        event.date?.slice(0, 10) ?? formatDate(new Date()),
            homeTeam:    home?.team?.abbreviation ?? "?",
            awayTeam:    away?.team?.abbreviation ?? "?",
            homeScore:   home?.score != null ? parseInt(home.score) : null,
            awayScore:   away?.score != null ? parseInt(away.score) : null,
            isCompleted: statusName === "STATUS_FINAL",
            status:      mapStatus(statusName),
            venue:       comp.venue?.fullName ?? null,
            startTime:   event.date ? new Date(event.date) : null,
          });
        }
      } catch { errors++; }
    }

    const synced = await upsertGames(rows);
    return { sport: "NBA", type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: "NBA", type: "schedule", synced: 0, errors: errors + 1, message: e.message };
  }
}

export async function importNbaSchedule(fromDate?: string): Promise<SportImportResult> {
  // ── Primary: cdn.nba.com static schedule JSON (task spec step 2) ───────────
  // Produces nba-{10-digit cdnGameId} IDs; box score importer handles these via
  // cdn.nba.com liveData endpoint.
  try {
    const cdnRes = await fetch(
      "https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json",
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
          "Referer":    "https://www.nba.com/",
          "Origin":     "https://www.nba.com",
        },
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!cdnRes.ok) throw new Error(`cdn.nba.com returned ${cdnRes.status}`);

    const data = await cdnRes.json() as any;
    const gameDates: any[] = data?.leagueSchedule?.gameDates ?? [];

    const rows: any[] = [];
    for (const gd of gameDates) {
      for (const g of gd.games ?? []) {
        const dateStr: string = (g.gameDateEst ?? "").slice(0, 10);
        if (!dateStr) continue;
        if (fromDate && dateStr < fromDate) continue;

        const statusText: string = (g.gameStatusText ?? "").toLowerCase();
        const isFinal = statusText.includes("final");

        rows.push({
          externalId:  `nba-${g.gameId}`,
          ...officialBasketballMetadata(g.gameId, data.leagueSchedule?.seasonYear),
          sport:       "NBA",
          date:        dateStr,
          homeTeam:    g.homeTeam?.teamTricode ?? g.homeTeam?.teamName ?? "?",
          awayTeam:    g.awayTeam?.teamTricode ?? g.awayTeam?.teamName ?? "?",
          homeScore:   isFinal ? (g.homeTeam?.score ?? null) : null,
          awayScore:   isFinal ? (g.awayTeam?.score ?? null) : null,
          isCompleted: isFinal,
          status:      isFinal ? "final" : "scheduled",
          venue:       g.arenaName ?? null,
          startTime:   g.gameDateTimeEst ? new Date(g.gameDateTimeEst) : null,
        });
      }
    }

    if (rows.length === 0) throw new Error("cdn.nba.com returned 0 games");
    const synced = await upsertGames(rows);
    return { sport: "NBA", type: "schedule", synced, errors: 0 };
  } catch {
    // cdn.nba.com unavailable — fall back to ESPN NBA scoreboard
  }

  // ── Fallback: ESPN NBA scoreboard (produces nba-{espnEventId} format) ─────
  return importNbaScheduleEspn(fromDate);
}

async function importTheSportsDbSchedule(
  leagueId: string,
  season: string,
  dbSport: string,
  fromDate?: string
): Promise<SportImportResult> {
  let errors = 0;
  try {
    const res = await fetch(
      `https://www.thesportsdb.com/api/v1/json/3/eventsseason.php?id=${leagueId}&s=${season}`,
      { signal: AbortSignal.timeout(30_000) }
    );
    if (!res.ok) throw new Error(`TheSportsDB returned ${res.status}`);
    const data = await res.json() as any;

    const rows: any[] = [];
    for (const event of (data.events ?? []) as any[]) {
      const dateStr: string = event.dateEvent ?? "";
      if (!dateStr) continue;
      if (fromDate && dateStr < fromDate) continue;
      const statusUpper = (event.strStatus ?? "").toUpperCase();
      const isFinal = statusUpper === "FT" || statusUpper.includes("FINAL");
      const homeScore = event.intHomeScore != null ? parseInt(event.intHomeScore) : null;
      const awayScore = event.intAwayScore != null ? parseInt(event.intAwayScore) : null;

      rows.push({
        externalId:  `${dbSport.toLowerCase()}-tsdb-${event.idEvent}`,
        season: seasonYear(String(event.strSeason ?? season).slice(0, 4)),
        phase: "unknown",
        sport:       dbSport,
        date:        dateStr,
        homeTeam:    event.strHomeTeam ?? "?",
        awayTeam:    event.strAwayTeam ?? "?",
        homeScore:   isFinal ? homeScore : null,
        awayScore:   isFinal ? awayScore : null,
        isCompleted: isFinal && homeScore !== null,
        status:      isFinal ? "final" : "scheduled",
        venue:       event.strVenue ?? null,
        startTime:   event.strTimestamp ? new Date(event.strTimestamp) : null,
      });
    }

    const synced = await upsertGames(rows);
    return { sport: dbSport, type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: dbSport, type: "schedule", synced: 0, errors: errors + 1, message: e.message };
  }
}

// ─── WNBA Schedule (stats.wnba.com primary → ESPN scoreboard fallback) ────────
//
// stats.wnba.com is the required primary source per task spec (step 2).
// It produces externalIds `wnba-stats-{GAME_ID}`; the WNBA box score importer
// handles these via the stats.wnba.com boxscore endpoint.
// ESPN WNBA scoreboard is the fallback, producing `wnba-{espnEventId}` (numeric);
// the box score importer handles those via ESPN summary.

const WNBA_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
  "Accept":     "application/json, text/plain, */*",
  "Referer":    "https://www.wnba.com/",
  "Origin":     "https://www.wnba.com",
};

export async function importWnbaSchedule(fromDate?: string): Promise<SportImportResult> {
  // ── Primary: stats.wnba.com league schedule ────────────────────────────────
  try {
    const now = new Date();
    const season = String(now.getMonth() >= 4 ? now.getFullYear() : now.getFullYear() - 1);
    const res = await fetch(
      `https://stats.wnba.com/stats/scheduleleaguev2?LeagueID=10&Season=${season}`,
      { headers: WNBA_HEADERS, signal: AbortSignal.timeout(15_000) }
    );
    if (!res.ok) throw new Error(`stats.wnba.com returned ${res.status}`);

    const data = await res.json() as any;
    const hdrs: string[]   = data?.resultSets?.[0]?.headers ?? [];
    const rowSets: any[][] = data?.resultSets?.[0]?.rowSet ?? [];
    if (!hdrs.length || !rowSets.length) throw new Error("stats.wnba.com returned empty schedule");

    const idx = (col: string) => hdrs.indexOf(col);
    const rows: any[] = [];

    for (const r of rowSets) {
      const dateStr: string = (r[idx("GAME_DATE")] ?? "").slice(0, 10);
      if (!dateStr) continue;
      if (fromDate && dateStr < fromDate) continue;
      const statusCode = String(r[idx("GAME_STATUS_ID")] ?? "");
      const isFinal = statusCode === "3";
      rows.push({
        externalId:  `wnba-stats-${r[idx("GAME_ID")]}`,
        ...officialBasketballMetadata(r[idx("GAME_ID")], season),
        sport:       "WNBA",
        date:        dateStr,
        homeTeam:    r[idx("HOME_TEAM_ABBREVIATION")] ?? "?",
        awayTeam:    r[idx("VISITOR_TEAM_ABBREVIATION")] ?? "?",
        homeScore:   isFinal ? (r[idx("HOME_TEAM_PTS")] ?? null) : null,
        awayScore:   isFinal ? (r[idx("VISITOR_TEAM_PTS")] ?? null) : null,
        isCompleted: isFinal,
        status:      isFinal ? "final" : "scheduled",
        venue:       r[idx("ARENA_NAME")] ?? null,
        startTime:   null,
      });
    }

    if (!rows.length) throw new Error("stats.wnba.com returned 0 rows");
    const synced = await upsertGames(rows);
    return { sport: "WNBA", type: "schedule", synced, errors: 0 };
  } catch {
    // stats.wnba.com unavailable — fall back to ESPN WNBA scoreboard
  }

  // ── Fallback: ESPN WNBA scoreboard (produces wnba-{espnEventId} format) ──
  return importWnbaScheduleEspn(fromDate);
}

async function importWnbaScheduleEspn(fromDate?: string): Promise<SportImportResult> {
  let errors = 0;
  const rows: any[] = [];
  const seen = new Set<string>();

  try {
    const today = new Date();
    const offsets = [-30, -15, 0, 15, 30, 45, 60, 75, 90, 105, 120];
    const datesToFetch = offsets.map(o => {
      const d = new Date(today); d.setDate(today.getDate() + o);
      return espnDateStr(d);
    });

    for (const dateStr of datesToFetch) {
      try {
        const isoDate = `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}`;
        if (fromDate && isoDate < fromDate) continue;

        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/basketball/wnba/scoreboard?dates=${dateStr}&limit=50`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        for (const event of data.events ?? []) {
          const externalId = `wnba-${event.id}`;
          if (seen.has(externalId)) continue;
          seen.add(externalId);

          const comp = event.competitions?.[0];
          if (!comp) continue;
          const home = comp.competitors?.find((t: any) => t.homeAway === "home");
          const away = comp.competitors?.find((t: any) => t.homeAway === "away");
          const statusName = event.status?.type?.name ?? "STATUS_SCHEDULED";

          rows.push({
            externalId,
            sport:       "WNBA",
            ...espnMetadata("WNBA", event.season),
            date:        event.date?.slice(0, 10) ?? formatDate(new Date()),
            homeTeam:    home?.team?.abbreviation ?? "?",
            awayTeam:    away?.team?.abbreviation ?? "?",
            homeScore:   home?.score != null ? parseInt(home.score) : null,
            awayScore:   away?.score != null ? parseInt(away.score) : null,
            isCompleted: statusName === "STATUS_FINAL",
            status:      mapStatus(statusName),
            venue:       comp.venue?.fullName ?? null,
            startTime:   event.date ? new Date(event.date) : null,
          });
        }
      } catch { errors++; }
    }

    const synced = await upsertGames(rows);
    return { sport: "WNBA", type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: "WNBA", type: "schedule", synced: 0, errors: errors + 1, message: e.message };
  }
}

// ─── Import all ───────────────────────────────────────────────────────────────

const IMPORT_FNS: Array<() => Promise<SportImportResult>> = [
  importMlbPlayers,
  importNflPlayers,
  importWnbaPlayers,
  importNbaPlayers,
  importMlbSchedule,
  importNflSchedule,
  importNbaSchedule,
  importWnbaSchedule,
];

export async function importAll(): Promise<{
  results: SportImportResult[];
  totalSynced: number;
  totalErrors: number;
}> {
  // Run MLB and Sleeper imports in parallel; run ESPN imports sequentially to
  // avoid rate-limiting the same host concurrently.
  const [mlbP, nflP, wnbaP, nbaP, mlbS] = await Promise.allSettled([
    importMlbPlayers(),
    importNflPlayers(),
    importWnbaPlayers(),
    importNbaPlayers(),
    importMlbSchedule(),
  ]);

  const nflS  = await importNflSchedule().catch((e: Error) => ({ sport: "NFL",  type: "schedule", synced: 0, errors: 1, message: e.message }));
  const nbaS  = await importNbaSchedule().catch((e: Error) => ({ sport: "NBA",  type: "schedule", synced: 0, errors: 1, message: e.message }));
  const wnbaS = await importWnbaSchedule().catch((e: Error) => ({ sport: "WNBA", type: "schedule", synced: 0, errors: 1, message: e.message }));

  const settled = [mlbP, nflP, wnbaP, nbaP, mlbS];
  const labels: [string, string][] = [
    ["MLB", "players"], ["NFL", "players"], ["WNBA", "players"],
    ["NBA", "players"], ["MLB", "schedule"],
  ];

  const results: SportImportResult[] = [
    ...settled.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : { sport: labels[i][0], type: labels[i][1], synced: 0, errors: 1, message: (r.reason as Error).message }
    ),
    nflS, nbaS, wnbaS,
  ];

  return {
    results,
    totalSynced: results.reduce((s, r) => s + r.synced, 0),
    totalErrors: results.reduce((s, r) => s + r.errors, 0),
  };
}

// ─── Boxscore helpers ─────────────────────────────────────────────────────────

async function upsertGameLogs(rows: any[]): Promise<number> {
  return (await saveImportedBoxScores(rows)).synced;
}

async function recalcAfterImport(logs: any[]): Promise<void> {
  const playerIds = [...new Set(logs.map(r => r.playerId as number))];
  for (const pid of playerIds) await recalcPlayerProps(pid);
  await autoCreatePropLines(playerIds);
}

function parseMins(s: string | undefined): number | null {
  if (!s || s === "--") return null;
  const parts = s.split(":");
  if (parts.length === 2) {
    const m = parseInt(parts[0]);
    const sec = parseInt(parts[1]);
    return isNaN(m) ? null : m + sec / 60;
  }
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

function parseFraction(s: string | undefined): [number | null, number | null] {
  if (!s || s === "--") return [null, null];
  const parts = s.split(/[-\/]/);
  if (parts.length >= 2) {
    const a = parseFloat(parts[0]);
    const b = parseFloat(parts[1]);
    return [isNaN(a) ? null : a, isNaN(b) ? null : b];
  }
  const n = parseFloat(s);
  return [isNaN(n) ? null : n, null];
}

function parseNum(s: string | undefined): number | null {
  if (!s || s === "--") return null;
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

// ─── MLB Boxscores ────────────────────────────────────────────────────────────

export async function importMlbBoxScores(fromDate?: string, gameLimit = 10, gameIds?: number[]): Promise<SportImportResult> {
  let errors = 0;
  try {
    const limit = Math.min(gameLimit, 1000);
    const games = await db.select().from(gamesTable)
      .where(and(
        eq(gamesTable.sport, "MLB"),
        eq(gamesTable.status, "final"),
        fromDate ? gte(gamesTable.date, fromDate) : undefined,
        gameIds?.length ? inArray(gamesTable.id, gameIds) : undefined,
      ))
      .orderBy(desc(gamesTable.date))
      .limit(limit);

    const dbPlayers = await db.select({ id: playersTable.id, externalId: playersTable.externalId })
      .from(playersTable).where(eq(playersTable.sport, "MLB"));
    const playerMap = new Map(dbPlayers.filter(p => p.externalId).map(p => [p.externalId!, p.id]));

    const allLogs: any[] = [];

    for (const game of games) {
      if (!game.externalId) continue;
      const gamePk = game.externalId.replace("mlb-", "");
      try {
        const res = await fetch(`https://statsapi.mlb.com/api/v1/game/${gamePk}/boxscore`, {
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        for (const [side, homeAway] of [["home", "home"], ["away", "away"]] as [string, string][]) {
          const teamData = data.teams?.[side];
          if (!teamData) continue;
          const opponent = side === "home" ? game.awayTeam : game.homeTeam;

          for (const pd of Object.values(teamData.players ?? {}) as any[]) {
            const mlbId = `mlb-${pd.person?.id}`;
            const playerId = playerMap.get(mlbId);
            if (!playerId) continue;
            const bat = pd.stats?.batting ?? {};
            const pit = pd.stats?.pitching ?? {};
            const hasBatting = bat.atBats != null || bat.hits != null;
            const hasPitching = pit.inningsPitched != null;
            if (!hasBatting && !hasPitching) continue;
            allLogs.push({
              playerId, gameId: game.id, gameDate: game.date, opponent, homeAway,
              minutesPlayed: null,
              atBats:              bat.atBats         ?? null,
              hits:                bat.hits            ?? null,
              homeRuns:            bat.homeRuns        ?? null,
              rbi:                 bat.rbi             ?? null,
              strikeoutsAsHitter:  bat.strikeOuts      ?? null,
              walks:               bat.baseOnBalls     ?? null,
              inningsPitched:      pit.inningsPitched ? parseFloat(pit.inningsPitched) : null,
              strikeoutsAsPitcher: pit.strikeOuts      ?? null,
              earnedRuns:          pit.earnedRuns      ?? null,
            });
          }
        }
      } catch { errors++; }
    }

    const result = await saveImportedBoxScores(allLogs);
    let recalculationMessage: string | undefined;
    try {
      await recalcAfterImport(allLogs);
    } catch (error) {
      recalculationMessage = `Prop recalculation failed after the box score was saved: ${error instanceof Error ? error.message : "unknown error"}`;
    }
    const addedStats = result.addedBySport.find(item => item.sport === "MLB");
    return {
      sport: "MLB", type: "boxscores", synced: result.synced, errors: errors + result.rejected,
      addedValues: addedStats?.addedValues ?? 0, addedByStat: addedStats?.addedByStat ?? {},
      message: [result.message, recalculationMessage].filter(Boolean).join(" "),
    };
  } catch (e: any) {
    return {
      sport: "MLB", type: "boxscores", synced: 0, errors: errors + 1,
      addedValues: 0, addedByStat: {}, message: e.message,
    };
  }
}

// ─── NBA Boxscores (cdn.nba.com for CDN-format games; ESPN for ESPN-format games) ─
//
// Two ID formats exist in the games table (matching the schedule sources):
//   nba-{10-digit cdnGameId}  — from cdn.nba.com schedule fallback (format: nba-00*)
//   nba-{espnEventId}         — from ESPN NBA scoreboard primary
// Each format is dispatched to its matching box score endpoint.
// Note: cdn.nba.com liveData box scores may return 403 from Replit production IPs;
// ESPN NBA summary resolves events from the ESPN schedule path.

const NBA_CDN_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
  "Referer":    "https://www.nba.com/",
  "Origin":     "https://www.nba.com",
  "Accept":     "application/json, */*",
};

async function legacyNbaBoxScores(fromDate?: string, gameLimit = 10): Promise<SportImportResult> {
  let errors = 0;
  const limit = Math.min(gameLimit, 1000);
  try {
    const games = await db.select().from(gamesTable)
      .where(and(
        eq(gamesTable.sport, "NBA"),
        eq(gamesTable.isCompleted, true),
        fromDate ? gte(gamesTable.date, fromDate) : undefined,
      ))
      .orderBy(desc(gamesTable.date))
      .limit(limit);

    const dbPlayers = await db.select({ id: playersTable.id, externalId: playersTable.externalId, name: playersTable.name })
      .from(playersTable)
      .where(and(eq(playersTable.sport, "NBA"), eq(playersTable.activeStatus, true)))
      .orderBy(asc(playersTable.id));

    const espnIdMap = new Map<string, number>();
    const nameMap   = new Map<string, number>();
    for (const p of dbPlayers) {
      if (p.externalId) espnIdMap.set(p.externalId, p.id);
      nameMap.set(p.name.toLowerCase().trim(), p.id);
    }

    const allLogs: any[] = [];

    for (const game of games) {
      if (!game.externalId) continue;
      const gameId = game.externalId.replace("nba-", "");

      if (/^00\d{8}$/.test(gameId)) {
        // ── cdn.nba.com liveData box score (CDN schedule format) ─────────────
        try {
          const res = await fetch(
            `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${gameId}.json`,
            { headers: NBA_CDN_HEADERS, signal: AbortSignal.timeout(10_000) }
          );
          if (!res.ok) { errors++; continue; }
          const data = await res.json() as any;

          for (const side of ["homeTeam", "awayTeam"] as const) {
            const team = data.game?.[side];
            if (!team) continue;
            const isHome   = side === "homeTeam";
            const opponent = isHome ? game.awayTeam : game.homeTeam;
            const homeAway = isHome ? "home" : "away";

            for (const player of team.players ?? []) {
              const s = player.statistics ?? {};
              if (!s.minutes || s.minutes === "PT00M00.00S") continue; // DNP

              const espnKey = `espn-nba-${player.personId}`;
              let playerId  = espnIdMap.get(espnKey);
              if (!playerId) playerId = nameMap.get((player.name ?? "").toLowerCase().trim());
              if (!playerId) continue;

              const parseCdnMins = (m: string) => {
                const match = m?.match(/PT(\d+)M([\d.]+)S/);
                return match ? parseInt(match[1]) + parseFloat(match[2]) / 60 : null;
              };

              allLogs.push({
                playerId, gameId: game.id, gameDate: game.date, opponent, homeAway,
                minutesPlayed:     parseCdnMins(s.minutes),
                points:            s.points             ?? null,
                rebounds:          s.reboundsTotal       ?? null,
                assists:           s.assists             ?? null,
                steals:            s.steals              ?? null,
                blocks:            s.blocks              ?? null,
                turnovers:         s.turnovers           ?? null,
                threePointersMade: s.threePointersMade   ?? null,
                fieldGoalsMade:    s.fieldGoalsMade       ?? null,
                fieldGoalAttempts: s.fieldGoalsAttempted  ?? null,
              });
            }
          }
        } catch { errors++; }

      } else if (/^\d+$/.test(gameId)) {
        // ── ESPN summary (ESPN schedule format) ───────────────────────────────
        try {
          const res = await fetch(
            `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${gameId}`,
            { headers: ESPN_HEADERS, signal: AbortSignal.timeout(15_000) }
          );
          if (!res.ok) { errors++; continue; }
          const data = await res.json() as any;

          for (const group of data.boxscore?.players ?? []) {
            const teamAbbr: string = group.team?.abbreviation ?? "";
            const isHome   = teamAbbr === game.homeTeam;
            const homeAway = isHome ? "home" : "away";
            const opponent = isHome ? game.awayTeam : game.homeTeam;

            for (const stat of group.statistics ?? []) {
              const keys: string[] = stat.keys ?? [];
              const idxMap: Record<string, number> = Object.fromEntries(keys.map((k, i) => [k, i]));

              for (const ath of stat.athletes ?? []) {
                const athlete   = ath.athlete;
                const rawStats: string[] = ath.stats ?? [];
                if (!athlete || !rawStats.length) continue;

                const espnKey = `espn-nba-${athlete.id}`;
                let playerId  = espnIdMap.get(espnKey);
                if (!playerId) playerId = nameMap.get((athlete.displayName ?? "").toLowerCase().trim());
                if (!playerId) continue;

                const get = (k: string) => parseNum(rawStats[idxMap[k]]);
                const [fgMade, fgAtt]  = parseFraction(rawStats[idxMap["fieldGoalsMade-fieldGoalsAttempted"]]);
                const [threeMade]      = parseFraction(rawStats[idxMap["threePointFieldGoalsMade-threePointFieldGoalsAttempted"]]);

                allLogs.push({
                  playerId, gameId: game.id, gameDate: game.date, opponent, homeAway,
                  minutesPlayed:     parseMins(rawStats[idxMap["minutes"]]),
                  points:            get("points"),
                  rebounds:          get("rebounds"),
                  assists:           get("assists"),
                  steals:            get("steals"),
                  blocks:            get("blocks"),
                  turnovers:         get("turnovers"),
                  threePointersMade: threeMade,
                  fieldGoalsMade:    fgMade,
                  fieldGoalAttempts: fgAtt,
                });
              }
            }
          }
        } catch { errors++; }
      }
      // else: unknown ID format — skip
    }

    const synced = await upsertGameLogs(allLogs);
    await recalcAfterImport(allLogs);
    return { sport: "NBA", type: "boxscores", synced, errors };
  } catch (e: any) {
    return { sport: "NBA", type: "boxscores", synced: 0, errors: errors + 1, message: e.message };
  }
}

// ─── WNBA Boxscores (stats.wnba.com for wnba-stats-* games; ESPN for wnba-{espnId}) ─
//
// Two ID formats exist in the games table:
//   wnba-stats-{GAME_ID}  — from stats.wnba.com schedule (primary source)
//   wnba-{espnEventId}    — from ESPN WNBA scoreboard fallback
// Each format is dispatched to its matching box score endpoint.

async function legacyWnbaBoxScores(fromDate?: string, gameLimit = 10): Promise<SportImportResult> {
  let errors = 0;
  const limit = Math.min(gameLimit, 1000);
  try {
    const games = await db.select().from(gamesTable)
      .where(and(
        eq(gamesTable.sport, "WNBA"),
        eq(gamesTable.isCompleted, true),
        fromDate ? gte(gamesTable.date, fromDate) : undefined,
      ))
      .orderBy(desc(gamesTable.date))
      .limit(limit);

    const dbPlayers = await db.select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable)
      .where(and(eq(playersTable.sport, "WNBA"), eq(playersTable.activeStatus, true)))
      .orderBy(asc(playersTable.id));
    const nameMap = new Map(dbPlayers.map(p => [p.name.toLowerCase().trim(), p.id]));

    const allLogs: any[] = [];

    for (const game of games) {
      if (!game.externalId) continue;
      const suffix = game.externalId.replace("wnba-", "");

      if (suffix.startsWith("stats-")) {
        // ── stats.wnba.com box score ─────────────────────────────────────────
        const gameId = suffix.replace("stats-", "");
        try {
          const res = await fetch(
            `https://stats.wnba.com/stats/boxscoretraditionalv3?GameID=${gameId}&StartPeriod=1&EndPeriod=10&StartRange=0&EndRange=0&RangeType=0`,
            { headers: WNBA_HEADERS, signal: AbortSignal.timeout(15_000) }
          );
          if (!res.ok) { errors++; continue; }
          const data = await res.json() as any;
          const boxscore = data?.boxScoreTraditional ?? data?.game;
          if (!boxscore) continue;

          for (const side of ["homeTeam", "awayTeam"] as const) {
            const team = boxscore[side];
            if (!team) continue;
            const isHome   = side === "homeTeam";
            const opponent = isHome ? game.awayTeam : game.homeTeam;
            const homeAway = isHome ? "home" : "away";

            for (const player of team.players ?? []) {
              const s = player.statistics ?? {};
              const playerId = nameMap.get((player.name ?? player.nameI ?? "").toLowerCase().trim());
              if (!playerId) continue;
              allLogs.push({
                playerId, gameId: game.id, gameDate: game.date, opponent, homeAway,
                minutesPlayed:     typeof s.minutes === "string"
                  ? (() => { const m = s.minutes.match(/PT(\d+)M([\d.]+)S/); return m ? parseInt(m[1]) + parseFloat(m[2]) / 60 : null; })()
                  : (parseNum(s.minutes) ?? null),
                points:            s.points            ?? null,
                rebounds:          (s.reboundsTotal ?? s.rebounds) ?? null,
                assists:           s.assists            ?? null,
                steals:            s.steals             ?? null,
                blocks:            s.blocks             ?? null,
                turnovers:         s.turnovers          ?? null,
                threePointersMade: s.threePointersMade  ?? null,
                fieldGoalsMade:    s.fieldGoalsMade     ?? null,
                fieldGoalAttempts: s.fieldGoalsAttempted ?? null,
              });
            }
          }
        } catch { errors++; }

      } else if (/^\d+$/.test(suffix)) {
        // ── ESPN WNBA summary (fallback schedule games with numeric IDs) ─────
        try {
          const res = await fetch(
            `https://site.api.espn.com/apis/site/v2/sports/basketball/wnba/summary?event=${suffix}`,
            { headers: ESPN_HEADERS, signal: AbortSignal.timeout(15_000) }
          );
          if (!res.ok) { errors++; continue; }
          const data = await res.json() as any;

          for (const group of data.boxscore?.players ?? []) {
            const teamAbbr: string = group.team?.abbreviation ?? "";
            const isHome   = teamAbbr === game.homeTeam;
            const homeAway = isHome ? "home" : "away";
            const opponent = isHome ? game.awayTeam : game.homeTeam;

            for (const stat of group.statistics ?? []) {
              const keys: string[] = stat.keys ?? [];
              const idxMap: Record<string, number> = Object.fromEntries(keys.map((k, i) => [k, i]));

              for (const ath of stat.athletes ?? []) {
                const athlete   = ath.athlete;
                const rawStats: string[] = ath.stats ?? [];
                if (!athlete || !rawStats.length) continue;

                const playerId = nameMap.get((athlete.displayName ?? "").toLowerCase().trim());
                if (!playerId) continue;

                const get = (k: string) => parseNum(rawStats[idxMap[k]]);
                const [fgMade, fgAtt]  = parseFraction(rawStats[idxMap["fieldGoalsMade-fieldGoalsAttempted"]]);
                const [threeMade]      = parseFraction(rawStats[idxMap["threePointFieldGoalsMade-threePointFieldGoalsAttempted"]]);

                allLogs.push({
                  playerId, gameId: game.id, gameDate: game.date, opponent, homeAway,
                  minutesPlayed:     parseMins(rawStats[idxMap["minutes"]]),
                  points:            get("points"),
                  rebounds:          get("rebounds"),
                  assists:           get("assists"),
                  steals:            get("steals"),
                  blocks:            get("blocks"),
                  turnovers:         get("turnovers"),
                  threePointersMade: threeMade,
                  fieldGoalsMade:    fgMade,
                  fieldGoalAttempts: fgAtt,
                });
              }
            }
          }
        } catch { errors++; }
      }
      // else: unknown format — skip
    }

    const synced = await upsertGameLogs(allLogs);
    await recalcAfterImport(allLogs);
    return { sport: "WNBA", type: "boxscores", synced, errors };
  } catch (e: any) {
    return { sport: "WNBA", type: "boxscores", synced: 0, errors: errors + 1, message: e.message };
  }
}

// ─── NFL Boxscores (ESPN summary) ─────────────────────────────────────────────

export async function importNflBoxScores(fromDate?: string, gameLimit = 10, gameIds?: number[]): Promise<SportImportResult> {
  let errors = 0;
  const limit = Math.min(gameLimit, 1000);
  try {
    const games = await db.select().from(gamesTable)
      .where(and(
        eq(gamesTable.sport, "NFL"),
        eq(gamesTable.status, "final"),
        fromDate ? gte(gamesTable.date, fromDate) : undefined,
        gameIds?.length ? inArray(gamesTable.id, gameIds) : undefined,
      ))
      .orderBy(desc(gamesTable.date))
      .limit(limit);

    // Only active players; order ASC so the highest id overwrites duplicates in the map.
    const dbPlayers = await db.select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable)
      .where(and(eq(playersTable.sport, "NFL"), eq(playersTable.activeStatus, true)))
      .orderBy(asc(playersTable.id));
    const nameMap = new Map(dbPlayers.map(p => [p.name.toLowerCase().trim(), p.id]));

    const allLogs: any[] = [];

    for (const game of games) {
      if (!game.externalId) continue;
      // Only attempt ESPN fetch for games with ESPN-format IDs (pure numeric after "nfl-").
      // TheSportsDB IDs produce "tsdb-{id}" after stripping, which ESPN won't recognise.
      const eventId = game.externalId.replace("nfl-", "");
      if (!/^\d+$/.test(eventId)) continue;
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${eventId}`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(15_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        const playerStats = new Map<number, any>();

        for (const group of data.boxscore?.players ?? []) {
          const teamAbbr: string = group.team?.abbreviation ?? "";
          const isHome = teamAbbr === game.homeTeam;
          const homeAway = isHome ? "home" : "away";
          const opponent = isHome ? game.awayTeam : game.homeTeam;

          for (const stat of group.statistics ?? []) {
            const keys: string[] = stat.keys ?? [];
            const idxMap: Record<string, number> = Object.fromEntries(keys.map((k, i) => [k, i]));

            // ESPN NFL summary returns null type.abbreviation — detect stat group by key presence
            const isPassing   = "passingYards" in idxMap;
            const isRushing   = "rushingYards" in idxMap;
            const isReceiving = "receivingYards" in idxMap;
            if (!isPassing && !isRushing && !isReceiving) continue;

            for (const ath of stat.athletes ?? []) {
              const athlete = ath.athlete;
              const rawStats: string[] = ath.stats ?? [];
              if (!athlete || !rawStats.length) continue;

              const playerId = nameMap.get((athlete.displayName ?? "").toLowerCase().trim());
              if (!playerId) continue;

              if (!playerStats.has(playerId)) {
                playerStats.set(playerId, { playerId, gameId: game.id, gameDate: game.date, opponent, homeAway });
              }
              const row = playerStats.get(playerId)!;
              const get = (k: string) => parseNum(rawStats[idxMap[k]]);

              if (isPassing) {
                row.passingYards        = get("passingYards");
                row.passingTouchdowns   = get("passingTouchdowns");
                row.interceptions       = get("interceptions");
              } else if (isRushing) {
                row.rushingYards        = get("rushingYards");
                row.rushingTouchdowns   = get("rushingTouchdowns");
              } else if (isReceiving) {
                row.receivingYards      = get("receivingYards");
                row.receivingTouchdowns = get("receivingTouchdowns");
                row.receptions          = get("receptions");
              }
            }
          }
        }

        allLogs.push(...playerStats.values());
      } catch { errors++; }
    }

    const result = await saveImportedBoxScores(allLogs);
    let recalculationMessage: string | undefined;
    try {
      await recalcAfterImport(allLogs);
    } catch (error) {
      recalculationMessage = `Prop recalculation failed after the box score was saved: ${error instanceof Error ? error.message : "unknown error"}`;
    }
    const addedStats = result.addedBySport.find(item => item.sport === "NFL");
    return {
      sport: "NFL", type: "boxscores", synced: result.synced, errors: errors + result.rejected,
      addedValues: addedStats?.addedValues ?? 0, addedByStat: addedStats?.addedByStat ?? {},
      message: [result.message, recalculationMessage].filter(Boolean).join(" "),
    };
  } catch (e: any) {
    return {
      sport: "NFL", type: "boxscores", synced: 0, errors: errors + 1,
      addedValues: 0, addedByStat: {}, message: e.message,
    };
  }
}
