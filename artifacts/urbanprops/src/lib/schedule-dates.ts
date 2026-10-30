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
