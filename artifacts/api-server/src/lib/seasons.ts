/**
 * Official first regular-season dates, including international openers.
 * Never extrapolate an opening month or derive phase from scores.
 * Sources and calendar maintenance: season-calendar.md.
 */
export const OPENING_DAYS: Record<string, Record<number, string>> = {
  NBA: { 2024: "2024-10-22", 2025: "2025-10-21", 2026: "2026-10-20" },
  NFL: { 2024: "2024-09-05", 2025: "2025-09-04", 2026: "2026-09-09" },
  MLB: { 2024: "2024-03-20", 2025: "2025-03-18", 2026: "2026-03-25" },
  WNBA: { 2024: "2024-05-14", 2025: "2025-05-16", 2026: "2026-05-08" },
};

// Refuse to invent the next opener once the verified calendar needs updating.
const REVIEW_BY: Record<string, string> = {
  NBA: "2027-07-01", NFL: "2027-07-01", MLB: "2027-03-01", WNBA: "2027-04-01",
};

export function currentSeason(sport: string, now = new Date()) {
  sport = sport.toUpperCase();
  const dates = OPENING_DAYS[sport];
  if (!dates) throw new Error("Unsupported sport");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const entries = Object.entries(dates).sort(([a], [b]) => Number(a) - Number(b));
  const active = entries.filter(([, opening]) => opening <= today).at(-1);
  if (!active || today >= REVIEW_BY[sport]) throw new Error(`Official ${sport} season calendar needs updating`);
  const year = Number(active[0]);
  return { year, start: active[1], end: dates[year + 1] ?? REVIEW_BY[sport], today,
    label: ["NBA", "NFL"].includes(sport) ? `${year}–${year + 1}` : String(year) };
}

export function resolveSeason(sport: string, requested = "current", now = new Date()) {
  if (requested === "current") return currentSeason(sport, now);
  sport = sport.toUpperCase();
  const dates = OPENING_DAYS[sport];
  const year = Number(requested);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  if (!/^\d{4}$/.test(requested) || !dates?.[year] || dates[year] > today)
    throw new RangeError("Unsupported season; choose a season from the available list");
  const end = dates[year + 1] ?? REVIEW_BY[sport];
  if (!dates[year + 1] && today >= end)
    throw new Error(`Official ${sport} season calendar needs updating`);
  return { year, start: dates[year], end, today,
    label: ["NBA", "NFL"].includes(sport) ? `${year}–${year + 1}` : String(year) };
}

export function availableSeasons(sport: string, now = new Date()) {
  sport = sport.toUpperCase();
  if (!OPENING_DAYS[sport]) throw new RangeError("Unsupported sport");
  return Object.keys(OPENING_DAYS[sport]).reverse().flatMap((year) => {
    try {
      const season = resolveSeason(sport, year, now);
      return [{ year: season.year, label: season.label, start: season.start,
        end: season.end, current: season.today < season.end }];
    } catch { return []; }
  });
}

export function countsInStandings(
  game: { season: number | null; phase: string; date: string; status: string;
    homeScore: number | null; awayScore: number | null; isCompleted?: boolean },
  season: ReturnType<typeof currentSeason>, sport: string,
) {
  return game.season === season.year && game.phase === "regular" &&
    game.date >= season.start && game.date < season.end && game.date <= season.today &&
    game.status === "final" && game.homeScore !== null && game.awayScore !== null &&
    (sport === "NFL" || game.homeScore !== game.awayScore);
}
