import { Link } from "wouter";
import { Activity, ArrowRight, TrendingUp, Target, Database } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col">
      <header className="border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center border border-primary/30">
              <Activity className="w-5 h-5 text-primary" />
            </div>
            <span className="font-bold text-xl tracking-tight text-white">
              urbanprops
            </span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/sign-in" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Sign In
            </Link>
            <Link href="/sign-up" className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90">
              Get Started
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center">
        <div className="container mx-auto px-4 py-20 md:py-32">
          <div className="max-w-3xl mx-auto text-center space-y-8">
            <div className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-sm text-primary">
              <span className="flex h-2 w-2 rounded-full bg-primary mr-2 animate-pulse"></span>
              Live data from NBA, NFL, MLB & WNBA
            </div>
            
            <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-white">
              The sharpest tool for <span className="text-primary">player props</span>
            </h1>
            
            <p className="text-xl text-muted-foreground leading-relaxed">
              Stop guessing. Start calculating. UrbanProps gives you the mathematical edge with deep historical data, calculated hit probabilities, and live trend analysis.
            </p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
              <Link href="/sign-up" className="inline-flex h-12 items-center justify-center rounded-md bg-primary px-8 text-base font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 w-full sm:w-auto gap-2">
                Start Analyzing <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-16 mt-16 border-t border-border/40 text-left">
              <div className="p-6 rounded-xl bg-card border border-border">
                <Target className="w-10 h-10 text-primary mb-4" />
                <h3 className="text-lg font-bold text-white mb-2">Hit Probabilities</h3>
                <p className="text-muted-foreground">Mathematical calculations for over/under hit rates across multiple game windows.</p>
              </div>
              <div className="p-6 rounded-xl bg-card border border-border">
                <TrendingUp className="w-10 h-10 text-primary mb-4" />
                <h3 className="text-lg font-bold text-white mb-2">Trend Analysis</h3>
                <p className="text-muted-foreground">Visualize player performance against current lines to spot the edge before lines move.</p>
              </div>
              <div className="p-6 rounded-xl bg-card border border-border">
                <Database className="w-10 h-10 text-primary mb-4" />
                <h3 className="text-lg font-bold text-white mb-2">Deep Game Logs</h3>
                <p className="text-muted-foreground">Access comprehensive recent game logs with situational context for every player.</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}