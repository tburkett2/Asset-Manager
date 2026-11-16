import type { Game } from "@workspace/db";

export type PossibleGameDuplicate = {
  firstGame: Game;
  secondGame: Game;
  daysApart: number;
};

export function normalizedGameTeamKey(team: string): string {
  return team.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function dateOrdinal(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

export function gameDateDistance(first: string, second: string): number {
  return Math.abs(dateOrdinal(first) - dateOrdinal(second));
}

export function areSameGameMatchup(first: Game, second: Game): boolean {
  if (first.sport.toUpperCase() !== second.sport.toUpperCase()) return false;
  const firstTeams = [normalizedGameTeamKey(first.homeTeam), normalizedGameTeamKey(first.awayTeam)].sort();
  const secondTeams = [normalizedGameTeamKey(second.homeTeam), normalizedGameTeamKey(second.awayTeam)].sort();
  return firstTeams[0] === secondTeams[0] && firstTeams[1] === secondTeams[1];
}

export function gameSidesReversed(first: Game, second: Game): boolean {
  return normalizedGameTeamKey(first.homeTeam) === normalizedGameTeamKey(second.awayTeam) &&
    normalizedGameTeamKey(first.awayTeam) === normalizedGameTeamKey(second.homeTeam);
}

export function findPossibleGameDuplicates(games: Game[], maxDaysApart = 2): PossibleGameDuplicate[] {
  const byMatchup = new Map<string, Game[]>();

  for (const game of games) {
    const teams = [normalizedGameTeamKey(game.homeTeam), normalizedGameTeamKey(game.awayTeam)].sort();
    const key = `${game.sport.toUpperCase()}|${teams[0]}|${teams[1]}`;
    const group = byMatchup.get(key) ?? [];
    group.push(game);
    byMatchup.set(key, group);
  }

  const candidates: PossibleGameDuplicate[] = [];
  for (const group of byMatchup.values()) {
    group.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const daysApart = dateOrdinal(group[j].date) - dateOrdinal(group[i].date);
        if (daysApart > maxDaysApart) break;
        if (group[i].adminVerified && group[j].adminVerified) continue;
        candidates.push({ firstGame: group[i], secondGame: group[j], daysApart });
      }
    }
  }

  return candidates.sort((a, b) =>
    b.firstGame.date.localeCompare(a.firstGame.date) ||
    a.daysApart - b.daysApart ||
    a.firstGame.id - b.firstGame.id
  );
}
