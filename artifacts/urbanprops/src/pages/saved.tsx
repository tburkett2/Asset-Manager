import { useGetSavedPlayers, useRemoveSavedPlayer } from "@workspace/api-client-react";
import { Link } from "wouter";
import { trackEvent } from "@/lib/analytics";
import { Bookmark, BookmarkX, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { getGetSavedPlayersQueryKey } from "@workspace/api-client-react";

const SPORT_COLORS: Record<string, string> = {
  NBA: "bg-orange-500/10 text-orange-400 border-orange-500/30",
  WNBA: "bg-purple-500/10 text-purple-400 border-purple-500/30",
  NFL: "bg-green-500/10 text-green-400 border-green-500/30",
  MLB: "bg-blue-500/10 text-blue-400 border-blue-500/30",
};

export default function Saved() {
  const queryClient = useQueryClient();
  const { data: players, isLoading } = useGetSavedPlayers();
  const { mutate: removeSaved, isPending: removing } = useRemoveSavedPlayer({
    mutation: {
      onSuccess: () => {
        trackEvent("watchlist_changed", { action: "removed", source: "saved_players" });
        queryClient.invalidateQueries({ queryKey: getGetSavedPlayersQueryKey() });
      },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Saved Players</h1>
        <p className="text-muted-foreground">Your watchlist — players you're tracking closely.</p>
      </div>

      {isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      )}

      {!isLoading && (!players || players.length === 0) && (
        <div className="flex flex-col items-center justify-center py-20 rounded-xl border border-border bg-card text-center">
          <Bookmark className="w-12 h-12 text-muted-foreground/30 mb-4" />
          <h3 className="text-lg font-medium text-white mb-2">No saved players yet</h3>
          <p className="text-muted-foreground mb-6">
            Visit a player's profile and save them to track their props here.
          </p>
          <Link href="/players">
            <Button variant="outline" className="border-border">
              <Users className="w-4 h-4 mr-2" /> Browse Players
            </Button>
          </Link>
        </div>
      )}

      {!isLoading && players && players.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {players.map((player: any) => (
            <div
              key={player.id}
              className="rounded-xl border border-border bg-card p-4 flex items-start gap-4 hover:border-primary/40 transition-colors group"
            >
              <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center flex-shrink-0 overflow-hidden">
                {player.imageUrl ? (
                  <img src={player.imageUrl} alt={player.name} className="w-full h-full object-cover" />
                ) : (
                  <Users className="w-6 h-6 text-muted-foreground" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <Link href={`/players/${player.id}`} className="font-medium text-white group-hover:text-primary transition-colors block truncate">
                  {player.name}
                </Link>
                <p className="text-xs text-muted-foreground truncate">{player.team} • {player.position}</p>
                <Badge className={`mt-1.5 border text-xs ${SPORT_COLORS[player.sport] ?? ""}`}>
                  {player.sport}
                </Badge>
              </div>
              <button
                onClick={() => removeSaved({ playerId: player.id })}
                disabled={removing}
                className="text-muted-foreground hover:text-red-400 transition-colors flex-shrink-0 p-1 rounded"
                title="Remove from saved"
              >
                <BookmarkX className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
