import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  FileBarChart,
  LineChart,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { WealthCatalystLogo } from "@/components/wealth-catalyst-logo";
import heroImage from "@/assets/hero-cfo.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Wealth Catalyst — 24×7 Autonomous AI Financial Intelligence" },
      {
        name: "description",
        content:
          "Forecast cash flow, catch expense anomalies, predict late invoices and get board-grade financial advice from a multi-agent AI CFO built for high-growth businesses.",
      },
      { property: "og:title", content: "Wealth Catalyst — Autonomous Financial Intelligence" },
      {
        property: "og:description",
        content:
          "A multi-agent AI financial intelligence platform that forecasts cash flow, detects anomalies and recommends high-conviction moves.",
      },
    ],
  }),
  component: Landing,
});

const AGENTS = [
  {
    icon: Wallet,
    name: "Cash Flow Agent",
    detail: "Trend + seasonality forecasting with a 3-month confidence band and live runway calculation.",
  },
  {
    icon: AlertTriangle,
    name: "Expense Intelligence Agent",
    detail: "Per-category z-score outliers, duplicate payment detection and spend drift monitors.",
  },
  {
    icon: ReceiptText,
    name: "Invoice & Receivables Agent",
    detail: "Predicts payment defaults and delays using historical customer settlement patterns.",
  },
  {
    icon: ShieldCheck,
    name: "Business Health Agent",
    detail: "Weighted 5-factor solvency and growth scoring with a monthly A–E institutional grade.",
  },
  {
    icon: FileBarChart,
    name: "Tax & Compliance Agent",
    detail: "Quarterly GST liability, input credit reconciliation and calendar alerts.",
  },
  {
    icon: BrainCircuit,
    name: "Strategic Advisor Agent",
    detail: "Synthesizes multi-agent signals into ranked, high-leverage strategic moves for the board.",
  },
];

function Landing() {
  return (
    <div className="min-h-screen canvas-gradient selection:bg-primary/20 selection:text-primary">
      {/* Stripe-style Navigation Header */}
      <header className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between px-5">
        <Link to="/" className="flex items-center">
          <WealthCatalystLogo size="md" />
        </Link>
        <div className="flex items-center gap-3">
          <Link to="/chat">
            <Button variant="ghost" className="text-sm font-medium">
              Ask AI
            </Button>
          </Link>
          <Link to="/dashboard">
            <Button variant="default" className="text-sm">
              Launch Console
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 pb-24">
        {/* Hero Section */}
        <section className="grid items-center gap-12 py-10 lg:grid-cols-[1.1fr_0.9fr] lg:py-16">
          <div className="animate-rise">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1 text-xs font-semibold text-primary shadow-[0_0_16px_rgba(212,175,55,0.15)]">
              <Sparkles className="size-3.5 text-primary" />
              <span>Multi-Agent Financial Operating System</span>
            </div>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-6xl text-foreground">
              Institutional-grade financial intelligence,{" "}
              <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 bg-clip-text text-transparent">
                automated.
              </span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
              Wealth Catalyst unifies your revenue, expenses, invoices, and working capital. Six autonomous
              specialist agents forecast liquidity, preempt margin squeeze, and steer strategic capital decisions in real time.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/dashboard">
                <Button size="lg" className="gap-2 text-sm font-semibold">
                  Open Financial Dashboard <ArrowRight className="size-4" />
                </Button>
              </Link>
              <Link to="/chat">
                <Button size="lg" variant="outline" className="text-sm font-medium">
                  Consult Autonomous CFO
                </Button>
              </Link>
            </div>

            <dl className="mt-10 grid grid-cols-3 gap-4 border-t border-border/80 pt-6">
              {[
                { k: "94.2%", v: "Forecast Accuracy" },
                { k: "A–E", v: "Institutional Rating" },
                { k: "24×7", v: "Continuous Surveillance" },
              ].map((item) => (
                <div key={item.k}>
                  <dt className="num text-xl font-bold text-foreground">{item.k}</dt>
                  <dd className="text-xs text-muted-foreground mt-0.5">{item.v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="animate-rise relative">
            {/* Ambient Gold Glow backdrop */}
            <div className="absolute -inset-1 rounded-3xl bg-gradient-to-tr from-amber-400/20 via-transparent to-amber-500/10 blur-xl -z-10" />
            <div className="overflow-hidden rounded-2xl border border-border/90 bg-card shadow-[0_16px_50px_-12px_rgba(0,0,0,0.5)]">
              <img
                src={heroImage}
                alt="Wealth Catalyst financial intelligence console preview"
                className="w-full object-cover transition-transform duration-500 hover:scale-[1.01]"
                loading="eager"
              />
            </div>
          </div>
        </section>

        {/* Specialized Agents Architecture Grid */}
        <section className="mt-12">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">Autonomous Agent Architecture</span>
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">A dedicated syndicate of financial specialists</h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Every agent continuously monitors a critical vertical of your enterprise, cross-sharing predictive models for holistic capital optimization.
            </p>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {AGENTS.map((agent) => (
              <article
                key={agent.name}
                className="surface group relative p-5 transition-all duration-300 hover:border-primary/40 hover:shadow-[0_4px_24px_-4px_rgba(212,175,55,0.12)] hover:-translate-y-0.5"
              >
                <div className="flex items-center justify-between">
                  <span className="grid size-10 place-items-center rounded-xl bg-primary/10 border border-primary/20 text-primary transition-colors group-hover:bg-primary/15">
                    <agent.icon className="size-5 text-amber-400" />
                  </span>
                  <span className="text-[10px] uppercase font-mono tracking-wider text-muted-foreground">Live</span>
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-foreground group-hover:text-primary transition-colors">
                  {agent.name}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {agent.detail}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Call to action section */}
        <section className="surface-gold mt-16 flex flex-wrap items-center justify-between gap-6 p-8 relative overflow-hidden">
          <div className="max-w-lg">
            <div className="inline-flex size-9 items-center justify-center rounded-lg bg-amber-400/20 text-amber-400 mb-3 border border-amber-400/30">
              <LineChart className="size-5" />
            </div>
            <h2 className="text-xl font-bold text-foreground">Gain complete command over runway & working capital</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Explore Wealth Catalyst with our comprehensive Geosense enterprise simulation or connect your live ledger.
            </p>
          </div>
          <Link to="/dashboard">
            <Button size="lg" className="gap-2 font-semibold">
              Enter Workspace <ArrowRight className="size-4" />
            </Button>
          </Link>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/80 py-8 text-center text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 sm:flex-row">
          <WealthCatalystLogo size="sm" />
          <span>Wealth Catalyst &copy; {new Date().getFullYear()} — Autonomous Financial Intelligence for Growing Enterprises.</span>
        </div>
      </footer>
    </div>
  );
}
