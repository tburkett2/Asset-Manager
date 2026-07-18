import { Link, useLocation } from "wouter";
import { useClerk, useUser } from "@clerk/react";
import {
  LayoutDashboard, Users, Activity, Bookmark, LogOut,
  TrendingUp, Trophy, Zap, Brain, Shield, Crown, Menu, X,
  DollarSign, CalendarDays, Swords, Calendar, BarChart2, Briefcase,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMyRole } from "@/hooks/useMyRole";
import { useState } from "react";

const FREE_NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/schedule", label: "Schedule", icon: Calendar },
  { href: "/standings", label: "Standings", icon: BarChart2 },
  { href: "/players", label: "Players", icon: Users },
  { href: "/props", label: "Prop Lines", icon: Activity },
  { href: "/leaderboards", label: "Leaderboards", icon: Trophy },
  { href: "/saved", label: "Saved", icon: Bookmark },
  { href: "/bets", label: "Bet Tracker", icon: DollarSign },
  { href: "/pnl", label: "P&L Calendar", icon: CalendarDays },
  { href: "/business", label: "Business", icon: Briefcase },
];

const PREMIUM_NAV = [
  { href: "/odds", label: "Live Odds", icon: TrendingUp, badge: "PRO" },
  { href: "/parlay", label: "Parlay Builder", icon: Zap, badge: "PRO" },
  { href: "/predictor", label: "AI Predictor", icon: Brain, badge: "PRO" },
  { href: "/team-matchup", label: "Team Matchup", icon: Swords, badge: "PRO" },
];

const TIER_BADGE: Record<string, { label: string; className: string }> = {
  free: { label: "FREE", className: "bg-slate-700/50 text-slate-400 border-slate-600" },
  premium: { label: "PRO", className: "bg-amber-500/20 text-amber-400 border-amber-500/30" },
  admin: { label: "ADMIN", className: "bg-violet-500/20 text-violet-400 border-violet-500/30" },
};

function NavItem({ href, label, icon: Icon, badge, isActive }: {
  href: string; label: string; icon: any; badge?: string; isActive: boolean;
}) {
  return (
    <Link href={href} className={cn(
      "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors",
      isActive
        ? "bg-primary/10 text-primary"
        : "text-muted-foreground hover:bg-muted hover:text-foreground"
    )}>
      <Icon className="w-4 h-4 shrink-0" />
      <span className="flex-1">{label}</span>
      {badge && (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-amber-500/20 text-amber-400 border-amber-500/30">
          {badge}
        </span>
      )}
    </Link>
  );
}

function SidebarContent({ onClose }: { onClose?: () => void }) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { user } = useUser();
  const { tier, isAdmin, isPremium } = useMyRole();
  const tierBadge = TIER_BADGE[tier] ?? TIER_BADGE.free;

  return (
    <div className="flex flex-col h-full">
      <div className="p-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center border border-primary/30">
            <Activity className="w-5 h-5 text-primary" />
          </div>
          <span className="font-bold text-xl tracking-tight text-white">urbanprops</span>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground md:hidden">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 px-4 py-2 space-y-0.5 overflow-y-auto">
        {/* Admin — pinned at the very top so it's always visible */}
        {isAdmin && (
          <>
            <NavItem href="/admin" label="Admin Panel" icon={Shield} isActive={location === "/admin"} />
            <div className="my-2 border-t border-border" />
          </>
        )}

        {/* Free nav */}
        {FREE_NAV.map((item) => (
          <NavItem
            key={item.href}
            {...item}
            isActive={location === item.href || location.startsWith(item.href + "/")}
          />
        ))}

        {/* Premium separator */}
        {isPremium && (
          <>
            <div className="pt-3 pb-1 px-3">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground/60 font-semibold">Premium</p>
            </div>
            {PREMIUM_NAV.map((item) => (
              <NavItem
                key={item.href}
                {...item}
                isActive={location === item.href}
              />
            ))}
          </>
        )}

        {/* Premium upsell for free users */}
        {!isPremium && (
          <div className="pt-3 px-3">
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-semibold text-amber-400">Upgrade to Pro</span>
              </div>
              <p className="text-xs text-muted-foreground">Unlock live odds, AI parlay builder & matchup predictor</p>
            </div>
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-border space-y-2">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center overflow-hidden shrink-0">
            {user?.imageUrl ? (
              <img src={user.imageUrl} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold">
                {user?.firstName?.[0] || "U"}
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground truncate">{user?.fullName || "User"}</p>
            <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded border", tierBadge.className)}>
              {tierBadge.label}
            </span>
          </div>
        </div>
        <button
          onClick={() => signOut({ redirectUrl: "/" })}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex h-[100dvh] bg-background text-foreground overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="w-64 border-r border-border bg-card flex-col hidden md:flex shrink-0">
        <SidebarContent />
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-card border-r border-border flex flex-col">
            <SidebarContent onClose={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-auto bg-background">
        {/* Mobile header */}
        <div className="md:hidden flex items-center gap-3 px-4 py-3 border-b border-border bg-card shrink-0">
          <button onClick={() => setMobileOpen(true)} className="text-muted-foreground hover:text-foreground">
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" />
            <span className="font-bold text-sm text-white">urbanprops</span>
          </div>
        </div>

        <div className="p-4 md:p-8 max-w-7xl mx-auto w-full">
          {children}
        </div>
      </main>
    </div>
  );
}
