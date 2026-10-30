import { Router, type IRouter } from "express";
import { eq, and, or, ilike, desc, asc, sql } from "drizzle-orm";
import { db, gamesTable, playersTable, playerGameLogsTable } from "@workspace/db";
import { fullTeamName, teamFilter, leagueTeams } from "../lib/teamNames";
import { resolveSeason, countsInStandings } from "../lib/seasons";
import { GetSeasonTeamDetailParams } from "@workspace/api-zod";

const router: IRouter = Router();

router.get(["/teams/:sport/:abbr", "/teams/:sport/:abbr/seasons/:season"], async (req, res): Promise<void> => {
  const parsed = GetSeasonTeamDetailParams.safeParse({ ...req.params, season: req.params["season"] ?? "current" });
  if (!parsed.success) { res.status(400).json({ error: "Invalid team or season" }); return; }
  const sport = (req.params["sport"] as string).toUpperCase();
  if (!leagueTeams(sport).length) { res.status(400).json({ error: "Unsupported sport" }); return; }
  const abbr = fullTeamName(sport, req.params["abbr"] as string);
  let season;
  try { season = resolveSeason(sport, req.params["season"] as string | undefined); }
  catch (error) { res.status(error instanceof RangeError ? 400 : 503).json({ error: (error as Error).message }); return; }

  const teamGames = await db
    .select()
    .from(gamesTable)
    .where(
      and(
        eq(gamesTable.sport, sport),
        or(teamFilter(gamesTable.homeTeam, gamesTable.sport, abbr), teamFilter(gamesTable.awayTeam, gamesTable.sport, abbr)),
      )
    )
    .orderBy(asc(gamesTable.date));

  const actualTeams = new Set(leagueTeams(sport));
  const completedGames = teamGames.filter((g) => countsInStandings(g, season, sport) &&
    actualTeams.has(fullTeamName(sport, g.homeTeam)) && actualTeams.has(fullTeamName(sport, g.awayTeam)));
  const upcomingGames = teamGames.filter((g) => g.status === "scheduled" &&
    g.season === season.year && g.phase === "regular" &&
    g.date >= season.today && g.date >= season.start && g.date < season.end).slice(0, 10);
  const recentGames = [...completedGames].reverse().slice(0, 10);

  let wins = 0, losses = 0;
  for (const g of completedGames) {
    if (g.homeScore === null || g.awayScore === null) continue;
    const isHome = fullTeamName(sport, g.homeTeam) === abbr;
    const teamScore = isHome ? g.homeScore : g.awayScore;
    const oppScore = isHome ? g.awayScore : g.homeScore;
    if (teamScore > oppScore) wins++;
    else if (teamScore < oppScore) losses++;
  }

  const roster = await db
    .select()
    .from(playersTable)
    .where(and(eq(playersTable.sport, sport), teamFilter(playersTable.team, playersTable.sport, abbr)))
    .orderBy(playersTable.name);

  const playerIds = roster.map((p) => p.id);

  type TopEntry = { playerId: number; playerName: string; team: string; imageUrl: string | null; statType: string; value: number; gamesPlayed: number };

  let topPerformers: TopEntry[] = [];
  if (playerIds.length > 0) {
    const logs = await db
      .select({
        playerId: playerGameLogsTable.playerId,
        playerName: playersTable.name,
        team: playersTable.team,
        imageUrl: playersTable.imageUrl,
        points: sql<number>`AVG(${playerGameLogsTable.points})`,
        rebounds: sql<number>`AVG(${playerGameLogsTable.rebounds})`,
        assists: sql<number>`AVG(${playerGameLogsTable.assists})`,
        passingYards: sql<number>`AVG(${playerGameLogsTable.passingYards})`,
        rushingYards: sql<number>`AVG(${playerGameLogsTable.rushingYards})`,
        receivingYards: sql<number>`AVG(${playerGameLogsTable.receivingYards})`,
        hits: sql<number>`AVG(${playerGameLogsTable.hits})`,
        homeRuns: sql<number>`AVG(${playerGameLogsTable.homeRuns})`,
        strikeoutsAsPitcher: sql<number>`AVG(${playerGameLogsTable.strikeoutsAsPitcher})`,
        gamesPlayed: sql<number>`COUNT(*)`,
      })
      .from(playerGameLogsTable)
      .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
      .where(sql`${playerGameLogsTable.playerId} = ANY(ARRAY[${sql.raw(playerIds.join(","))}]::int[])`)
      .groupBy(playerGameLogsTable.playerId, playersTable.name, playersTable.team, playersTable.imageUrl);

    const statKeys: { key: keyof typeof logs[0]; label: string }[] = [
      { key: "points", label: "Points" },
      { key: "rebounds", label: "Rebounds" },
      { key: "assists", label: "Assists" },
      { key: "passingYards", label: "Pass Yds" },
      { key: "rushingYards", label: "Rush Yds" },
      { key: "receivingYards", label: "Rec Yds" },
      { key: "hits", label: "Hits" },
      { key: "homeRuns", label: "HRs" },
      { key: "strikeoutsAsPitcher", label: "Ks" },
    ];

    for (const { key, label } of statKeys) {
      const sorted = logs
        .filter((l) => l[key] !== null && Number(l[key]) > 0)
        .sort((a, b) => Number(b[key]) - Number(a[key]))
        .slice(0, 3);
      for (const row of sorted) {
        topPerformers.push({
          playerId: row.playerId,
          playerName: row.playerName,
          team: row.team,
          imageUrl: row.imageUrl,
          statType: label,
          value: parseFloat(Number(row[key]).toFixed(1)),
          gamesPlayed: Number(row.gamesPlayed),
        });
      }
    }
  }

  const leagueLogs = await db
    .select({
      playerId: playerGameLogsTable.playerId,
      playerName: playersTable.name,
      team: playersTable.team,
      imageUrl: playersTable.imageUrl,
      points: sql<number>`AVG(${playerGameLogsTable.points})`,
      rebounds: sql<number>`AVG(${playerGameLogsTable.rebounds})`,
      assists: sql<number>`AVG(${playerGameLogsTable.assists})`,
      passingYards: sql<number>`AVG(${playerGameLogsTable.passingYards})`,
      rushingYards: sql<number>`AVG(${playerGameLogsTable.rushingYards})`,
      receivingYards: sql<number>`AVG(${playerGameLogsTable.receivingYards})`,
      hits: sql<number>`AVG(${playerGameLogsTable.hits})`,
      homeRuns: sql<number>`AVG(${playerGameLogsTable.homeRuns})`,
      strikeoutsAsPitcher: sql<number>`AVG(${playerGameLogsTable.strikeoutsAsPitcher})`,
      gamesPlayed: sql<number>`COUNT(*)`,
    })
    .from(playerGameLogsTable)
    .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
    .where(eq(playersTable.sport, sport))
    .groupBy(playerGameLogsTable.playerId, playersTable.name, playersTable.team, playersTable.imageUrl)
    .orderBy(desc(sql`AVG(${playerGameLogsTable.points})`))
    .limit(50);

  type LeagueStatKey = "points" | "rebounds" | "assists" | "passingYards" | "rushingYards" | "receivingYards" | "hits" | "homeRuns" | "strikeoutsAsPitcher";
  const leagueStatKeys: { key: LeagueStatKey; label: string }[] = [
    { key: "points", label: "Points" },
    { key: "rebounds", label: "Rebounds" },
    { key: "assists", label: "Assists" },
    { key: "passingYards", label: "Pass Yds" },
    { key: "rushingYards", label: "Rush Yds" },
    { key: "receivingYards", label: "Rec Yds" },
    { key: "hits", label: "Hits" },
    { key: "homeRuns", label: "HRs" },
    { key: "strikeoutsAsPitcher", label: "Ks" },
  ];

  const leagueTopPerformers: TopEntry[] = [];
  for (const { key, label } of leagueStatKeys) {
    const sorted = leagueLogs
      .filter((l) => l[key] !== null && Number(l[key]) > 0)
      .sort((a, b) => Number(b[key]) - Number(a[key]))
      .slice(0, 5);
    for (const row of sorted) {
      leagueTopPerformers.push({
        playerId: row.playerId,
        playerName: row.playerName,
        team: row.team,
        imageUrl: row.imageUrl,
        statType: label,
        value: parseFloat(Number(row[key]).toFixed(1)),
        gamesPlayed: Number(row.gamesPlayed),
      });
    }
  }

  const injuredPlayers = roster.filter(
    (p) => p.injuryStatus && p.injuryStatus !== "active",
  );

  res.json({
    team: abbr,
    sport,
    record: { wins, losses, gamesPlayed: completedGames.length },
    upcomingGames,
    recentGames,
    roster,
    topPerformers,
    leagueTopPerformers,
    injuredPlayers,
  });
});

export default router;
