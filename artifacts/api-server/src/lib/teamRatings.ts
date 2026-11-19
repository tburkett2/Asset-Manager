import { fullTeamName, leagueTeams } from "./teamNames";
import { countsInStandings, type currentSeason } from "./seasons";

export type TeamRatingGame = {
  id: number;
  sport: string;
  season: number | null;
  phase: string;
  date: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  homeTeam: string;
  awayTeam: string;
};

export type TeamRatingLog = {
  gameId: number;
  homeAway: string;
  points: number | null;
  fieldGoalAttempts: number | null;
  freeThrowAttempts: number | null;
  offensiveRebounds: number | null;
  turnovers: number | null;
};

export type TeamRating = {
  sport: string;
  season: number;
  seasonLabel: string;
  team: string;
  gamesPlayed: number;
  offensiveRating: number | null;
  offensiveRank: number | null;
  defensiveRating: number | null;
  defensiveRank: number | null;
  grade: string | null;
  gradeScore: number | null;
};

type Season = ReturnType<typeof currentSeason>;
type TeamTotals = {
  gamesPlayed: number;
  pointsFor: number;
  pointsAgainst: number;
  offensivePossessions: number;
  defensivePossessions: number;
};

const MIN_GAMES_FOR_RATING = 3;

export function estimatedPossessions(stats: {
  fieldGoalAttempts: number;
  freeThrowAttempts: number;
  offensiveRebounds: number;
  turnovers: number;
}): number {
  return stats.fieldGoalAttempts + 0.44 * stats.freeThrowAttempts -
    stats.offensiveRebounds + stats.turnovers;
}

function completeSideStats(logs: TeamRatingLog[], expectedScore: number | null) {
  if (logs.length < 5 || expectedScore === null || logs.some((row) =>
    row.points === null || row.fieldGoalAttempts === null || row.freeThrowAttempts === null ||
    row.offensiveRebounds === null || row.turnovers === null
  )) return null;

  const points = logs.reduce((total, row) => total + row.points!, 0);
  if (points !== expectedScore) return null;

  const possessions = estimatedPossessions({
    fieldGoalAttempts: logs.reduce((total, row) => total + row.fieldGoalAttempts!, 0),
    freeThrowAttempts: logs.reduce((total, row) => total + row.freeThrowAttempts!, 0),
    offensiveRebounds: logs.reduce((total, row) => total + row.offensiveRebounds!, 0),
    turnovers: logs.reduce((total, row) => total + row.turnovers!, 0),
  });
  return possessions > 0 ? { points, possessions } : null;
}

function rankDescending(values: { team: string; value: number | null }[]) {
  const ranked = values.filter((entry): entry is { team: string; value: number } => entry.value !== null)
    .sort((a, b) => b.value - a.value || a.team.localeCompare(b.team));
  const ranks = new Map<string, number>();
  ranked.forEach((entry, index) => {
    if (index === 0 || entry.value !== ranked[index - 1].value) ranks.set(entry.team, index + 1);
    else ranks.set(entry.team, ranks.get(ranked[index - 1].team)!);
  });
  return ranks;
}

function rankAscending(values: { team: string; value: number | null }[]) {
  return rankDescending(values.map((entry) => ({
    team: entry.team,
    value: entry.value === null ? null : -entry.value,
  })));
}

function gradeFromRankPercentile(score: number): string {
  if (score >= 0.97) return "A+";
  if (score >= 0.90) return "A";
  if (score >= 0.83) return "A-";
  if (score >= 0.76) return "B+";
  if (score >= 0.66) return "B";
  if (score >= 0.60) return "B-";
  if (score >= 0.55) return "C+";
  if (score >= 0.45) return "C";
  if (score >= 0.40) return "C-";
  if (score >= 0.34) return "D+";
  if (score >= 0.24) return "D";
  if (score >= 0.15) return "D-";
  return "F";
}

export function calculateTeamRatings(
  sport: string,
  season: Season,
  games: TeamRatingGame[],
  logs: TeamRatingLog[],
): TeamRating[] {
  const sportUpper = sport.toUpperCase();
  const eligibleGames = games.filter((game) => countsInStandings(game, season, sportUpper));
  const logsByGame = new Map<number, TeamRatingLog[]>();
  for (const log of logs) {
    const existing = logsByGame.get(log.gameId) ?? [];
    existing.push(log);
    logsByGame.set(log.gameId, existing);
  }

  const totals = new Map<string, TeamTotals>();
  for (const game of eligibleGames) {
    const gameLogs = logsByGame.get(game.id) ?? [];
    const home = completeSideStats(gameLogs.filter((row) => row.homeAway === "home"), game.homeScore);
    const away = completeSideStats(gameLogs.filter((row) => row.homeAway === "away"), game.awayScore);
    if (!home || !away) continue;

    const homeTeam = fullTeamName(sportUpper, game.homeTeam);
    const awayTeam = fullTeamName(sportUpper, game.awayTeam);
    const add = (team: string, pointsFor: number, pointsAgainst: number, ownPossessions: number, opponentPossessions: number) => {
      const current = totals.get(team) ?? {
        gamesPlayed: 0, pointsFor: 0, pointsAgainst: 0, offensivePossessions: 0, defensivePossessions: 0,
      };
      current.gamesPlayed++;
      current.pointsFor += pointsFor;
      current.pointsAgainst += pointsAgainst;
      current.offensivePossessions += ownPossessions;
      current.defensivePossessions += opponentPossessions;
      totals.set(team, current);
    };
    add(homeTeam, home.points, away.points, home.possessions, away.possessions);
    add(awayTeam, away.points, home.points, away.possessions, home.possessions);
  }

  const teams = leagueTeams(sportUpper).map((team) => {
    const stats = totals.get(team);
    const qualified = stats && stats.gamesPlayed >= MIN_GAMES_FOR_RATING;
    return {
      sport: sportUpper,
      season: season.year,
      seasonLabel: season.label,
      team,
      gamesPlayed: stats?.gamesPlayed ?? 0,
      offensiveRating: qualified ? stats.pointsFor / stats.offensivePossessions * 100 : null,
      offensiveRank: null as number | null,
      defensiveRating: qualified ? stats.pointsAgainst / stats.defensivePossessions * 100 : null,
      defensiveRank: null as number | null,
      grade: null as string | null,
      gradeScore: null as number | null,
    };
  });

  const offensiveRanks = rankDescending(teams.map((team) => ({ team: team.team, value: team.offensiveRating })));
  const defensiveRanks = rankAscending(teams.map((team) => ({ team: team.team, value: team.defensiveRating })));
  const ratedTeamCount = offensiveRanks.size;

  for (const team of teams) {
    team.offensiveRank = offensiveRanks.get(team.team) ?? null;
    team.defensiveRank = defensiveRanks.get(team.team) ?? null;
    if (team.offensiveRank !== null && team.defensiveRank !== null && ratedTeamCount > 1) {
      const offensePercentile = (ratedTeamCount - team.offensiveRank) / (ratedTeamCount - 1);
      const defensePercentile = (ratedTeamCount - team.defensiveRank) / (ratedTeamCount - 1);
      const score = (offensePercentile + defensePercentile) / 2;
      team.gradeScore = Math.round(score * 100);
      team.grade = gradeFromRankPercentile(score);
    }
  }

  return teams;
}
