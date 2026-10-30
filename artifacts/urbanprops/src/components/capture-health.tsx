import { useGetOddsCaptureHealth, getGetOddsCaptureHealthQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

const time = (value: string) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : value;
};
const reasonLabel = (reason: string) => reason.replaceAll("_", " ");

export function CaptureHealth() {
  const { data, isLoading, isError, isFetching, refetch } = useGetOddsCaptureHealth({
    query: { queryKey: getGetOddsCaptureHealthQueryKey(), refetchInterval: 30_000, staleTime: 0 },
  });
  return (
    <section className="bg-card border border-border rounded-xl p-4 space-y-3">
      <div className="flex justify-between items-center gap-3">
        <h4 className="text-sm font-semibold">Quote Capture Health</h4>
        <Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetch()}>
          {isFetching ? "Checking…" : "Check status"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Scheduled pre-game capture only, separate from historical player/game matching.
        Latest 30 completed runs; refreshes every 30 seconds. Counts are reason occurrences, not unique missed games.
        “Not due” and “outside 24h window” are normal scheduling decisions.
      </p>
      {isLoading && <p className="text-sm">Loading capture health…</p>}
      {isError && <p role="alert" className="text-sm text-destructive">Capture health could not be loaded. Retry with Check status. Any displayed data may be stale.</p>}
      {data && <>
        <p className="text-xs text-muted-foreground">Checked {time(data.checkedAt)}</p>
        {!data.budget.available ? <p className="text-sm">Quota status unavailable: no scheduler checkpoint yet.</p> : (
          <div className="text-sm space-y-1">
            <p>Reserved credits: {data.budget.dailyCredits}/{data.budget.dailyLimit} in 24h · {data.budget.monthlyCredits}/{data.budget.monthlyLimit} in 30 days</p>
            <p>Early captures: {data.budget.earlyCredits}/{data.budget.earlyLimit} in 24h · Per-run limit: {data.budget.tickLimit}</p>
            <p>Provider remaining (last known): {data.budget.providerRemaining ?? "Unknown"} · Protected reserve: {data.budget.providerReserve}</p>
            {data.budget.blockedUntil && <p className="text-amber-400">Provider backoff until {time(data.budget.blockedUntil)}</p>}
            {data.budget.dailyCredits >= data.budget.dailyLimit && <p className="text-amber-400">Daily budget exhausted</p>}
            {data.budget.monthlyCredits >= data.budget.monthlyLimit && <p className="text-amber-400">Monthly budget exhausted</p>}
          </div>
        )}
        {!data.runs.length && <p className="text-sm">No capture runs recorded yet. A scheduled or manual refresh will create a summary.</p>}
        {data.runs.map((run, index) => (
          <details key={`${run.startedAt}-${index}`} open={index === 0} className="border border-border rounded-lg p-3 text-xs">
            <summary className="cursor-pointer font-medium">
              {index === 0 ? "Last run" : "Run"}: {time(run.finishedAt)} · {run.triggeredBy} · {run.sport ?? "All sports"} · {run.recordsFetched} records
            </summary>
            <div className="space-y-2 mt-3">
              <p>Started {time(run.startedAt)} · {run.tickCredits} credits reserved</p>
              {Object.keys(run.reasons).length ? (
                <ul className="flex flex-wrap gap-x-4 gap-y-1">{Object.entries(run.reasons).map(([reason, count]) => (
                  <li key={reason}>{reasonLabel(reason)}: <strong>{count}</strong></li>
                ))}</ul>
              ) : <p>No skips or failures reported. A zero-record run can mean no discovered games.</p>}
              {!!run.skippedEvents.length && <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left">
                  <thead><tr><th className="p-2">Sport / event</th><th className="p-2">Scheduled start</th><th className="p-2">Reason</th></tr></thead>
                  <tbody>{run.skippedEvents.map((event, i) => <tr key={`${event.eventId}-${i}`} className="border-t border-border">
                    <td className="p-2">{event.sport} · {event.awayTeam} at {event.homeTeam}<span className="block text-muted-foreground break-all">{event.eventId}</span></td>
                    <td className="p-2">{time(event.commenceTime)}</td>
                    <td className="p-2">{reasonLabel(event.reason)}</td>
                  </tr>)}</tbody>
                </table>
              </div>}
              {run.omittedEvents > 0 && <p>{run.omittedEvents} additional event-reason entries omitted (200-entry limit). Counts above include them.</p>}
            </div>
          </details>
        ))}
      </>}
    </section>
  );
}
