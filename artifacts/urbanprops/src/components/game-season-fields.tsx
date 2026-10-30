import type { GamePhase } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function GameSeasonFields({ season, setSeason, phase, setPhase }: {
  season: string; setSeason: (value: string) => void;
  phase: GamePhase; setPhase: (value: GamePhase) => void;
}) {
  return <div className="space-y-2">
    <div className="grid grid-cols-2 gap-3">
      <label className="text-xs text-muted-foreground space-y-1">
        <span>Season starting year</span>
        <Input type="number" min={1900} max={2200} step={1} value={season}
          onChange={e => setSeason(e.target.value)} placeholder="Unverified" className="h-8 text-sm" />
      </label>
      <div className="space-y-1">
        <label className="text-xs text-muted-foreground">Game phase</label>
        <Select value={phase} onValueChange={v => setPhase(v as GamePhase)}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="unknown">Unverified</SelectItem>
            <SelectItem value="preseason">Preseason</SelectItem>
            <SelectItem value="regular">Regular season</SelectItem>
            <SelectItem value="postseason">Postseason / play-in</SelectItem>
            <SelectItem value="exhibition">Exhibition / non-counting</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
    <p className="text-xs text-muted-foreground">Use 2025 for NBA 2025–26 or NFL 2025. Only final, verified regular-season games count in standings. Unverified games remain saved.</p>
  </div>;
}
