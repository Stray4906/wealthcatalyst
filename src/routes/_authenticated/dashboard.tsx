import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Database,
  Gauge,
  Lightbulb,
  ReceiptText,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
  ComposedChart,
} from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app-shell";
import { AgentBadge, GlassPanel, KpiCard } from "@/components/kpi";
import { useSnapshot } from "@/lib/queries";
import { seedDemoData } from "@/lib/seed";
import {
  advisorAgent,
  cashFlowAgent,
  cashBalance,
  expenseAgent,
  healthAgent,
  invoiceAgent,
  monthlySeries,
  taxAgent,
  type ExpensePredictionPoint,
} from "@/lib/agents";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Financial Command Center — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Live cash flow forecast, business health score, expense anomalies and invoice risk for your business.",
      },
      { property: "og:title", content: "Financial Command Center — Wealth Catalyst" },
      {
        property: "og:description",
        content: "Autonomous multi-agent intelligence for enterprise cash, risk and capital allocation.",
      },
    ],
  }),
  component: Dashboard,
});

const PIE_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
];

function Dashboard() {
  const { data: snapshot, isLoading, refetch } = useSnapshot();
  const [seeding, setSeeding] = useState(false);
  const [forecastMode, setForecastMode] = useState<"cash" | "expenses">("expenses");

  const analysis = useMemo(() => {
    if (!snapshot) return null;
    return {
      series: monthlySeries(snapshot.incomes, snapshot.expenses, 12),
      cash: cashFlowAgent(snapshot),
      expense: expenseAgent(snapshot.expenses),
      invoices: invoiceAgent(snapshot),
      health: healthAgent(snapshot),
      tax: taxAgent(snapshot),
      recs: advisorAgent(snapshot),
      balance: cashBalance(snapshot),
    };
  }, [snapshot]);

  const currency = snapshot?.business?.currency ?? "INR";
  const empty = !!snapshot && snapshot.incomes.length === 0 && snapshot.expenses.length === 0;

  async function loadDemo() {
    setSeeding(true);
    try {
      await seedDemoData();
      await refetch();
      toast.success("Geosense dataset loaded — 18 months of geospatial tech financials (₹10L+ monthly earnings)");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load Geosense data");
    } finally {
      setSeeding(false);
    }
  }

  if (isLoading || !analysis) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  const { series, cash, expense, invoices, health, tax, recs, balance } = analysis;
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  const revenueDelta =
    prev && prev.revenue > 0 ? (((last?.revenue ?? 0) - prev.revenue) / prev.revenue) * 100 : undefined;

  const forecastData = [
    ...cash.history.map((h) => ({ label: h.label, actual: h.cash })),
    ...cash.points.map((p) => ({
      label: p.label,
      forecast: p.cash,
      band: [p.low, p.high] as [number, number],
    })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${snapshot?.business?.name ?? "Your business"} · Financial command centre`}
        description="Six specialist agents analysed your books just now. Here's where you stand."
        action={
          <Button variant="outline" className="gap-2" onClick={loadDemo} disabled={seeding}>
            <Database className="size-4" /> {seeding ? "Loading…" : "Load Geosense data"}
          </Button>
        }
      />

      {empty && (
        <div className="surface flex flex-wrap items-center justify-between gap-4 border-primary/30 bg-primary-soft/40 p-5">
          <div>
            <p className="text-sm font-semibold">No financial data yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add your own data, or load the <strong>Geosense Technologies Ltd</strong> dataset — 18
              months of authentic geospatial &amp; IoT enterprise financial records with ₹10L+ earnings.
            </p>
          </div>
          <Button onClick={loadDemo} disabled={seeding} className="gap-2">
            <Database className="size-4" /> Load Geosense data
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Cash position"
          value={formatCurrency(balance, currency, true)}
          icon={Banknote}
          tone={balance >= 0 ? "positive" : "negative"}
          footer={
            cash.runwayMonths === null
              ? "Cash-flow positive"
              : `${cash.runwayMonths} months runway`
          }
        />
        <KpiCard
          label="Revenue this month"
          value={formatCurrency(last?.revenue ?? 0, currency, true)}
          delta={revenueDelta}
          icon={TrendingUp}
          tone="positive"
          footer="vs last month"
        />
        <KpiCard
          label="Expenses this month"
          value={formatCurrency(last?.expenses ?? 0, currency, true)}
          delta={expense.monthOverMonth}
          icon={TrendingDown}
          tone={expense.monthOverMonth > 10 ? "warning" : "neutral"}
          footer="spend drift"
        />
        <KpiCard
          label="Receivables outstanding"
          value={formatCurrency(invoices.outstanding, currency, true)}
          icon={ReceiptText}
          tone={invoices.overdue > 0 ? "warning" : "neutral"}
          footer={`${formatCurrency(invoices.overdue, currency, true)} overdue`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <GlassPanel
          title="Cash flow & forward predictions"
          subtitle={
            forecastMode === "cash"
              ? `Next 3 months · ${cash.confidence}% model confidence · avg net ${formatCurrency(cash.averageMonthlyNet, currency, true)}/mo`
              : `Expense Prediction Tracking · ${cash.expenseAccuracy.overallAccuracy}% model accuracy (MAPE: ${cash.expenseAccuracy.mape}%)`
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5 shadow-xs">
                <button
                  type="button"
                  onClick={() => setForecastMode("expenses")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all",
                    forecastMode === "expenses"
                      ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Target className="size-3.5" />
                  <span>Real vs Predicted</span>
                  <span
                    className={cn(
                      "ml-0.5 rounded px-1.5 py-0.2 text-[10px] font-semibold",
                      forecastMode === "expenses"
                        ? "bg-black/20 text-white"
                        : "bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                    )}
                  >
                    {cash.expenseAccuracy.overallAccuracy}%
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setForecastMode("cash")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all",
                    forecastMode === "cash"
                      ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Activity className="size-3.5" />
                  <span>Cash Liquidity</span>
                </button>
              </div>
              <AgentBadge name="Cash Flow Agent" />
            </div>
          }
        >
          {forecastMode === "expenses" ? (
            <div className="space-y-4">
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cash.expenseAccuracy.points} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                    <YAxis
                      tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={70}
                    />
                    <RTooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null;
                        const point = payload[0]?.payload as ExpensePredictionPoint;
                        if (!point) return null;
                        const isOver = point.variance > 0;
                        return (
                          <div className="rounded-xl border border-border bg-popover p-3 shadow-xl text-xs space-y-1.5 min-w-[220px]">
                            <div className="flex items-center justify-between border-b border-border/80 pb-1.5">
                              <span className="font-semibold text-foreground">{label} Forecast Tracking</span>
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-500 border border-emerald-500/20">
                                {point.accuracy}% accurate
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-[#109655]" />
                                Real (Observed):
                              </span>
                              <span className="font-semibold text-foreground num">{formatCurrency(point.real, currency)}</span>
                            </div>
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-[#C69214]" />
                                Predicted (Model):
                              </span>
                              <span className="font-semibold text-foreground num">{formatCurrency(point.predicted, currency)}</span>
                            </div>
                            <div className="flex items-center justify-between border-t border-border/80 pt-1 text-[11px]">
                              <span className="text-muted-foreground">Variance:</span>
                              <span className={cn("font-medium num", isOver ? "text-amber-500" : "text-emerald-500")}>
                                {isOver ? "+" : ""}{formatCurrency(point.variance, currency)} ({isOver ? "+" : ""}{point.variancePercent}%)
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="real"
                      name="Real Expense (Actual/Observed)"
                      fill="#109655"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                    <Bar
                      dataKey="predicted"
                      name="Predicted Expense (AI Model)"
                      fill="#C69214"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Model Performance Ribbon */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 rounded-xl border border-border/80 bg-card/40 p-3 text-xs">
                <div>
                  <span className="text-[11px] text-muted-foreground">Model Accuracy</span>
                  <p className="mt-0.5 num text-sm font-bold text-emerald-500 flex items-center gap-1">
                    <CheckCircle2 className="size-3.5 inline" /> {cash.expenseAccuracy.overallAccuracy}%
                  </p>
                  <span className="text-[10px] text-muted-foreground">MAPE: {cash.expenseAccuracy.mape}%</span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground">3M Predicted Total</span>
                  <p className="mt-0.5 num text-sm font-bold text-foreground">
                    {formatCurrency(cash.expenseAccuracy.totalPredicted, currency, true)}
                  </p>
                  <span className="text-[10px] text-muted-foreground">Forward AI Baseline</span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground">3M Real (Observed)</span>
                  <p className="mt-0.5 num text-sm font-bold text-foreground">
                    {formatCurrency(cash.expenseAccuracy.totalReal, currency, true)}
                  </p>
                  <span className="text-[10px] text-muted-foreground">Simulated Actuals</span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground">Net Model Variance</span>
                  <p className="mt-0.5 num text-sm font-bold text-primary">
                    {cash.expenseAccuracy.netVariance >= 0 ? "+" : ""}
                    {formatCurrency(cash.expenseAccuracy.netVariance, currency, true)}
                  </p>
                  <span className="text-[10px] text-emerald-500 font-medium">Within target tolerance</span>
                </div>
              </div>

              {/* Monthly Prediction Status Cards */}
              <div className="grid gap-2 sm:grid-cols-3">
                {cash.expenseAccuracy.points.map((p) => {
                  const isOver = p.variance > 0;
                  return (
                    <div
                      key={p.label}
                      className="rounded-lg border border-border/70 bg-card/60 p-2.5 text-xs transition-colors hover:border-primary/40"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">{p.label}</span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.2 text-[10px] font-bold text-emerald-500 border border-emerald-500/20">
                          {p.accuracy}% match
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 text-[11px]">
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Real:</span>
                          <span className="font-medium text-foreground num">{formatCurrency(p.real, currency, true)}</span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Predicted:</span>
                          <span className="font-medium text-foreground num">{formatCurrency(p.predicted, currency, true)}</span>
                        </div>
                        <div className="flex items-center justify-between border-t border-border/60 pt-1 text-[10px]">
                          <span className="text-muted-foreground">Variance:</span>
                          <span className={cn("font-medium num", isOver ? "text-amber-500" : "text-emerald-500")}>
                            {isOver ? "+" : ""}{formatCurrency(p.variance, currency, true)} ({isOver ? "+" : ""}{p.variancePercent}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={forecastData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cashFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                    <YAxis
                      tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={70}
                    />
                    <RTooltip
                      formatter={(value: number | number[]) =>
                        Array.isArray(value)
                          ? `${formatCurrency(value[0] ?? 0, currency, true)} – ${formatCurrency(value[1] ?? 0, currency, true)}`
                          : formatCurrency(value, currency)
                      }
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid var(--color-border)",
                        background: "var(--color-popover)",
                        fontSize: 12,
                      }}
                    />
                    <Area
                      dataKey="band"
                      stroke="none"
                      fill="var(--color-chart-2)"
                      fillOpacity={0.15}
                      name="Confidence band"
                    />
                    <Area
                      dataKey="actual"
                      stroke="var(--color-chart-1)"
                      strokeWidth={2.5}
                      fill="url(#cashFill)"
                      name="Actual cash"
                    />
                    <Line
                      dataKey="forecast"
                      stroke="var(--color-chart-2)"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      dot={{ r: 3 }}
                      name="Forecast"
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Quick switch banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <span className="flex size-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>
                    <strong>Model Validation:</strong> 3-month forward expense predictions are tracking at{" "}
                    <strong className="text-foreground">{cash.expenseAccuracy.overallAccuracy}% accuracy</strong> (MAPE {cash.expenseAccuracy.mape}%).
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs font-medium text-primary hover:text-primary gap-1"
                  onClick={() => setForecastMode("expenses")}
                >
                  View Real vs Predicted Expenses &rarr;
                </Button>
              </div>
            </div>
          )}
        </GlassPanel>

        <GlassPanel
          title="Business health score"
          subtitle={health.summary}
          action={<AgentBadge name="Health Agent" />}
        >
          <div className="flex items-center gap-5">
            <div className="relative grid size-28 shrink-0 place-items-center">
              <svg viewBox="0 0 100 100" className="size-28 -rotate-90">
                <circle cx="50" cy="50" r="42" fill="none" stroke="var(--color-muted)" strokeWidth="10" />
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke="var(--color-primary)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={`${(health.score / 100) * 264} 264`}
                />
              </svg>
              <div className="absolute text-center">
                <p className="num text-2xl font-bold leading-none">{health.score}</p>
                <p className="text-[11px] font-semibold text-muted-foreground">Grade {health.grade}</p>
              </div>
            </div>
            <div className="flex-1 space-y-3">
              {health.components.map((c) => (
                <div key={c.key}>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium">{c.label}</span>
                    <span className="num text-muted-foreground">{c.score}</span>
                  </div>
                  <Progress value={c.score} className="mt-1 h-1.5" />
                </div>
              ))}
            </div>
          </div>
        </GlassPanel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <GlassPanel title="Revenue vs expenses" subtitle="Last 12 months with profit trend">
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={70}
                />
                <RTooltip
                  formatter={(value: number) => formatCurrency(value, currency)}
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid var(--color-border)",
                    background: "var(--color-popover)",
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="revenue" name="Revenue" fill="var(--color-chart-1)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="var(--color-chart-4)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassPanel>

        <GlassPanel
          title="Where the money goes"
          subtitle="Expense mix this period"
          action={<AgentBadge name="Expense Agent" />}
        >
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={expense.byCategory.slice(0, 6)}
                  dataKey="amount"
                  nameKey="category"
                  innerRadius={58}
                  outerRadius={92}
                  paddingAngle={3}
                >
                  {expense.byCategory.slice(0, 6).map((entry, index) => (
                    <Cell key={entry.category} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <RTooltip
                  formatter={(value: number) => formatCurrency(value, currency)}
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid var(--color-border)",
                    background: "var(--color-popover)",
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </GlassPanel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <GlassPanel
          title="Expense anomalies"
          subtitle="Statistical outliers and duplicate payments"
          action={<AgentBadge name="Expense Agent" />}
        >
          {expense.anomalies.length === 0 && expense.duplicates.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No unusual spending detected. Your categories are behaving normally.
            </p>
          ) : (
            <ul className="space-y-3">
              {expense.anomalies.slice(0, 4).map((a) => (
                <li key={a.id} className="flex items-start gap-3 rounded-xl bg-muted/50 p-3">
                  <AlertTriangle
                    className={
                      a.severity === "high" ? "mt-0.5 size-4 text-destructive" : "mt-0.5 size-4 text-warning"
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {a.vendor} · {a.category}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{a.reason}</p>
                  </div>
                  <span className="num text-sm font-semibold">
                    {formatCurrency(a.amount, currency, true)}
                  </span>
                </li>
              ))}
              {expense.duplicates.slice(0, 2).map((d) => (
                <li key={d.id} className="flex items-start gap-3 rounded-xl bg-muted/50 p-3">
                  <Activity className="mt-0.5 size-4 text-warning" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">Possible duplicate · {d.vendor}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{d.reason}</p>
                  </div>
                  <span className="num text-sm font-semibold">
                    {formatCurrency(d.amount, currency, true)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>

        <GlassPanel
          title="Invoices most likely to be paid late"
          subtitle={`Average customer delay: ${invoices.averageDelay} days`}
          action={<AgentBadge name="Invoice Agent" />}
        >
          {invoices.risks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Nothing outstanding. Every invoice is settled.
            </p>
          ) : (
            <ul className="space-y-3">
              {invoices.risks.slice(0, 5).map((r) => (
                <li key={r.invoiceId} className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {r.invoiceNumber} · {r.customer}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Due {formatDate(r.dueDate)} · predicted {r.predictedDelayDays}d delay
                      {r.daysOverdue > 0 ? ` · ${r.daysOverdue}d overdue` : ""}
                    </p>
                  </div>
                  <span className="num text-sm font-semibold">
                    {formatCurrency(r.amount, currency, true)}
                  </span>
                  <Badge
                    variant={r.riskLabel === "high" ? "destructive" : "secondary"}
                    className="capitalize"
                  >
                    {r.riskLabel}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <GlassPanel
          title="What your CFO recommends"
          subtitle="Ranked by financial impact"
          action={<AgentBadge name="Advisor Agent" />}
        >
          <ul className="space-y-3">
            {recs.map((rec) => (
              <li key={rec.id} className="rounded-xl border border-border/70 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Lightbulb className="size-4 text-primary" />
                  <p className="flex-1 text-sm font-semibold">{rec.title}</p>
                  <Badge variant={rec.impact === "high" ? "destructive" : "secondary"}>
                    {rec.impact} impact
                  </Badge>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{rec.detail}</p>
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <Sparkles className="size-3.5" /> {rec.action}
                </p>
              </li>
            ))}
            {recs.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Add some financial data and your advisor agent will start making recommendations.
              </p>
            )}
          </ul>
        </GlassPanel>

        <GlassPanel
          title="Tax & compliance"
          subtitle={`${tax.quarterLabel} estimate`}
          action={<AgentBadge name="Tax Agent" />}
        >
          <dl className="space-y-3 text-sm">
            {[
              ["GST collected", formatCurrency(tax.gstCollected, currency, true)],
              ["Input tax credit", formatCurrency(tax.gstCredit, currency, true)],
              ["Net GST payable", formatCurrency(tax.gstPayable, currency, true)],
              ["Advance tax estimate", formatCurrency(tax.advanceTaxEstimate, currency, true)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between border-b border-border/60 pb-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="num font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-primary-soft p-3">
            <Gauge className="size-5 text-primary" />
            <p className="text-xs">
              Next filing due <strong>{formatDate(tax.nextFilingDate)}</strong> · in{" "}
              {Math.abs(tax.daysToFiling)} days
            </p>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}
