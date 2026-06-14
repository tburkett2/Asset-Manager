import { useState, useEffect } from "react";
import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js";
import { useMyRole } from "@/hooks/useMyRole";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { Crown, CheckCircle, Zap, TrendingUp, Brain, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const PREMIUM_FEATURES = [
  { icon: TrendingUp, label: "Live Odds", desc: "Real-time odds from DraftKings, FanDuel & BetMGM" },
  { icon: Zap, label: "AI Parlay Builder", desc: "Build 2–8 leg parlays with AI confidence scoring" },
  { icon: Brain, label: "Matchup Predictor", desc: "Head-to-head AI analysis with betting edge insights" },
  { icon: Shield, label: "Advanced Stats", desc: "Full leaderboards, hit rates and trend overlays" },
];

function SuccessBanner() {
  const [, setLocation] = useLocation();
  useEffect(() => {
    const t = setTimeout(() => setLocation("/dashboard"), 5000);
    return () => clearTimeout(t);
  }, [setLocation]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 text-center px-4">
      <div className="w-20 h-20 rounded-full bg-emerald-500/10 border-2 border-emerald-500/30 flex items-center justify-center">
        <CheckCircle className="w-10 h-10 text-emerald-400" />
      </div>
      <div>
        <h2 className="text-3xl font-bold text-foreground mb-2">Welcome to Premium!</h2>
        <p className="text-muted-foreground">Your account has been upgraded. Redirecting to dashboard in 5 seconds…</p>
      </div>
      <Button asChild>
        <Link href="/dashboard">Go to Dashboard →</Link>
      </Button>
    </div>
  );
}

export default function UpgradePage() {
  const { tier, isLoading } = useMyRole();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [paid, setPaid] = useState(false);
  const [processing, setProcessing] = useState(false);

  const { data: config } = useQuery<{ paypalClientId: string }>({
    queryKey: ["/api/payments/config"],
    queryFn: async () => {
      const r = await fetch("/api/payments/config");
      return r.json() as Promise<{ paypalClientId: string }>;
    },
    staleTime: Infinity,
  });

  const paypalClientId = config?.paypalClientId ?? "";

  // Already premium or admin
  if (!isLoading && (tier === "premium" || tier === "admin")) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center">
        <Crown className="w-12 h-12 text-amber-400" />
        <h2 className="text-2xl font-bold text-foreground">You're already on Premium!</h2>
        <Button asChild><Link href="/dashboard">Back to Dashboard</Link></Button>
      </div>
    );
  }

  if (paid) return <SuccessBanner />;

  const createOrder = async () => {
    const resp = await fetch("/api/payments/paypal/create-order", { method: "POST", credentials: "include" });
    if (!resp.ok) throw new Error("Failed to create order");
    const data = await resp.json() as { orderId: string };
    return data.orderId;
  };

  const onApprove = async (data: { orderID: string }) => {
    setProcessing(true);
    try {
      const resp = await fetch("/api/payments/paypal/capture-order", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: data.orderID }),
      });
      const result = await resp.json() as { status: string; message?: string; error?: string };
      if (!resp.ok || result.error) throw new Error(result.error ?? "Capture failed");
      qc.invalidateQueries({ queryKey: ["/api/me/role"] });
      qc.invalidateQueries({ queryKey: ["/api/payments/status"] });
      setPaid(true);
    } catch (err: any) {
      toast({ title: "Payment failed", description: err.message, variant: "destructive" });
    } finally {
      setProcessing(false);
    }
  };

  const onError = (err: Record<string, unknown>) => {
    console.error("PayPal error", err);
    toast({ title: "PayPal error", description: "Something went wrong. Please try again.", variant: "destructive" });
  };

  return (
    <div className="max-w-lg mx-auto space-y-8 py-4">
      {/* Header */}
      <div className="text-center">
        <div className="inline-flex w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 items-center justify-center mb-4">
          <Crown className="w-8 h-8 text-amber-400" />
        </div>
        <h1 className="text-4xl font-bold text-foreground">Upgrade to Premium</h1>
        <p className="text-muted-foreground mt-2">Get the full UrbanProps edge with live odds, AI analysis, and more</p>
      </div>

      {/* Price card */}
      <div className="bg-gradient-to-br from-amber-500/10 to-amber-600/5 border border-amber-500/20 rounded-2xl p-6 text-center">
        <div className="flex items-baseline justify-center gap-1 mb-1">
          <span className="text-5xl font-black text-foreground">$9.99</span>
          <span className="text-muted-foreground text-lg">/ month</span>
        </div>
        <p className="text-sm text-muted-foreground">One-time payment · Cancel anytime by contacting support</p>
      </div>

      {/* Features */}
      <div className="grid grid-cols-1 gap-3">
        {PREMIUM_FEATURES.map((f) => {
          const Icon = f.icon;
          return (
            <div key={f.label} className="flex items-start gap-3 bg-card border border-border rounded-xl px-4 py-3">
              <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                <Icon className="w-4 h-4 text-primary" />
              </div>
              <div>
                <p className="font-medium text-foreground text-sm">{f.label}</p>
                <p className="text-xs text-muted-foreground">{f.desc}</p>
              </div>
              <CheckCircle className="w-4 h-4 text-emerald-400 ml-auto mt-1 shrink-0" />
            </div>
          );
        })}
      </div>

      {/* PayPal Button */}
      <div className="space-y-3">
        {processing ? (
          <div className="flex items-center justify-center gap-3 py-4">
            <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-muted-foreground">Processing payment…</span>
          </div>
        ) : paypalClientId ? (
          <PayPalScriptProvider
            options={{ clientId: paypalClientId, currency: "USD", intent: "capture" }}
          >
            <PayPalButtons
              style={{ layout: "vertical", color: "gold", shape: "rect", label: "pay", height: 48 }}
              createOrder={createOrder}
              onApprove={onApprove}
              onError={onError}
            />
          </PayPalScriptProvider>
        ) : (
          <div className="flex items-center justify-center py-6">
            <div className="w-5 h-5 border-2 border-border border-t-primary rounded-full animate-spin" />
          </div>
        )}

        <p className="text-center text-xs text-muted-foreground">
          Secured by PayPal · 256-bit encryption · No card stored on our servers
        </p>
      </div>

      <div className="text-center">
        <Button variant="ghost" asChild className="text-muted-foreground">
          <Link href="/dashboard">← Back to Dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
