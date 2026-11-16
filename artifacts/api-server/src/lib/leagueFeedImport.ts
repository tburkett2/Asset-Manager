import type { SportImportResult } from "./dataImport";
import { LEAGUE_FEEDS, feedCompetitions, importDates, parseFeedGame, parseFeedPlayer, type FeedLeague } from "./leagueFeedParsing";
import { saveLeagueFeedRows } from "./leagueFeedStore";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/";
async function getFeed(sport: FeedLeague, path: string): Promise<any> {
  const response = await fetch(`${BASE}${LEAGUE_FEEDS[sport].path}/${path}`, {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`ESPN HTTP ${response.status}; the provider may block hosted servers`);
  try {
    const data = await response.json();
    if (!data || typeof data !== "object") throw new Error("Invalid JSON object");
    return data;
  }
  catch { throw new Error("ESPN returned non-JSON data; possible provider block"); }
}
const running = new Set<string>();
const errorMessage = (e: unknown) => e instanceof Error ? e.message : "Import failed";

export async function importLeagueFeed(
  sport: FeedLeague, type: "players" | "schedule", fromDate?: string,
  save = saveLeagueFeedRows,
): Promise<SportImportResult> {
  const result: SportImportResult = { sport, type, synced: 0, errors: 0 };
  if (type === "players" && !LEAGUE_FEEDS[sport].roster)
    return { ...result, errors: 1, message: "Current baseball/softball rosters are not verified. ESPN returns mixed historical players. Use manual management or CSV." };
  const key = `${sport}:${type}`;
  if (running.has(key)) return { ...result, errors: 1, message: "An import for this league and type is already running." };
  running.add(key);
  const notes: string[] = [];
  const games: NonNullable<ReturnType<typeof parseFeedGame>>[] = [];
  const players: NonNullable<ReturnType<typeof parseFeedPlayer>>[] = [];
  try {
    const dates = importDates(fromDate);
    const tennis = !!LEAGUE_FEEDS[sport].singles;
    if (type === "schedule" || tennis) {
      for (const date of dates) {
        try {
          const groups = ["NCAAM", "NCAAW"].includes(sport) ? "&groups=50" : "";
          const data = await getFeed(sport, `scoreboard?dates=${date.replaceAll("-", "")}&limit=1000${groups}`);
          for (const { event, competition } of feedCompetitions(sport, data)) {
            const row = parseFeedGame(sport, event, competition);
            if (!row) { result.errors++; continue; }
            // Tennis responses contain the whole tournament, not just the requested day.
            if (row.date < dates[0] || row.date > dates[6]) continue;
            if (type === "schedule") games.push(row);
            if (tennis) for (const c of competition.competitors ?? []) {
              const player = parseFeedPlayer(sport, c.athlete, c.athlete?.flag?.alt ?? "Independent", c.id);
              if (player) players.push(player);
            }
          }
        } catch (e) {
          result.errors++; notes.push(`${date}: ${errorMessage(e)}`);
          // Do not hammer a blocked provider.
          break;
        }
      }
      notes.push(`Requested ${dates[0]} through ${dates[6]} (7 days); ESPN coverage is partial, not a full season.`);
      if (tennis) notes.push("Singles only; participants from this window, not a complete tour roster. Match scores and rankings are not imported.");
    } else {
      const directory = await getFeed(sport, "teams?limit=1000");
      const teams = directory.sports?.[0]?.leagues?.[0]?.teams;
      if (!Array.isArray(teams) || !teams.length) throw new Error("ESPN returned no team directory");
      const deadline = Date.now() + 90000;
      // Small concurrency limit; partial failure never deactivates or deletes players.
      for (let offset = 0; offset < teams.length; offset += 5) {
        if (Date.now() > deadline) { result.errors++; notes.push(`Time limit: ${teams.length - offset} teams not requested. This run is incomplete.`); break; }
        const batch = await Promise.all(teams.slice(offset, offset + 5).map(async ({ team }: any) => {
          try {
            if (!team?.id || !team.displayName) throw new Error("Invalid team entry");
            const data = await getFeed(sport, `teams/${encodeURIComponent(team.id)}/roster`);
            if (!Array.isArray(data.athletes) || !data.athletes.length) throw new Error("No current roster available");
            for (const athlete of data.athletes) {
              const row = parseFeedPlayer(sport, athlete, team.displayName);
              if (row) players.push(row);
            }
            return true;
          } catch (e) {
            result.errors++;
            if (notes.length < 12) notes.push(`${team?.displayName ?? "Team"}: ${errorMessage(e)}`);
            return false;
          }
        }));
        if (batch.every(ok => !ok)) { notes.push("Stopped after a fully failed roster batch; remaining teams were not requested."); break; }
      }
      notes.push("ESPN current college basketball rosters; only returned teams and athletes are imported.");
    }
    const saved = await save(games, players);
    result.synced = saved.synced;
    if (!games.length && !players.length) notes.push("No records available in the requested coverage. Existing records were not changed.");
    notes.push(`${saved.protectedRows} existing/manual rows protected; ${saved.conflicts} identity or same-day matchup conflicts skipped. No deletions or automatic identity claims.`);
    notes.push("ESPN may block production servers. Standings remain unavailable until official season calendars are verified.");
  } catch (e) { result.errors++; notes.push(errorMessage(e)); }
  finally { running.delete(key); }
  return { ...result, message: notes.join("\n") };
}
