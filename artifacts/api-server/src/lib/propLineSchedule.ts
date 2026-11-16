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
