/** Default to the viewer's local today; either explicit date overrides the default. */
export function scheduleDateRange(from: string, to: string, now = new Date()) {
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  return {
    dateFrom: from || undefined,
    dateTo: to || (from ? undefined : today),
  };
}

/** Local YYYY-MM-DD for a Date. */
export function toIsoDate(d: Date): string {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

/** Add days to a YYYY-MM-DD string (local calendar math, DST-safe). */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return toIsoDate(new Date(y, m - 1, d + days));
}

/** Seven consecutive YYYY-MM-DD dates starting at `start`. */
export function sevenDayWindow(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
}

/** Default rolling window start: yesterday. */
export function defaultWindowStart(now = new Date()): string {
  return addDaysIso(toIsoDate(now), -1);
}
