import { 
  useGetDashboardSummary, 
  useGetTopProps, 
  useGetHotPlayers 
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, Users, Target, Flame, TrendingUp } from "lucide-react";
import { Link } from "wouter";

export default function Dashboard() {
  const { data: summary, isLoading: loadingSummary } = useGetDashboardSummary();
  const { data: topProps, isLoading: loadingProps } = useGetTopProps({ limit: 5 });
  const { data: hotPlayers, isLoading: loadingPlayers } = useGetHotPlayers({ limit: 5 });

  if (loadingSummary || loadingProps || loadingPlayers) {
    return <div className="animate-pulse space-y-6">
      <div className="h-10 w-48 bg-muted rounded"></div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1,2,3,4].map(i => <div key={i} className="h-32 bg-muted rounded-xl"></div>)}
      </div>
      <div className="h-64 bg-muted rounded-xl"></div>
    </div>;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Dashboard</h1>
        <p className="text-muted-foreground">Market overview and top opportunities.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Players</CardTitle>
            <Users className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">{summary?.totalPlayers?.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Active Props</CardTitle>
            <Activity className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-primary">{summary?.totalProps?.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Games Tracked</CardTitle>
            <Target className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">{summary?.totalGames?.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card className="bg-card border-border border-primary/30">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-primary">High Confidence</CardTitle>
            <Flame className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">{summary?.highConfidenceCount?.toLocaleString() || 0}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-white">
              <TrendingUp className="w-5 h-5 text-primary" /> Top Trending Props
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {topProps?.map((prop) => (
                <Link key={prop.id} href={`/players/${prop.playerId}`} className="block group">
                  <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-background hover:border-primary/50 transition-colors">
                    <div>
                      <div className="font-medium text-white group-hover:text-primary transition-colors">{prop.player.name}</div>
                      <div className="text-xs text-muted-foreground">{prop.player.team} • {prop.statType}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-bold text-white">{prop.lineNumber}</div>
                      <div className="text-xs text-primary">{Math.round(prop.calculatedOverProb)}% OVER</div>
                    </div>
                  </div>
                </Link>
              ))}
              {!topProps?.length && <div className="text-muted-foreground text-sm py-4 text-center">No active props found.</div>}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-white">
              <Flame className="w-5 h-5 text-orange-500" /> Hot Players
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* @ts-ignore - Assuming hotPlayers might be returned as players with hot stats */}
              {hotPlayers?.map((player: any) => (
                <Link key={player.id} href={`/players/${player.id}`} className="block group">
                  <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-background hover:border-orange-500/50 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded bg-muted overflow-hidden flex items-center justify-center">
                        {player.imageUrl ? <img src={player.imageUrl} alt={player.name} /> : <Users className="w-5 h-5 text-muted-foreground" />}
                      </div>
                      <div>
                        <div className="font-medium text-white group-hover:text-orange-500 transition-colors">{player.name}</div>
                        <div className="text-xs text-muted-foreground">{player.team} • {player.sport}</div>
                      </div>
                    </div>
                    <div className="text-right text-xs font-mono text-muted-foreground">
                      <div>{player.avgPoints ? `${player.avgPoints} PTS` : ''}</div>
                    </div>
                  </div>
                </Link>
              ))}
              {!hotPlayers?.length && <div className="text-muted-foreground text-sm py-4 text-center">No hot players tracked recently.</div>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}