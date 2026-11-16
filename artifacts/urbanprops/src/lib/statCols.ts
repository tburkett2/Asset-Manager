import { isBasketballLeague, isBaseballLeague, isTennisLeague } from "./leagues";
import type { AdminGameLog } from "@workspace/api-client-react";

export type StatCol = { key: keyof AdminGameLog; label: string };

export function formatStatValue(key: string, value: unknown): string {
  if (value == null) return "—";
  if (key === "points") {
    const points = Number(value);
    return Number.isFinite(points) ? String(Math.trunc(points)) : "—";
  }
  return String(value);
}

export function statInputStep(key: string): string {
  return key === "points" ? "1" : "0.1";
}

export function statCols(sport: string): StatCol[] {
  const s = sport.toUpperCase();
  if (isBasketballLeague(s)) {
    return [
      { key: "minutesPlayed",     label: "MIN"  },
      { key: "points",            label: "PTS"  },
      { key: "fieldGoalsMade",    label: "FG"   },
      { key: "fieldGoalAttempts", label: "FGA"  },
      { key: "threePointersMade", label: "3PT"  },
      { key: "threePointAttempts",label: "3PA"  },
      { key: "freeThrowsMade",    label: "FT"   },
      { key: "freeThrowAttempts", label: "FTA"  },
      { key: "rebounds",          label: "REB"  },
      { key: "assists",           label: "AST"  },
      { key: "turnovers",         label: "TO"   },
      { key: "steals",            label: "STL"  },
      { key: "blocks",            label: "BLK"  },
      { key: "offensiveRebounds", label: "OREB" },
      { key: "defensiveRebounds", label: "DREB" },
      { key: "personalFouls",     label: "PF"   },
      { key: "plusMinus",         label: "+/-"  },
    ];
  }
  if (s === "NFL") {
    return [
      { key: "passingYards",      label: "PASS YDS" },
      { key: "passingTouchdowns", label: "PASS TD"  },
      { key: "rushingYards",      label: "RUSH YDS" },
      { key: "rushingTouchdowns", label: "RUSH TD"  },
      { key: "receivingYards",    label: "REC YDS"  },
      { key: "receptions",        label: "REC"      },
      { key: "interceptions",     label: "INT"      },
    ];
  }
  if (isBaseballLeague(s)) {
    return [
      { key: "atBats",              label: "AB"   },
      { key: "hits",                label: "H"    },
      { key: "homeRuns",            label: "HR"   },
      { key: "rbi",                 label: "RBI"  },
      { key: "strikeoutsAsPitcher", label: "K(P)" },
    ];
  }
  if (isTennisLeague(s)) return [];
  return [{ key: "points", label: "PTS" }];
}

export function num(v: string): number | null {
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

export function numStat(key: string, value: string): number | null {
  const parsed = num(value);
  return key === "points" && parsed !== null ? Math.trunc(parsed) : parsed;
}
