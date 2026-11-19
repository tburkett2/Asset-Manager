import { Router, type IRouter } from "express";
import { and, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { db, gamesTable, playersTable, playerGameLogsTable } from "@workspace/db";
import { GetLeaderboardParams, GetTeamLeaderboardParams, GetTeamLeaderboardResponse } from "@workspace/api-zod";
import { currentSeason } from "../lib/seasons";
import { calculateTeamRatings } from "../lib/teamRatings";

const router: IRouter = Router();

const STAT_COLS: Record<string, string> = {
  points:           "points",
  rebounds:         "rebounds",
  assists:          "assists",
  steals:           "steals",
  blocks:           "blocks",
  threes:           "three_pointers_made",
  turnovers:        "turnovers",
  passing_yards:    "passing_yards",
  rushing_yards:    "rushing_yards",
  receiving_yards:  "receiving_yards",
  receptions:       "receptions",
  hits:             "hits",
  home_runs:        "home_runs",
  rbi:              "rbi",
  strikeouts:       "strikeouts_as_pitcher",
  innings_pitched:  "innings_pitched",
};

const SPORT_STATS: Record<string, string[]> = {
  NBA:  ["points", "rebounds", "assists", "steals", "blocks", "threes", "turnovers", "pie"],
  WNBA: ["points", "rebounds", "assists", "steals", "blocks", "threes", "turnovers", "pie"],
  NFL:  ["passing_yards", "rushing_yards", "receiving_yards", "receptions"],
  MLB:  ["hits", "home_runs", "rbi", "strikeouts"],
};

// PIE numerator expression (used in both player and game-total CTEs)
const PIE_CONTRIB = `
  COALESCE(gl.points, 0)
  + COALESCE(gl.field_goals_made, 0)
  + COALESCE(gl.free_throws_made, 0)
  - COALESCE(gl.field_goal_attempts, 0)
  - COALESCE(gl.free_throw_attempts, 0)
  + COALESCE(gl.defensive_rebounds, 0)
  + 0.5 * COALESCE(gl.offensive_rebounds, 0)
  + COALESCE(gl.assists, 0)
  + COALESCE(gl.steals, 0)
  + 0.5 * COALESCE(gl.blocks, 0)
  - COALESCE(gl.personal_fouls, 0)
  - COALESCE(gl.turnovers, 0)
`;

router.get("/leaderboards/:sport/:statType", async (req, res): Promise<void> => {
  const params = GetLeaderboardParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const { sport, statType } = params.data;
  const sportUpper = sport.toUpperCase();
  const validSports = ["NBA", "WNBA", "NFL", "MLB", "ALL"];
  if (!validSports.includes(sportUpper)) {
    res.status(400).json({ error: "Invalid sport" });
    return;
  }

  try {
    // ── PIE: special CTE-based query ──────────────────────────────────────
    if (statType === "pie") {
      const sportFilter = sportUpper !== "ALL"
        ? `AND p.sport = '${sportUpper}'`
        : "";

      const result = await db.execute(sql.raw(`
        WITH player_contrib AS (
          SELECT
            gl.player_id,
            gl.game_id,
            (${PIE_CONTRIB}) AS contrib
          FROM player_game_logs gl
          JOIN players p ON p.id = gl.player_id
          WHERE 1=1 ${sportFilter}
        ),
        game_totals AS (
          SELECT game_id, SUM(contrib) AS total_contrib
          FROM player_contrib
          GROUP BY game_id
        ),
        player_pie AS (
          SELECT
            pc.player_id,
            CASE
              WHEN gt.total_contrib > 0
              THEN pc.contrib / gt.total_contrib
              ELSE NULL
            END AS pie
          FROM player_contrib pc
          JOIN game_totals gt ON gt.game_id = pc.game_id
        )
        SELECT
          ROW_NUMBER() OVER (ORDER BY AVG(pp.pie) DESC NULLS LAST) AS rank,
          p.id          AS "playerId",
          p.name        AS "playerName",
          p.team,
          p.sport,
          p.position,
          'pie'         AS "statType",
          ROUND(AVG(pp.pie)::numeric, 4) AS value,
          COUNT(*)::int AS "gamesPlayed"
        FROM player_pie pp
        JOIN players p ON p.id = pp.player_id
        WHERE pp.pie IS NOT NULL
        GROUP BY p.id, p.name, p.team, p.sport, p.position
        HAVING COUNT(*) >= 3
        ORDER BY AVG(pp.pie) DESC NULLS LAST
      `));

      res.json(result.rows);
      return;
    }

    // ── Standard stat average ─────────────────────────────────────────────
    const col = STAT_COLS[statType] ?? statType;

    const rows = await db.execute(sql`
      SELECT
        ROW_NUMBER() OVER (ORDER BY AVG(gl.${sql.identifier(col)}) DESC NULLS LAST) AS rank,
        p.id          AS "playerId",
        p.name        AS "playerName",
        p.team,
        p.sport,
        p.position,
        ${sql.raw(`'${statType}'`)} AS "statType",
        ROUND(AVG(gl.${sql.identifier(col)})::numeric, 2) AS value,
        COUNT(gl.id)::int AS "gamesPlayed"
      FROM players p
      JOIN player_game_logs gl ON gl.player_id = p.id
      WHERE gl.${sql.identifier(col)} IS NOT NULL
        ${sportUpper !== "ALL" ? sql`AND p.sport = ${sportUpper}` : sql``}
      GROUP BY p.id, p.name, p.team, p.sport, p.position
      HAVING COUNT(gl.id) >= 3
      ORDER BY AVG(gl.${sql.identifier(col)}) DESC NULLS LAST
    `);

    res.json(rows.rows);
  } catch (e: any) {
    res.status(400).json({ error: `Invalid stat: ${statType} — ${e?.message}` });
  }
});

router.get("/team-leaderboards/:sport", async (req, res): Promise<void> => {
  const params = GetTeamLeaderboardParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const sport = params.data.sport.toUpperCase();
  if (!["NBA", "WNBA"].includes(sport)) {
    res.status(400).json({ error: "Team offensive and defensive ratings are available for NBA and WNBA." });
    return;
  }

  let season;
  try {
    season = currentSeason(sport);
  } catch (error) {
    res.status(503).json({ error: (error as Error).message });
    return;
  }

  const games = await db.select({
    id: gamesTable.id,
    sport: gamesTable.sport,
    season: gamesTable.season,
    phase: gamesTable.phase,
    date: gamesTable.date,
    status: gamesTable.status,
    homeScore: gamesTable.homeScore,
    awayScore: gamesTable.awayScore,
    homeTeam: gamesTable.homeTeam,
    awayTeam: gamesTable.awayTeam,
  }).from(gamesTable).where(and(
    eq(gamesTable.sport, sport),
    gte(gamesTable.date, season.start),
    lt(gamesTable.date, season.end),
    lte(gamesTable.date, season.today),
    eq(gamesTable.status, "final"),
    isNotNull(gamesTable.homeScore),
    isNotNull(gamesTable.awayScore),
  ));

  const logs = games.length
    ? await db.select({
        gameId: playerGameLogsTable.gameId,
        homeAway: playerGameLogsTable.homeAway,
        points: playerGameLogsTable.points,
        fieldGoalAttempts: playerGameLogsTable.fieldGoalAttempts,
        freeThrowAttempts: playerGameLogsTable.freeThrowAttempts,
        offensiveRebounds: playerGameLogsTable.offensiveRebounds,
        turnovers: playerGameLogsTable.turnovers,
      }).from(playerGameLogsTable)
        .where(inArray(playerGameLogsTable.gameId, games.map((game) => game.id)))
    : [];

  const ratings = calculateTeamRatings(sport, season, games, logs);
  res.json(GetTeamLeaderboardResponse.parse(ratings));
});

export { SPORT_STATS };
export default router;
