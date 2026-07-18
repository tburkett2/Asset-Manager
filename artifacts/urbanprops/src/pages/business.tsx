import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useListBrandDeals,
  useCreateBrandDeal,
  useDeleteBrandDeal,
  useListTeamMetrics,
  useCreateTeamMetric,
  useDeleteTeamMetric,
  useListJerseySales,
  useCreateJerseySale,
  useDeleteJerseySale,
  useListShoeSales,
  useCreateShoeSale,
  useDeleteShoeSale,
  useListPlayers,
} from "@workspace/api-client-react";
import { BrandDealRow, JerseySaleRow, ShoeSaleRow, TeamMetricRow } from "@workspace/api-client-react";
import { Trash2, Plus, Medal, TrendingUp, Shirt, ShoppingBag } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const SPORTS = ["NBA", "WNBA", "NFL", "MLB"] as const;
const SPORT_BADGE: Record<string, string> = {
  NBA: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  WNBA: "bg-pink-500/20 text-pink-400 border-pink-500/30",
  NFL: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  MLB: "bg-green-500/20 text-green-400 border-green-500/30",
};

function RankBadge({ rank }: { rank: number }) {
  const colors =
    rank === 1 ? "bg-yellow-400/20 text-yellow-300 border-yellow-400/40"
    : rank === 2 ? "bg-slate-400/20 text-slate-300 border-slate-400/40"
    : rank === 3 ? "bg-amber-700/20 text-amber-600 border-amber-700/40"
    : "bg-slate-800/50 text-slate-500 border-slate-700";
  return (
    <span className={cn("inline-flex items-center justify-center w-7 h-7 rounded-full border text-xs font-bold", colors)}>
      {rank}
    </span>
  );
}

// ─── Brand Deals Tab ──────────────────────────────────────────────────────────

function BrandDealsTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: deals = [], isLoading } = useListBrandDeals();
  const { data: allPlayers = [] } = useListPlayers({ sport: undefined });
  const createMut = useCreateBrandDeal({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/business/brand-deals"] });
        toast({ title: "Brand deal added" });
        setOpen(false);
        resetForm();
      },
      onError: () => toast({ title: "Failed to add deal", variant: "destructive" }),
    },
  });
  const deleteMut = useDeleteBrandDeal({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/business/brand-deals"] });
        toast({ title: "Deal removed" });
      },
    },
  });

  const [open, setOpen] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [brand, setBrand] = useState("");
  const [dealValue, setDealValue] = useState("");
  const [annualValue, setAnnualValue] = useState("");
  const [startYear, setStartYear] = useState("");
  const [endYear, setEndYear] = useState("");

  function resetForm() {
    setPlayerId(""); setBrand(""); setDealValue(""); setAnnualValue(""); setStartYear(""); setEndYear("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    createMut.mutate({
      data: {
        playerId: parseInt(playerId),
        brand,
        dealValueM: dealValue ? parseFloat(dealValue) : null,
        annualValueM: annualValue ? parseFloat(annualValue) : null,
        startYear: startYear ? parseInt(startYear) : null,
        endYear: endYear ? parseInt(endYear) : null,
      },
    });
  }

  const rows = deals as BrandDealRow[];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Brand Deal Leaderboard</h2>
          <p className="text-sm text-slate-400">Ranked by annual deal value</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="bg-violet-600 hover:bg-violet-700">
              <Plus className="h-4 w-4 mr-1" /> Add Deal
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-slate-900 border-slate-700">
            <DialogHeader>
              <DialogTitle className="text-white">Add Brand Deal</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 mt-2">
              <div>
                <Label className="text-slate-300">Player</Label>
                <Select value={playerId} onValueChange={setPlayerId}>
                  <SelectTrigger className="bg-slate-800 border-slate-600 text-white mt-1">
                    <SelectValue placeholder="Select player..." />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-800 border-slate-700">
                    {(allPlayers as { id: number; name: string; team: string; sport: string }[]).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)} className="text-white">
                        {p.name} ({p.sport} — {p.team})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-slate-300">Brand</Label>
                <Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Nike, Adidas…" className="bg-slate-800 border-slate-600 text-white mt-1" required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-slate-300">Total Deal Value ($M)</Label>
                  <Input type="number" step="0.1" value={dealValue} onChange={(e) => setDealValue(e.target.value)} placeholder="e.g. 150" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">Annual Value ($M)</Label>
                  <Input type="number" step="0.1" value={annualValue} onChange={(e) => setAnnualValue(e.target.value)} placeholder="e.g. 25" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">Start Year</Label>
                  <Input type="number" value={startYear} onChange={(e) => setStartYear(e.target.value)} placeholder="2022" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">End Year</Label>
                  <Input type="number" value={endYear} onChange={(e) => setEndYear(e.target.value)} placeholder="2027" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
              </div>
              <Button type="submit" disabled={!playerId || !brand || createMut.isPending} className="w-full bg-violet-600 hover:bg-violet-700">
                {createMut.isPending ? "Saving…" : "Add Deal"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="text-slate-400 py-8 text-center">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="text-slate-500 py-12 text-center">No brand deals yet — add the first one.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((d, i) => (
            <Card key={d.id} className="bg-slate-800/50 border-slate-700">
              <CardContent className="p-4 flex items-center gap-4">
                <RankBadge rank={i + 1} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{d.playerName}</span>
                    <Badge variant="outline" className={cn("text-xs", SPORT_BADGE[d.sport] ?? "")}>{d.sport}</Badge>
                    <span className="text-slate-400 text-sm">{d.team}</span>
                  </div>
                  <div className="flex gap-3 mt-1 text-sm text-slate-400 flex-wrap">
                    <span className="text-violet-300 font-medium">{d.brand}</span>
                    {d.annualValueM != null && <span>${d.annualValueM}M / yr</span>}
                    {d.dealValueM != null && <span>(${d.dealValueM}M total)</span>}
                    {d.startYear && d.endYear && <span>{d.startYear}–{d.endYear}</span>}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-slate-500 hover:text-red-400 shrink-0"
                  onClick={() => deleteMut.mutate({ id: d.id })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Team Metrics Tab ─────────────────────────────────────────────────────────

function TeamMetricsTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: metrics = [], isLoading } = useListTeamMetrics();
  const createMut = useCreateTeamMetric({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/business/team-metrics"] });
        toast({ title: "Team metric added" });
        setOpen(false);
        resetForm();
      },
      onError: () => toast({ title: "Failed to add metric", variant: "destructive" }),
    },
  });
  const deleteMut = useDeleteTeamMetric({
    mutation: {
      onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/business/team-metrics"] }),
    },
  });

  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState("");
  const [sport, setSport] = useState("");
  const [season, setSeason] = useState("2024-25");
  const [valuation, setValuation] = useState("");
  const [attendance, setAttendance] = useState("");
  const [revenue, setRevenue] = useState("");

  function resetForm() {
    setTeam(""); setSport(""); setSeason("2024-25"); setValuation(""); setAttendance(""); setRevenue("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    createMut.mutate({
      data: {
        team,
        sport,
        season,
        valuationB: valuation ? parseFloat(valuation) : null,
        avgAttendance: attendance ? parseInt(attendance) : null,
        totalRevenue: revenue ? parseFloat(revenue) : null,
      },
    });
  }

  const rows = metrics as TeamMetricRow[];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Team Valuations</h2>
          <p className="text-sm text-slate-400">Ranked by franchise valuation</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="bg-violet-600 hover:bg-violet-700">
              <Plus className="h-4 w-4 mr-1" /> Add Team
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-slate-900 border-slate-700">
            <DialogHeader>
              <DialogTitle className="text-white">Add Team Metrics</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 mt-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-slate-300">Team Name</Label>
                  <Input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Golden State Warriors" className="bg-slate-800 border-slate-600 text-white mt-1" required />
                </div>
                <div>
                  <Label className="text-slate-300">Sport</Label>
                  <Select value={sport} onValueChange={setSport}>
                    <SelectTrigger className="bg-slate-800 border-slate-600 text-white mt-1">
                      <SelectValue placeholder="Sport" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      {SPORTS.map((s) => (
                        <SelectItem key={s} value={s} className="text-white">{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="text-slate-300">Season</Label>
                <Input value={season} onChange={(e) => setSeason(e.target.value)} placeholder="2024-25" className="bg-slate-800 border-slate-600 text-white mt-1" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label className="text-slate-300">Valuation ($B)</Label>
                  <Input type="number" step="0.1" value={valuation} onChange={(e) => setValuation(e.target.value)} placeholder="7.0" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">Avg Attendance</Label>
                  <Input type="number" value={attendance} onChange={(e) => setAttendance(e.target.value)} placeholder="18000" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">Revenue ($M)</Label>
                  <Input type="number" step="0.1" value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="450" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
              </div>
              <Button type="submit" disabled={!team || !sport || createMut.isPending} className="w-full bg-violet-600 hover:bg-violet-700">
                {createMut.isPending ? "Saving…" : "Add Team"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="text-slate-400 py-8 text-center">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="text-slate-500 py-12 text-center">No team data yet — add the first franchise.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((t, i) => (
            <Card key={t.id} className="bg-slate-800/50 border-slate-700">
              <CardContent className="p-4 flex items-center gap-4">
                <RankBadge rank={i + 1} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{t.team}</span>
                    <Badge variant="outline" className={cn("text-xs", SPORT_BADGE[t.sport] ?? "")}>{t.sport}</Badge>
                    <span className="text-slate-500 text-xs">{t.season}</span>
                  </div>
                  <div className="flex gap-4 mt-1 text-sm flex-wrap">
                    {t.valuationB != null && <span className="text-emerald-400 font-medium">${t.valuationB}B</span>}
                    {t.avgAttendance != null && <span className="text-slate-400">{t.avgAttendance.toLocaleString()} avg att.</span>}
                    {t.totalRevenue != null && <span className="text-slate-400">${t.totalRevenue}M revenue</span>}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-slate-500 hover:text-red-400 shrink-0"
                  onClick={() => deleteMut.mutate({ id: t.id })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Jersey Sales Tab ─────────────────────────────────────────────────────────

function JerseySalesTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: sales = [], isLoading } = useListJerseySales();
  const { data: allPlayers = [] } = useListPlayers({ sport: undefined });
  const createMut = useCreateJerseySale({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/business/jersey-sales"] });
        toast({ title: "Jersey sales added" });
        setOpen(false);
        resetForm();
      },
      onError: () => toast({ title: "Failed to add entry", variant: "destructive" }),
    },
  });
  const deleteMut = useDeleteJerseySale({
    mutation: {
      onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/business/jersey-sales"] }),
    },
  });

  const [open, setOpen] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [season, setSeason] = useState("2024-25");
  const [units, setUnits] = useState("");
  const [revenue, setRevenue] = useState("");

  function resetForm() {
    setPlayerId(""); setSeason("2024-25"); setUnits(""); setRevenue("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    createMut.mutate({
      data: {
        playerId: parseInt(playerId),
        season,
        unitsSold: units ? parseInt(units) : null,
        totalRevenue: revenue ? parseFloat(revenue) : null,
      },
    });
  }

  const rows = sales as JerseySaleRow[];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Jersey Sales Leaderboard</h2>
          <p className="text-sm text-slate-400">Ranked by units sold</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="bg-violet-600 hover:bg-violet-700">
              <Plus className="h-4 w-4 mr-1" /> Add Entry
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-slate-900 border-slate-700">
            <DialogHeader>
              <DialogTitle className="text-white">Add Jersey Sales Entry</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 mt-2">
              <div>
                <Label className="text-slate-300">Player</Label>
                <Select value={playerId} onValueChange={setPlayerId}>
                  <SelectTrigger className="bg-slate-800 border-slate-600 text-white mt-1">
                    <SelectValue placeholder="Select player..." />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-800 border-slate-700">
                    {(allPlayers as { id: number; name: string; team: string; sport: string }[]).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)} className="text-white">
                        {p.name} ({p.sport} — {p.team})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-slate-300">Season</Label>
                <Input value={season} onChange={(e) => setSeason(e.target.value)} placeholder="2024-25" className="bg-slate-800 border-slate-600 text-white mt-1" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-slate-300">Units Sold</Label>
                  <Input type="number" value={units} onChange={(e) => setUnits(e.target.value)} placeholder="500000" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">Revenue ($M)</Label>
                  <Input type="number" step="0.1" value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="12.5" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
              </div>
              <Button type="submit" disabled={!playerId || createMut.isPending} className="w-full bg-violet-600 hover:bg-violet-700">
                {createMut.isPending ? "Saving…" : "Add Entry"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="text-slate-400 py-8 text-center">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="text-slate-500 py-12 text-center">No jersey sales data yet.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((s, i) => (
            <Card key={s.id} className="bg-slate-800/50 border-slate-700">
              <CardContent className="p-4 flex items-center gap-4">
                <RankBadge rank={i + 1} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{s.playerName}</span>
                    <Badge variant="outline" className={cn("text-xs", SPORT_BADGE[s.sport] ?? "")}>{s.sport}</Badge>
                    <span className="text-slate-400 text-sm">{s.team}</span>
                    <span className="text-slate-500 text-xs">{s.season}</span>
                  </div>
                  <div className="flex gap-4 mt-1 text-sm flex-wrap">
                    {s.unitsSold != null && <span className="text-sky-400 font-medium">{s.unitsSold.toLocaleString()} units</span>}
                    {s.totalRevenue != null && <span className="text-slate-400">${s.totalRevenue}M revenue</span>}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-slate-500 hover:text-red-400 shrink-0"
                  onClick={() => deleteMut.mutate({ id: s.id })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Shoe Sales Tab ────────────────────────────────────────────────────────────

function ShoeSalesTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: sales = [], isLoading } = useListShoeSales();
  const { data: allPlayers = [] } = useListPlayers({ sport: undefined });
  const createMut = useCreateShoeSale({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/business/shoe-sales"] });
        toast({ title: "Shoe sales added" });
        setOpen(false);
        resetForm();
      },
      onError: () => toast({ title: "Failed to add entry", variant: "destructive" }),
    },
  });
  const deleteMut = useDeleteShoeSale({
    mutation: {
      onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/business/shoe-sales"] }),
    },
  });

  const [open, setOpen] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [brand, setBrand] = useState("");
  const [season, setSeason] = useState("2024-25");
  const [units, setUnits] = useState("");
  const [revenue, setRevenue] = useState("");

  function resetForm() {
    setPlayerId(""); setBrand(""); setSeason("2024-25"); setUnits(""); setRevenue("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    createMut.mutate({
      data: {
        playerId: parseInt(playerId),
        brand,
        season,
        unitsSold: units ? parseInt(units) : null,
        totalRevenue: revenue ? parseFloat(revenue) : null,
      },
    });
  }

  const rows = sales as ShoeSaleRow[];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Shoe Sales Leaderboard</h2>
          <p className="text-sm text-slate-400">Ranked by units sold</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="bg-violet-600 hover:bg-violet-700">
              <Plus className="h-4 w-4 mr-1" /> Add Entry
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-slate-900 border-slate-700">
            <DialogHeader>
              <DialogTitle className="text-white">Add Shoe Sales Entry</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 mt-2">
              <div>
                <Label className="text-slate-300">Player</Label>
                <Select value={playerId} onValueChange={setPlayerId}>
                  <SelectTrigger className="bg-slate-800 border-slate-600 text-white mt-1">
                    <SelectValue placeholder="Select player..." />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-800 border-slate-700">
                    {(allPlayers as { id: number; name: string; team: string; sport: string }[]).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)} className="text-white">
                        {p.name} ({p.sport} — {p.team})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-slate-300">Brand</Label>
                  <Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Nike, Adidas…" className="bg-slate-800 border-slate-600 text-white mt-1" required />
                </div>
                <div>
                  <Label className="text-slate-300">Season</Label>
                  <Input value={season} onChange={(e) => setSeason(e.target.value)} placeholder="2024-25" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-slate-300">Units Sold</Label>
                  <Input type="number" value={units} onChange={(e) => setUnits(e.target.value)} placeholder="1000000" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
                <div>
                  <Label className="text-slate-300">Revenue ($M)</Label>
                  <Input type="number" step="0.1" value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="80" className="bg-slate-800 border-slate-600 text-white mt-1" />
                </div>
              </div>
              <Button type="submit" disabled={!playerId || !brand || createMut.isPending} className="w-full bg-violet-600 hover:bg-violet-700">
                {createMut.isPending ? "Saving…" : "Add Entry"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="text-slate-400 py-8 text-center">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="text-slate-500 py-12 text-center">No shoe sales data yet.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((s, i) => (
            <Card key={s.id} className="bg-slate-800/50 border-slate-700">
              <CardContent className="p-4 flex items-center gap-4">
                <RankBadge rank={i + 1} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{s.playerName}</span>
                    <Badge variant="outline" className={cn("text-xs", SPORT_BADGE[s.sport] ?? "")}>{s.sport}</Badge>
                    <span className="text-slate-400 text-sm">{s.team}</span>
                    <span className="text-slate-500 text-xs">{s.season}</span>
                  </div>
                  <div className="flex gap-4 mt-1 text-sm flex-wrap">
                    <span className="text-violet-300 font-medium">{s.brand}</span>
                    {s.unitsSold != null && <span className="text-sky-400">{s.unitsSold.toLocaleString()} units</span>}
                    {s.totalRevenue != null && <span className="text-slate-400">${s.totalRevenue}M revenue</span>}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-slate-500 hover:text-red-400 shrink-0"
                  onClick={() => deleteMut.mutate({ id: s.id })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Business() {
  return (
    <Layout>
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Business Intelligence</h1>
          <p className="text-slate-400 mt-1">Brand deals, team valuations, jersey &amp; shoe sales across all sports</p>
        </div>

        <Tabs defaultValue="brand-deals">
          <TabsList className="bg-slate-800/60 border border-slate-700">
            <TabsTrigger value="brand-deals" className="data-[state=active]:bg-slate-700 text-slate-300">
              <Medal className="h-4 w-4 mr-1.5" /> Brand Deals
            </TabsTrigger>
            <TabsTrigger value="team-metrics" className="data-[state=active]:bg-slate-700 text-slate-300">
              <TrendingUp className="h-4 w-4 mr-1.5" /> Team Valuations
            </TabsTrigger>
            <TabsTrigger value="jersey-sales" className="data-[state=active]:bg-slate-700 text-slate-300">
              <Shirt className="h-4 w-4 mr-1.5" /> Jersey Sales
            </TabsTrigger>
            <TabsTrigger value="shoe-sales" className="data-[state=active]:bg-slate-700 text-slate-300">
              <ShoppingBag className="h-4 w-4 mr-1.5" /> Shoe Sales
            </TabsTrigger>
          </TabsList>

          <TabsContent value="brand-deals" className="mt-6">
            <BrandDealsTab />
          </TabsContent>
          <TabsContent value="team-metrics" className="mt-6">
            <TeamMetricsTab />
          </TabsContent>
          <TabsContent value="jersey-sales" className="mt-6">
            <JerseySalesTab />
          </TabsContent>
          <TabsContent value="shoe-sales" className="mt-6">
            <ShoeSalesTab />
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}
