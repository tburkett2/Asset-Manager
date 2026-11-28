import { fullTeamName } from "./teamNames";

export type GamePlayByPlayInput = {
  segment: string;
  sequence: number;
  gameClock?: string | null;
  description: string;
  team?: string | null;
  playerId?: number | null;
};

export type PlayByPlayGame = {
  sport: string;
  homeTeam: string;
  awayTeam: string;
};

export type PlayByPlayPlayer = {
  id: number;
  sport: string;
  team: string;
};

export function normalizeGamePlayByPlayInput(input: GamePlayByPlayInput): GamePlayByPlayInput {
  return {
    ...input,
    segment: input.segment.trim(),
    description: input.description.trim(),
    gameClock: input.gameClock?.trim() || null,
    team: input.team?.trim() || null,
    playerId: input.playerId ?? null,
  };
}

export function validateGamePlayByPlayText(input: GamePlayByPlayInput): string | null {
  if (!input.segment) return "Period or segment is required.";
  if (!input.description) return "Play description is required.";
  if (!Number.isInteger(input.sequence) || input.sequence < 1) return "Play order must be a positive whole number.";
  return null;
}

export function resolveGamePlayByPlayAttribution(
  game: PlayByPlayGame,
  requestedTeam: string | null,
  player: PlayByPlayPlayer | null,
  existingAttribution?: { playerId: number | null; team: string | null },
): { team: string | null; playerId: number | null } {
  const home = fullTeamName(game.sport, game.homeTeam);
  const away = fullTeamName(game.sport, game.awayTeam);
  const team = requestedTeam ? fullTeamName(game.sport, requestedTeam) : null;

  if (team && team !== home && team !== away) {
    throw new Error("Team attribution must match one of this game's teams.");
  }

  if (!player) return { team, playerId: null };

  if (player.sport.toUpperCase() !== game.sport.toUpperCase()) {
    throw new Error("The selected player does not play in this game's league.");
  }

  if (existingAttribution?.playerId === player.id && existingAttribution.team) {
    const previousTeam = fullTeamName(game.sport, existingAttribution.team);
    if ((previousTeam !== home && previousTeam !== away) || (team && team !== previousTeam)) {
      throw new Error("The selected player does not belong to the attributed team.");
    }
    return { team: previousTeam, playerId: player.id };
  }

  const playerTeam = fullTeamName(game.sport, player.team);
  if (playerTeam !== home && playerTeam !== away) {
    throw new Error("The selected player is not on either team in this game.");
  }
  if (team && team !== playerTeam) {
    throw new Error("The selected player does not belong to the attributed team.");
  }

  return { team: team ?? playerTeam, playerId: player.id };
}

export function isPlayByPlayEventInGame(eventGameId: number, requestedGameId: number): boolean {
  return eventGameId === requestedGameId;
}

export function orderGamePlayByPlay<T extends { id: number; sequence: number }>(events: T[]): T[] {
  return [...events].sort((a, b) => a.sequence - b.sequence || a.id - b.id);
}
