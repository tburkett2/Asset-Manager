import { useMemo, useState } from "react";
import { useListGames, getListGamesQueryKey, type Game } from "@workspace/api-client-react";
import { ChevronLeft, ChevronRight, AlertTriangle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { addDaysIso, defaultWindowStart, sevenDayWindow, toIsoDate } from "@/lib/schedule-dates";

const SPORT_DOT: Record<string, string> = {
  NBA: "bg-orange-400", NFL: "bg-emerald-400", MLB: "bg-blue-400", WNBA: "bg-pink-400",
};

function formatStart(startTime?: string | null): string | null {
  if (!startTime) return null;
  const d = new Date(startTime);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function dayLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return {
    weekday: date.toLocaleDateString([], { weekday: "short" }),
    month: date.toLocaleDateString([], { month: "short" }),
    day: d,
  };
}

function GameLine({ game }: { game: Game }) {
  const isFinal = game.status === "final";
  const isLive = game.status === "live";
  const hasScore = isFinal && game.homeScore != null && game.awayScore != null;
  const awayWon = hasScore && game.awayScore! > game.homeScore!;
  const homeWon = hasScore && game.homeScore! > game.awayScore!;
  const start = formatStart(game.startTime);
  return (
    <li
      className="rounded-md border border-border/60 bg-background/40 px-2 py-1.5 text-[11px] leading-tight"
      data-testid={`calendar-game-${game.id}`}
    >
      <div className="flex items-center justify-between gap-1 mb-1">
        <span className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
          <span className={cn("h-1.5 w-1.5 rounded-full", SPORT_DOT[game.sport] ?? "bg-muted-foreground")} />
          {game.sport}
        </span>
        <span className={cn(
          "font-mono text-[9px] uppercase tracking-wider",
          isFinal ? "text-primary" : isLive ? "text-red-400" : "text-muted-foreground",
        )}>
          {isFinal ? "Final" : isLive ? "Live" : start ?? "TBD"}
        </span>
      </div>
      <div className="flex justify-between gap-2">
        <span className={cn("break-words", awayWon ? "text-foreground font-semibold" : "text-foreground/80")}>{game.awayTeam}</span>
        {hasScore && <span className={cn("tabular-nums font-mono", awayWon ? "text-foreground" : "text-muted-foreground")}>{game.awayScore}</span>}
      </div>
      <div className="flex justify-between gap-2">
        <span className={cn("break-words", homeWon ? "text-foreground font-semibold" : "text-foreground/80")}>
          <span className="text-muted-foreground mr-0.5">@</span>{game.homeTeam}
        </span>
        {hasScore && <span className={cn("tabular-nums font-mono", homeWon ? "text-foreground" : "text-muted-foreground")}>{game.homeScore}</span>}
      </div>
    </li>
  );
}

export function WeekCalendar({
  sport, team, selectedDate, onSelectDate,
}: {
  sport?: string;
  team?: string;
  selectedDate: string | null;
  onSelectDate: (iso: string) => void;
}) {
  const [start, setStart] = useState(() => defaultWindowStart());
  const days = useMemo(() => sevenDayWindow(start), [start]);
  const today = toIsoDate(new Date());
  const params = { sport, team, dateFrom: days[0], dateTo: days[6], limit: 1000 };
  const { data, isLoading, isError, refetch, isFetching } = useListGames(params, {
    query: { queryKey: getListGamesQueryKey(params), staleTime: 60_000, refetchInterval: 60_000 },
  });

  const byDay = useMemo(() => {
    const map = new Map<string, Game[]>();
    for (const g of data ?? []) {
      const key = g.date.slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(g);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.id - b.id);
    }
    return map;
  }, [data]);

  const total = data?.length ?? 0;
  const first = dayLabel(days[0]);
  const last = dayLabel(days[6]);
  const isDefault = start === defaultWindowStart();

  return (
    <section className="rounded-xl border border-border bg-card overflow-hidden" data-testid="section-week-calendar">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-border">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Seven-day slate</h2>
          <p className="text-[11px] text-muted-foreground font-mono">
            {first.month} {first.day} – {last.month} {last.day}
            {!isLoading && !isError && <> · {total} {total === 1 ? "game" : "games"}</>}
            {isFetching && !isLoading && <> · updating</>}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setStart(addDaysIso(start, -7))}
            className="h-8 w-8 grid place-items-center rounded-md border border-border text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            aria-label="Previous seven days"
            data-testid="button-calendar-prev"
          ><ChevronLeft className="w-4 h-4" /></button>
          <button
            onClick={() => setStart(defaultWindowStart())}
            disabled={isDefault}
            className="h-8 px-3 rounded-md border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/50 disabled:opacity-40 disabled:hover:border-border transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            data-testid="button-calendar-today"
          >Today</button>
          <button
            onClick={() => setStart(addDaysIso(start, 7))}
            className="h-8 w-8 grid place-items-center rounded-md border border-border text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            aria-label="Next seven days"
            data-testid="button-calendar-next"
          ><ChevronRight className="w-4 h-4" /></button>
        </div>
      </header>

      {isError ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center px-4" data-testid="status-calendar-error">
          <AlertTriangle className="w-5 h-5 text-destructive" />
          <p className="text-sm text-foreground">Couldn't load games for this week.</p>
          <button
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
            data-testid="button-calendar-retry"
          ><RotateCcw className="w-3 h-3" />Retry</button>
        </div>
      ) : (
        <div className="overflow-x-auto overscroll-x-contain">
          <div className="grid grid-cols-7 min-w-[980px] lg:min-w-0 divide-x divide-border">
            {days.map((iso) => {
              const { weekday, month, day } = dayLabel(iso);
              const games = byDay.get(iso) ?? [];
              const isToday = iso === today;
              const isSelected = iso === selectedDate;
              const isPast = iso < today;
              return (
                <div
                  key={iso}
                  className={cn(
                    "flex flex-col min-h-[220px] transition-colors motion-reduce:transition-none",
                    isSelected ? "bg-primary/[0.06]" : "hover:bg-muted/30",
                  )}
                  data-testid={`cell-day-${iso}`}
                >
                  <button
                    onClick={() => onSelectDate(iso)}
                    aria-pressed={isSelected}
                    aria-label={`Show games on ${weekday} ${month} ${day} in the list`}
                    className={cn(
                      "group relative flex items-baseline justify-between px-3 pt-2.5 pb-2 border-b text-left transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary",
                      isSelected ? "border-primary/60" : "border-border hover:border-primary/40",
                    )}
                    data-testid={`button-select-day-${iso}`}
                  >
                    <span className={cn(
                      "absolute inset-x-0 top-0 h-0.5 origin-left transition-transform duration-200 motion-reduce:transition-none",
                      isSelected ? "bg-primary scale-x-100" : "bg-primary/50 scale-x-0 group-hover:scale-x-100",
                    )} />
                    <span className="flex flex-col">
                      <span className={cn("font-mono text-[10px] uppercase tracking-widest", isToday ? "text-primary" : "text-muted-foreground")}>
                        {isToday ? "Today" : weekday}
                      </span>
                      <span className={cn("text-xl font-bold tabular-nums leading-none mt-0.5", isPast && !isSelected ? "text-foreground/60" : "text-foreground")}>
                        {day}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {isLoading ? "" : `${games.length} ${games.length === 1 ? "gm" : "gms"}`}
                    </span>
                  </button>
                  <div className="flex-1 p-2">
                    {isLoading ? (
                      <div className="space-y-1.5">
                        {[0, 1].map((i) => <div key={i} className="h-12 rounded-md bg-muted/50 animate-pulse motion-reduce:animate-none" />)}
                      </div>
                    ) : games.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground/60 px-1 pt-1">No games</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {games.map((g) => <GameLine key={g.id} game={g} />)}
                      </ul>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {!isLoading && !isError && total === 0 && (
        <p className="px-4 py-2 border-t border-border text-[11px] text-muted-foreground" data-testid="status-calendar-empty">
          No games on file for these dates{sport || team ? " with the current filters" : ""}.
        </p>
      )}
    </section>
  );
}
