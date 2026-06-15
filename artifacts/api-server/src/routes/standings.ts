import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, gamesTable } from "@workspace/db";

const router: IRouter = Router();

router.get("/standings/:sport", async (req, res): Promise<void> => {
  const sport = req.params["sport"] as string;

  const games = await db
    .select()
    .from(gamesTable)
    .where(and(eq(gamesTable.sport, sport.toUpperCase()), eq(gamesTable.isCompleted, true)))
    .orderBy(gamesTable.date);

  type TeamStats = {
    team: string;
    sport: string;
    wins: number;
    losses: number;
    gamesPlayed: number;
    pointsFor: number;
    pointsAgainst: number;
    results: ("W" | "L")[];
  };

  const map = new Map<string, TeamStats>();

  const ensure = (team: string) => {
    if (!map.has(team)) {
      map.set(team, { team, sport: sport.toUpperCase(), wins: 0, losses: 0, gamesPlayed: 0, pointsFor: 0, pointsAgainst: 0, results: [] });
    }
    return map.get(team)!;
  };

  for (const g of games) {
    if (g.homeScore === null || g.homeScore === undefined || g.awayScore === null || g.awayScore === undefined) continue;
    const home = ensure(g.homeTeam);
    const away = ensure(g.awayTeam);
    home.gamesPlayed++;
    away.gamesPlayed++;
    home.pointsFor += g.homeScore;
    home.pointsAgainst += g.awayScore;
    away.pointsFor += g.awayScore;
    away.pointsAgainst += g.homeScore;
    if (g.homeScore > g.awayScore) {
      home.wins++;
      home.results.push("W");
      away.losses++;
      away.results.push("L");
    } else {
      home.losses++;
      home.results.push("L");
      away.wins++;
      away.results.push("W");
    }
  }

  const standings = Array.from(map.values())
    .map((s) => {
      const last5 = s.results.slice(-5);
      const streakChar = last5[last5.length - 1] ?? "—";
      let count = 0;
      for (let i = last5.length - 1; i >= 0; i--) {
        if (last5[i] === streakChar) count++;
        else break;
      }
      return {
        team: s.team,
        sport: s.sport,
        wins: s.wins,
        losses: s.losses,
        gamesPlayed: s.gamesPlayed,
        winPct: s.gamesPlayed > 0 ? parseFloat((s.wins / s.gamesPlayed).toFixed(3)) : 0,
        pointsFor: s.gamesPlayed > 0 ? parseFloat((s.pointsFor / s.gamesPlayed).toFixed(1)) : 0,
        pointsAgainst: s.gamesPlayed > 0 ? parseFloat((s.pointsAgainst / s.gamesPlayed).toFixed(1)) : 0,
        streak: `${streakChar}${count}`,
      };
    })
    .sort((a, b) => b.winPct - a.winPct || b.wins - a.wins);

  res.json(standings);
});

export default router;
