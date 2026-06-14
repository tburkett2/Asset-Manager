import { Router, type IRouter } from "express";
import { eq, sql, and, isNotNull } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable } from "@workspace/db";
import { GetLeaderboardParams } from "@workspace/api-zod";

const router: IRouter = Router();

const STAT_COLS: Record<string, string> = {
  points: "points",
  rebounds: "rebounds",
  assists: "assists",
  steals: "steals",
  blocks: "blocks",
  threes: "three_pointers_made",
  turnovers: "turnovers",
  passing_yards: "passing_yards",
  rushing_yards: "rushing_yards",
  receiving_yards: "receiving_yards",
  receptions: "receptions",
  hits: "hits",
  home_runs: "home_runs",
  rbi: "rbi",
  strikeouts: "strikeouts_as_pitcher",
  innings_pitched: "innings_pitched",
  // Advanced
  field_goal_pct: "field_goals_made",
  true_shooting: "field_goals_made",
};

const SPORT_STATS: Record<string, string[]> = {
  NBA: ["points", "rebounds", "assists", "steals", "blocks", "threes"],
  WNBA: ["points", "rebounds", "assists", "steals", "blocks", "threes"],
  NFL: ["passing_yards", "rushing_yards", "receiving_yards", "receptions"],
  MLB: ["hits", "home_runs", "rbi", "strikeouts"],
};

router.get("/leaderboards/:sport/:statType", async (req, res): Promise<void> => {
  const params = GetLeaderboardParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const { sport, statType } = params.data;
  const col = STAT_COLS[statType] ?? statType;

  // Validate sport
  const validSports = ["NBA", "WNBA", "NFL", "MLB", "ALL"];
  if (!validSports.includes(sport.toUpperCase())) {
    res.status(400).json({ error: "Invalid sport" });
    return;
  }

  try {
    const rows = await db.execute(sql`
      SELECT
        ROW_NUMBER() OVER (ORDER BY AVG(gl.${sql.identifier(col)}) DESC NULLS LAST) AS rank,
        p.id AS "playerId",
        p.name AS "playerName",
        p.team,
        p.sport,
        p.position,
        ${sql.raw(`'${statType}'`)} AS "statType",
        ROUND(AVG(gl.${sql.identifier(col)})::numeric, 2) AS value,
        COUNT(gl.id)::int AS "gamesPlayed"
      FROM players p
      JOIN player_game_logs gl ON gl.player_id = p.id
      WHERE gl.${sql.identifier(col)} IS NOT NULL
        ${sport.toUpperCase() !== "ALL" ? sql`AND p.sport = ${sport.toUpperCase()}` : sql``}
      GROUP BY p.id, p.name, p.team, p.sport, p.position
      HAVING COUNT(gl.id) >= 3
      ORDER BY AVG(gl.${sql.identifier(col)}) DESC NULLS LAST
      LIMIT 25
    `);

    res.json(rows.rows);
  } catch (e: any) {
    res.status(400).json({ error: `Invalid stat column: ${statType}` });
  }
});

export { SPORT_STATS };
export default router;
