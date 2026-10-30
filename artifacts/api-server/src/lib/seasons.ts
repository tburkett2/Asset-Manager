/**
 * League season windows, not calendar-year resets. NBA/NFL span New Year.
 * Boundaries include the opening month; keep previous-season data until rollover.
 * Games currently have no regular-season/playoff classification.
 */
export function currentSeason(sport: string, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const [year, month] = today.split("-").map(Number);
  const startMonth = ({ NBA: 10, NFL: 9, MLB: 3, WNBA: 5 } as Record<string, number>)[sport.toUpperCase()];
  if (!startMonth) throw new Error("Unsupported sport");
  const seasonYear = month >= startMonth ? year : year - 1;
  const mm = String(startMonth).padStart(2, "0");
  return { start: `${seasonYear}-${mm}-01`, end: `${seasonYear + 1}-${mm}-01`, today,
    label: ["NBA", "NFL"].includes(sport.toUpperCase()) ? `${seasonYear}–${seasonYear + 1}` : String(seasonYear) };
}
