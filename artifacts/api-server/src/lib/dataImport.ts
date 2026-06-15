import { db, playersTable, gamesTable } from "@workspace/db";
import { sql } from "drizzle-orm";

export interface SportImportResult {
  sport: string;
  type: string;
  synced: number;
  errors: number;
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

async function upsertGames(rows: any[]): Promise<number> {
  if (!rows.length) return 0;
  const BATCH = 100;
  let count = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    await db.insert(gamesTable).values(batch).onConflictDoUpdate({
      target: gamesTable.externalId,
      set: {
        status:      sql`excluded.status`,
        homeScore:   sql`excluded.home_score`,
        awayScore:   sql`excluded.away_score`,
        isCompleted: sql`excluded.is_completed`,
        venue:       sql`excluded.venue`,
        startTime:   sql`excluded.start_time`,
      },
    });
    count += batch.length;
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

export async function importNflSchedule(fromDate?: string): Promise<SportImportResult> {
  let errors = 0;
  const rows: any[] = [];
  try {
    const year = new Date().getFullYear();
    // Fetch all 18 regular-season weeks
    for (let week = 1; week <= 18; week++) {
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&week=${week}&dates=${year}`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        for (const event of data.events ?? []) {
          const comp = event.competitions?.[0];
          if (!comp) continue;
          const home = comp.competitors?.find((t: any) => t.homeAway === "home");
          const away = comp.competitors?.find((t: any) => t.homeAway === "away");
          const statusName = event.status?.type?.name ?? "STATUS_SCHEDULED";
          rows.push({
            externalId:  `nfl-${event.id}`,
            sport:       "NFL",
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

    const filtered = fromDate ? rows.filter((r) => r.date >= fromDate) : rows;
    const synced = await upsertGames(filtered);
    return { sport: "NFL", type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: "NFL", type: "schedule", synced: 0, errors: errors + 1, message: e.message };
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
        team:         p.team as string,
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

// ─── ESPN scoreboard schedule helper (NBA + WNBA) ─────────────────────────────

async function importEspnSchedule(
  espnSport: string,
  espnLeague: string,
  dbSport: string,
  fromDate?: string
): Promise<SportImportResult> {
  let errors = 0;
  const rows: any[] = [];
  const seen = new Set<string>();

  try {
    const today = new Date();
    let datesToFetch: string[];

    if (fromDate) {
      // Sample every 3 days from fromDate up to 180 days ahead
      const start = new Date(fromDate);
      const end = new Date(start); end.setDate(start.getDate() + 180);
      datesToFetch = [];
      const cur = new Date(start);
      while (cur <= end) {
        datesToFetch.push(espnDateStr(cur));
        cur.setDate(cur.getDate() + 3);
      }
    } else {
      // Default: sample every ~2 weeks from 30 days ago to 120 days ahead
      const offsets = [-30, -15, 0, 15, 30, 45, 60, 75, 90, 105, 120];
      datesToFetch = offsets.map(o => {
        const d = new Date(today); d.setDate(today.getDate() + o);
        return espnDateStr(d);
      });
    }

    for (const dateStr of datesToFetch) {
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/${espnLeague}/scoreboard?dates=${dateStr}&limit=50`,
          { headers: ESPN_HEADERS, signal: AbortSignal.timeout(10_000) }
        );
        if (!res.ok) { errors++; continue; }
        const data = await res.json() as any;

        for (const event of data.events ?? []) {
          const externalId = `${dbSport.toLowerCase()}-${event.id}`;
          if (seen.has(externalId)) continue;
          seen.add(externalId);

          const comp = event.competitions?.[0];
          if (!comp) continue;
          const home = comp.competitors?.find((t: any) => t.homeAway === "home");
          const away = comp.competitors?.find((t: any) => t.homeAway === "away");
          const statusName = event.status?.type?.name ?? "STATUS_SCHEDULED";

          rows.push({
            externalId,
            sport:       dbSport,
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
    return { sport: dbSport, type: "schedule", synced, errors };
  } catch (e: any) {
    return { sport: dbSport, type: "schedule", synced: 0, errors: errors + 1, message: e.message };
  }
}

export async function importNbaSchedule(fromDate?: string): Promise<SportImportResult> {
  return importEspnSchedule("basketball", "nba", "NBA", fromDate);
}

export async function importWnbaSchedule(fromDate?: string): Promise<SportImportResult> {
  return importEspnSchedule("basketball", "wnba", "WNBA", fromDate);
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
