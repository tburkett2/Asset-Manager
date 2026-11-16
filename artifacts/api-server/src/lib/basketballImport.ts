import { db, gamesTable, playersTable } from "@workspace/db";
import { and, eq, gte, desc, inArray } from "drizzle-orm";
import { basketballStats, espnBasketballStats, playerResolver, teamSide, numeric } from "./boxScoreQuality";
import { saveImportedBoxScores } from "./boxScoreStore";
import { recalcPlayerProps, autoCreatePropLines } from "./recalc";
import { fullTeamName } from "./teamNames";

export async function importBasketballBoxScores(
  sport: "NBA" | "WNBA",
  fromDate?: string,
  limit = 10,
  gameIds?: number[],
) {
  const games = await db.select().from(gamesTable).where(and(eq(gamesTable.sport, sport),
    eq(gamesTable.status, "final"),
    fromDate ? gte(gamesTable.date, fromDate) : undefined,
    gameIds?.length ? inArray(gamesTable.id, gameIds) : undefined))
    .orderBy(desc(gamesTable.date)).limit(Math.max(1, Math.min(limit, 1000)));
  const players = await db.select().from(playersTable).where(eq(playersTable.sport, sport));
  const resolve = playerResolver(players, sport);
  const rejected = new Map<number, string>();
  const rows: any[] = [];
  const minutes = (value: unknown) => {
    const s = String(value ?? "");
    const iso = s.match(/PT(\d+)M([\d.]+)S/);
    if (iso) return Number(iso[1]) + Number(iso[2]) / 60;
    if (s.includes(":")) { const [m, sec] = s.split(":").map(Number); return m + sec / 60; }
    return numeric(value);
  };
  for (const game of games) {
    try {
      const id = game.externalId?.replace(/^(nba|wnba)-/, "") ?? "";
      let official = sport === "NBA" ? /^00\d{8}$/.test(id) : id.startsWith("stats-");
      if (!official && !/^\d+$/.test(id)) throw new Error("Missing supported game ID; refresh the schedule");
      const url = official
        ? sport === "NBA" ? `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${id}.json`
          : `https://stats.wnba.com/stats/boxscoretraditionalv3?GameID=${id.replace("stats-", "")}&StartPeriod=1&EndPeriod=10&StartRange=0&EndRange=0&RangeType=0`
        : `https://site.api.espn.com/apis/site/v2/sports/basketball/${sport.toLowerCase()}/summary?event=${id}`;
      const request = (url: string) => fetch(url, { signal: AbortSignal.timeout(15000),
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json", Referer: `https://www.${sport.toLowerCase()}.com/` } });
      let response = await request(url).catch(() => null);
      // ESPN and NBA IDs are unrelated: resolve the exact matchup before using a fallback.
      if ((!response || !response.ok) && sport === "NBA" && !official) {
        const schedule = await request("https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json");
        if (!schedule.ok) throw new Error(`ESPN unavailable; NBA schedule returned HTTP ${schedule.status}`);
        const calendar = await schedule.json() as any;
        const matches = (calendar.leagueSchedule?.gameDates ?? []).flatMap((d: any) => d.games ?? []).filter((g: any) =>
          String(g.gameDateTimeUTC ?? "").slice(0, 10) === game.date &&
          fullTeamName("NBA", g.homeTeam?.teamTricode ?? "") === fullTeamName("NBA", game.homeTeam) &&
          fullTeamName("NBA", g.awayTeam?.teamTricode ?? "") === fullTeamName("NBA", game.awayTeam));
        if (matches.length !== 1) throw new Error("ESPN unavailable; no unique NBA official matchup found");
        response = await request(`https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${matches[0].gameId}.json`);
        official = true;
      }
      // Official feeds can reject datacenter requests. Resolve an ESPN event by
      // date and both teams rather than treating the official ID as an ESPN ID.
      if ((!response || !response.ok) && official) {
        const day = new Date(`${game.date}T12:00:00Z`);
        const first = new Date(day.getTime() - 86400000).toISOString().slice(0, 10).replaceAll("-", "");
        const last = new Date(day.getTime() + 86400000).toISOString().slice(0, 10).replaceAll("-", "");
        const schedule = await request(`https://site.api.espn.com/apis/site/v2/sports/basketball/${sport.toLowerCase()}/scoreboard?dates=${first}-${last}&limit=100`);
        if (!schedule.ok) throw new Error(`Official feed unavailable; ESPN returned HTTP ${schedule.status}`);
        const calendar = await schedule.json() as any;
        const matches = (calendar.events ?? []).filter((event: any) => {
          const competitors = event.competitions?.[0]?.competitors ?? [];
          const home = competitors.find((c: any) => c.homeAway === "home")?.team;
          const away = competitors.find((c: any) => c.homeAway === "away")?.team;
          return String(event.date ?? "").slice(0, 10) === game.date &&
            fullTeamName(sport, home?.displayName ?? "") === fullTeamName(sport, game.homeTeam) &&
            fullTeamName(sport, away?.displayName ?? "") === fullTeamName(sport, game.awayTeam);
        });
        if (matches.length !== 1) throw new Error("Official feed unavailable; no unique ESPN matchup found");
        response = await request(`https://site.api.espn.com/apis/site/v2/sports/basketball/${sport.toLowerCase()}/summary?event=${matches[0].id}`);
        official = false;
      }
      if (!response) throw new Error("Provider timed out; no records replaced");
      if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}; no records replaced`);
      const data = await response.json() as any;
      const logs: any[] = [];
      const add = (name: string, providerId: string, side: string, stats: any) => {
        const playerId = resolve(name, providerId, side === "home" ? game.homeTeam : game.awayTeam);
        if (!playerId) throw new Error(`Unmatched or ambiguous player: ${name}; refresh the roster`);
        logs.push({ playerId, gameId: game.id, gameDate: game.date, homeAway: side,
          _source: official ? sport === "NBA" ? "NBA official CDN" : "WNBA official stats" : "ESPN",
          opponent: side === "home" ? game.awayTeam : game.homeTeam, ...stats });
      };
      if (official) {
        const box = data.game ?? data.boxScoreTraditional;
        if (!box?.homeTeam?.players || !box?.awayTeam?.players) throw new Error("Provider omitted a team");
        if (sport === "NBA" && Number(box.gameStatus) !== 3) throw new Error("Provider game is not final");
        for (const side of ["home", "away"]) {
          const team = box[`${side}Team`];
          const providerTeam = team.teamTricode ?? team.teamName;
          if (providerTeam && teamSide(sport, providerTeam, game.homeTeam, game.awayTeam) !== side) throw new Error("Provider home/away teams do not match");
          for (const p of team.players) {
            const s = p.statistics ?? {};
            if (!minutes(s.minutes)) continue;
            add(p.name ?? [p.firstName, p.familyName].filter(Boolean).join(" "), `${sport.toLowerCase()}-${p.personId}`, side, {
              ...basketballStats(s), minutesPlayed: minutes(s.minutes), points: numeric(s.points),
              rebounds: numeric(s.reboundsTotal ?? s.rebounds), assists: numeric(s.assists),
              steals: numeric(s.steals), blocks: numeric(s.blocks), turnovers: numeric(s.turnovers),
              threePointersMade: numeric(s.threePointersMade), fieldGoalsMade: numeric(s.fieldGoalsMade),
              fieldGoalAttempts: numeric(s.fieldGoalsAttempted),
            });
          }
        }
      } else {
        if (!data.header?.competitions?.[0]?.status?.type?.completed) throw new Error("Provider game is not final");
        if (!data.boxscore?.players?.length) throw new Error("Provider returned no player box scores");
        for (const team of data.boxscore.players) {
          const side = teamSide(sport, team.team?.displayName ?? team.team?.abbreviation ?? "", game.homeTeam, game.awayTeam);
          for (const group of team.statistics ?? []) {
            const keys: string[] = group.keys ?? [];
            for (const p of group.athletes ?? []) {
              if (p.didNotPlay || !p.stats?.length) continue;
              const get = (k: string) => p.stats[keys.indexOf(k)];
              const fg = String(get("fieldGoalsMade-fieldGoalsAttempted") ?? "").split("-");
              const three = String(get("threePointFieldGoalsMade-threePointFieldGoalsAttempted") ?? "").split("-");
              add(p.athlete?.displayName ?? "", `espn-${sport.toLowerCase()}-${p.athlete?.id}`, side, {
                ...espnBasketballStats(keys, p.stats), minutesPlayed: minutes(get("minutes")),
                points: numeric(get("points")), rebounds: numeric(get("rebounds")), assists: numeric(get("assists")),
                steals: numeric(get("steals")), blocks: numeric(get("blocks")), turnovers: numeric(get("turnovers")),
                fieldGoalsMade: numeric(fg[0]), fieldGoalAttempts: numeric(fg[1]), threePointersMade: numeric(three[0]),
              });
            }
          }
        }
      }
      rows.push(...logs);
    } catch (e) {
      rejected.set(game.id, e instanceof Error ? e.message : "Provider failed");
    }
  }
  const result = await saveImportedBoxScores(rows, rejected);
  const playerIds = [...new Set(rows.filter(r => !rejected.has(r.gameId)).map(r => r.playerId as number))];
  let recalculationMessage: string | undefined;
  try {
    for (const id of playerIds) await recalcPlayerProps(id);
    if (playerIds.length) await autoCreatePropLines(playerIds);
  } catch (error) {
    recalculationMessage = `Prop recalculation failed after the box score was saved: ${error instanceof Error ? error.message : "unknown error"}`;
  }
  const addedStats = result.addedBySport.find(item => item.sport === sport);
  return {
    sport, type: "boxscores", synced: result.synced, errors: result.rejected,
    addedValues: addedStats?.addedValues ?? 0, addedByStat: addedStats?.addedByStat ?? {},
    message: [result.message, recalculationMessage].filter(Boolean).join(" "),
  };
}
