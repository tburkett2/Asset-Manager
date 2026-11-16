import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { db, gamesTable, playersTable } from "@workspace/db";
import { fullTeamName } from "./teamNames";

type GameTeam = { sport: string; homeTeam: string; awayTeam: string };
type PlayerTeam = { id: number; sport: string; team: string };

export function scheduledPlayerIdsForGames(games: GameTeam[], players: PlayerTeam[]): number[] {
  const teamsBySport = new Map<string, Set<string>>();
  for (const game of games) {
    const sport = game.sport.toUpperCase();
    const teams = teamsBySport.get(sport) ?? new Set<string>();
    teams.add(fullTeamName(sport, game.homeTeam));
    teams.add(fullTeamName(sport, game.awayTeam));
    teamsBySport.set(sport, teams);
  }

  return [...new Set(players
    .filter(player => teamsBySport.get(player.sport.toUpperCase())?.has(
      fullTeamName(player.sport, player.team),
    ))
    .map(player => player.id))];
}

export async function getPlayerIdsWithGamesOnDate(gameDate: string, sport?: string): Promise<number[]> {
  const games = await db.select({
    sport: gamesTable.sport,
    homeTeam: gamesTable.homeTeam,
    awayTeam: gamesTable.awayTeam,
  }).from(gamesTable).where(and(
    eq(gamesTable.date, gameDate),
    eq(gamesTable.isCompleted, false),
    or(isNull(gamesTable.status), ne(gamesTable.status, "final")),
    sport && sport !== "ALL" ? eq(gamesTable.sport, sport) : undefined,
  ));
  const sports = [...new Set(games.map(game => game.sport))];
  if (!sports.length) return [];

  const players = await db.select({
    id: playersTable.id,
    sport: playersTable.sport,
    team: playersTable.team,
  }).from(playersTable).where(inArray(playersTable.sport, sports));
  return scheduledPlayerIdsForGames(games, players);
}
