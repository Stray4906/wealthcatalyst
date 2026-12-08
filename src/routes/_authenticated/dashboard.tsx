import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarRange,
  Database,
  Gauge,
  Layers,
  Lightbulb,
  ReceiptText,
  RotateCcw,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { AgentBadge, GlassPanel, KpiCard } from "@/components/kpi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  advisorAgent,
  applyAccountingBasis,
  buildDashboardTelemetry,
  cashFlowAgent,
  expenseAgent,
  healthAgent,
  invoiceAgent,
  taxAgent,
  type AccountingBasis,
  type BacktestPoint,
  type DashboardChartPoint,
  type DashboardPeriod,
  type ForecastPoint,
  type MonthlyAnomalyPin,
  type WaterfallStep,
} from "@/lib/agents";
import { formatCurrency, formatDate } from "@/lib/format";
import { useSnapshot } from "@/lib/queries";
import { seedDemoData } from "@/lib/seed";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace-context";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Financial Command Center — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Live cash flow forecast, business health score, cash bridge waterfall, expense anomalies and invoice risk.",
      },
      { property: "og:title", content: "Financial Command Center — Wealth Catalyst" },
      {
        property: "og:description",
        content:
          "Autonomous multi-agent intelligence for enterprise cash, risk and capital allocation.",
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

const PERIOD_OPTIONS: { value: DashboardPeriod; label: string }[] = [
  { value: "MTD", label: "MTD" },
  { value: "QTD", label: "QTD" },
  { value: "FYTD", label: "FYTD" },
  { value: "12M", label: "12M" },
];

const BASIS_OPTIONS: { value: AccountingBasis; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "accrual", label: "Accrual" },
];

type DrawerKind = "cash" | "revenue" | "expenses" | "receivables" | null;

type WaterfallChartRow = WaterfallStep & {
  displayRange: [number, number];
};

function healthStrokeColor(grade: string): string {
  if (grade === "A") return "var(--color-success)";
  if (grade === "B") return "var(--color-primary)";
  if (grade === "C") return "var(--color-warning)";
  return "var(--color-destructive)";
}

function waterfallBarFill(kind: WaterfallStep["kind"]): string {
  switch (kind) {
    case "inflow":
      return "var(--color-chart-3)";
    case "outflow":
      return "var(--color-destructive)";
    case "tax":
      return "var(--color-warning)";
    default:
      return "var(--color-chart-4)";
  }
}

function AnomalyMarkerDot({
  cx,
  cy,
  payload,
  currency,
  onInspectVendor,
}: {
  cx?: number | undefined;
  cy?: number | undefined;
  payload?: (DashboardChartPoint & { pinAnchor?: number }) | undefined;
  currency: string;
  onInspectVendor: (vendor: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const pin = payload?.anomalyPin;

  if (
    !pin ||
    cx === undefined ||
    cy === undefined ||
    !Number.isFinite(cx) ||
    !Number.isFinite(cy)
  ) {
    return <g />;
  }

  const isHigh = pin.maxSeverity === "high";
  const primary = pin.items[0];
  const pinY = Math.max(2, cy - 30);

  return (
    <foreignObject x={cx - 14} y={pinY} width={28} height={28} className="overflow-visible">
      <HoverCard open={open} onOpenChange={setOpen} openDelay={60} closeDelay={150}>
        <HoverCardTrigger asChild>
          <button
            type="button"
            aria-label={`${pin.monthLabel}: ${pin.items.length} flagged expense${pin.items.length === 1 ? "" : "s"}`}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((prev) => !prev);
            }}
            onMouseMove={(e) => e.stopPropagation()}
            className={cn(
              "relative grid size-7 place-items-center rounded-full border shadow-sm transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
              isHigh
                ? "border-destructive/60 bg-destructive/15 text-destructive"
                : "border-warning/70 bg-warning/20 text-warning",
            )}
          >
            <AlertTriangle className="size-3.5" />
            {pin.items.length > 1 && (
              <span className="absolute -right-1 -top-1 grid size-3.5 place-items-center rounded-full bg-foreground text-[9px] font-bold text-background">
                {pin.items.length}
              </span>
            )}
          </button>
        </HoverCardTrigger>
        <HoverCardContent
          side="top"
          align="center"
          sideOffset={8}
          collisionPadding={12}
          className="w-72 border-border bg-popover p-3.5 text-popover-foreground shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/80 pb-2">
            <div>
              <p className="text-xs font-semibold text-foreground">
                {pin.monthLabel} · Expense Signal
              </p>
              <p className="text-[11px] text-muted-foreground">
                {pin.items.length} {pin.items.length === 1 ? "flag" : "flags"} detected
              </p>
            </div>
            <Badge
              variant={isHigh ? "destructive" : "secondary"}
              className="text-[10px] capitalize"
            >
              {pin.maxSeverity}
            </Badge>
          </div>

          <div className="mt-2.5 space-y-2.5">
            {pin.items.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-border/70 bg-muted/40 p-2.5 text-xs space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-foreground leading-snug">{item.vendor}</span>
                  <span className="num shrink-0 font-bold text-foreground">
                    {formatCurrency(item.amount, currency)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {item.kind === "duplicate" ? (
                    <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-semibold text-destructive">
                      Duplicate · 2× in 7d
                    </span>
                  ) : (
                    <span className="rounded bg-warning/15 px-1.5 py-0.5 font-semibold text-warning">
                      z = {item.deviation?.toFixed(1) ?? "—"}σ
                    </span>
                  )}
                  <span className="text-muted-foreground">{item.category}</span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">{item.reason}</p>
              </div>
            ))}
          </div>

          {primary && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3 h-8 w-full justify-between text-xs font-semibold"
              onClick={() => {
                setOpen(false);
                onInspectVendor(primary.vendor);
              }}
            >
              <span>
                {primary.kind === "duplicate" ? "Review duplicate" : "Inspect flagged expense"}
              </span>
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </HoverCardContent>
      </HoverCard>
    </foreignObject>
  );
}

function Dashboard() {
  const navigate = useNavigate();
  const { data: snapshot, isLoading, refetch } = useSnapshot();
  const { mode, organizationId, userId, role, roleView, canWrite } = useWorkspace();

  const [period, setPeriod] = useState<DashboardPeriod>("MTD");
  const [basis, setBasis] = useState<AccountingBasis>("cash");
  const [selectedBridgeMonth, setSelectedBridgeMonth] = useState<string | null>(null);
  const [waterfallZeroBase, setWaterfallZeroBase] = useState(false);

  const [seeding, setSeeding] = useState(false);
  const [forecastMode, setForecastMode] = useState<"forecast" | "backtest">("forecast");
  const [backtestMetric, setBacktestMetric] = useState<"spend" | "revenue">("spend");
  const [activeDrawer, setActiveDrawer] = useState<DrawerKind>(null);

  const analysis = useMemo(() => {
    if (!snapshot) return null;
    const basisSnap = applyAccountingBasis(snapshot, basis);
    const telemetry = buildDashboardTelemetry(
      snapshot,
      period,
      basis,
      new Date(),
      selectedBridgeMonth ?? undefined,
    );
    return {
      telemetry,
      cash: cashFlowAgent(snapshot),
      expense: expenseAgent(snapshot.expenses),
      invoices: invoiceAgent(snapshot),
      health: healthAgent(basisSnap),
      tax: taxAgent(basisSnap),
      recs: advisorAgent(snapshot),
    };
  }, [snapshot, period, basis, selectedBridgeMonth]);

  const currency = snapshot?.business?.currency ?? "INR";
  const empty = !!snapshot && snapshot.incomes.length === 0 && snapshot.expenses.length === 0;

  function navigateToRoute(to: string, search?: Record<string, string>) {
    if (to === "/expenses") {
      void navigate({ to: "/expenses", search: search ?? {} });
      return;
    }
    if (to === "/invoices") {
      void navigate({ to: "/invoices", search: search ?? {} });
      return;
    }
    if (to === "/income") {
      void navigate({ to: "/income" });
      return;
    }
    if (to === "/scenarios") {
      void navigate({ to: "/scenarios" });
      return;
    }
    if (to === "/reports") {
      void navigate({ to: "/reports" });
      return;
    }
    void navigate({ to: "/dashboard" });
  }

  async function loadDemo() {
    setSeeding(true);
    try {
      await seedDemoData({ mode, organizationId, userId, role });
      await refetch();
      toast.success("Sample dataset loaded — 18 months of financial history ready to explore");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load sample dataset");
    } finally {
      setSeeding(false);
    }
  }

  if (isLoading || !analysis) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-36 w-full rounded-2xl" />
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-12">
          <Skeleton className="h-96 w-full rounded-2xl xl:col-span-8" />
          <Skeleton className="h-96 w-full rounded-2xl xl:col-span-4" />
        </div>
      </div>
    );
  }

  const { telemetry, cash, expense, invoices, health, tax, recs } = analysis;
  const totalExpectedAr = cash.points.reduce((acc, p) => acc + p.expectedReceivables, 0);

  const forecastData = [
    ...cash.history.map((h) => ({ label: h.label, actual: h.cash })),
    ...cash.points.map((p) => ({
      label: p.label,
      forecast: p.cash,
      band: [p.low, p.high] as [number, number],
      predictedRevenue: p.predictedRevenue,
      predictedExpenses: p.predictedExpenses,
      expectedReceivables: p.expectedReceivables,
    })),
  ];

  // Prepare waterfall chart scaling so floating cash steps remain crisp even when opening cash is large
  const bridge = telemetry.cashBridge;
  const flowJoints = bridge.steps.slice(1, 5).flatMap((s) => [s.start, s.end]);
  const minJoint = flowJoints.length ? Math.min(...flowJoints) : 0;
  const maxJoint = flowJoints.length ? Math.max(...flowJoints) : 0;
  const jointSpan = Math.max(1, maxJoint - minJoint);
  const canFocusWaterfall =
    bridge.openingCash > 0 && minJoint > 0 && jointSpan < bridge.openingCash * 0.45;
  const useFocusedScale = canFocusWaterfall && !waterfallZeroBase;
  const waterfallYMin = useFocusedScale
    ? Math.max(0, Math.floor(minJoint - jointSpan * 0.35))
    : Math.min(0, ...bridge.steps.flatMap((s) => [s.start, s.end]));

  const waterfallData: WaterfallChartRow[] = bridge.steps.map((step) => ({
    ...step,
    displayRange:
      step.kind === "total" && useFocusedScale
        ? [Math.max(waterfallYMin, step.range[0]), Math.max(waterfallYMin, step.range[1])]
        : step.range,
  }));

  // Monthly chart augmented with anomaly marker anchor above max bar height
  const monthlyChartData = telemetry.monthlyChart.map((row) => ({
    ...row,
    pinAnchor: row.anomalyPin ? Math.max(row.revenue, row.expenses) : undefined,
  }));

  const periodExpenseMix = telemetry.expensesByCategory.slice(0, 6);

  const roleDescription =
    roleView === "accountant"
      ? "Accountant view — prioritizing expense anomalies, duplicate checks, and open receivables."
      : roleView === "ca"
        ? "CA audit view — highlighting GST compliance, input tax credit, health score, and forecast backtests."
        : "Six specialist agents analysed your books just now. Filter period or accounting basis below.";

  const formatCompactCurrency = (n: number) => formatCurrency(n, currency, true);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${snapshot?.business?.name ?? "Your business"} · Financial command centre`}
        description={roleDescription}
      />

      {/* Global Period & Accounting Basis Control Strip */}
      <div className="surface flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1 font-semibold text-primary">
            <CalendarRange className="size-3.5" />
            {telemetry.bounds.rangeLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-muted-foreground">
            <Layers className="size-3.5 text-primary" />
            {basis === "cash"
              ? "Cash basis · settled receipts"
              : `Accrual basis · +${formatCurrency(telemetry.accruedOpenReceivables, currency, true)} open AR billed`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Period</span>
            <ToggleGroup
              type="single"
              value={period}
              onValueChange={(val) => {
                if (val === "MTD" || val === "QTD" || val === "FYTD" || val === "12M") {
                  setPeriod(val);
                  setSelectedBridgeMonth(null);
                }
              }}
              aria-label="Timeframe filter"
              className="rounded-lg border border-border bg-muted/60 p-0.5 gap-0.5"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <ToggleGroupItem
                  key={opt.value}
                  value={opt.value}
                  size="sm"
                  className="h-7 rounded-md px-2.5 text-xs font-medium text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:font-semibold data-[state=on]:shadow-2xs"
                >
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Basis</span>
            <ToggleGroup
              type="single"
              value={basis}
              onValueChange={(val) => {
                if (val === "cash" || val === "accrual") {
                  setBasis(val);
                }
              }}
              aria-label="Accounting basis filter"
              className="rounded-lg border border-border bg-muted/60 p-0.5 gap-0.5"
            >
              {BASIS_OPTIONS.map((opt) => (
                <ToggleGroupItem
                  key={opt.value}
                  value={opt.value}
                  size="sm"
                  className="h-7 rounded-md px-2.5 text-xs font-medium text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:font-semibold data-[state=on]:shadow-2xs"
                >
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
      </div>

      {empty && (
        <div className="surface flex flex-wrap items-center justify-between gap-4 border-primary/30 bg-primary-soft/40 p-5">
          <div>
            <p className="text-sm font-semibold">No financial data yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add your own ledger entries, import accounting exports, or explore with sample dataset
              — 18 months of deterministic enterprise financials.
            </p>
          </div>
          {canWrite && (
            <Button onClick={loadDemo} disabled={seeding} className="gap-2">
              <Database className="size-4" />
              {seeding ? "Loading…" : "Explore with sample dataset"}
            </Button>
          )}
        </div>
      )}

      {/* Sparkline KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Cash position"
          value={formatCurrency(telemetry.bankCashBalance, currency, true)}
          numericValue={telemetry.bankCashBalance}
          formatValue={formatCompactCurrency}
          delta={telemetry.bankCashDeltaPercent ?? undefined}
          icon={Banknote}
          tone={telemetry.bankCashBalance >= 0 ? "positive" : "negative"}
          sparkline={telemetry.bankCashSparkline}
          footer={
            cash.runwayMonths === null ? "Cash-flow positive" : `${cash.runwayMonths} months runway`
          }
          onClick={() => setActiveDrawer("cash")}
        />
        <KpiCard
          label={`Revenue · ${period}`}
          badge={basis === "accrual" ? "Accrual" : undefined}
          value={formatCurrency(telemetry.periodRevenue, currency, true)}
          numericValue={telemetry.periodRevenue}
          formatValue={formatCompactCurrency}
          delta={telemetry.revenueDeltaPercent ?? undefined}
          icon={TrendingUp}
          tone="positive"
          sparkline={telemetry.sparklines.revenue}
          footer={
            telemetry.revenueDeltaPercent !== null
              ? telemetry.bounds.priorLabel
              : "no prior baseline"
          }
          onClick={() => setActiveDrawer("revenue")}
        />
        <KpiCard
          label={`Expenses · ${period}`}
          value={formatCurrency(telemetry.periodExpenses, currency, true)}
          numericValue={telemetry.periodExpenses}
          formatValue={formatCompactCurrency}
          delta={telemetry.expenseDeltaPercent ?? undefined}
          icon={TrendingDown}
          tone={
            telemetry.expenseDeltaPercent !== null && telemetry.expenseDeltaPercent > 10
              ? "warning"
              : "neutral"
          }
          sparkline={telemetry.sparklines.expenses}
          footer={
            telemetry.expenseDeltaPercent !== null
              ? telemetry.bounds.priorLabel
              : "no prior baseline"
          }
          onClick={() => setActiveDrawer("expenses")}
        />
        <KpiCard
          label="Receivables outstanding"
          value={formatCurrency(telemetry.outstandingReceivables, currency, true)}
          numericValue={telemetry.outstandingReceivables}
          formatValue={formatCompactCurrency}
          icon={ReceiptText}
          tone={telemetry.overdueReceivables > 0 ? "warning" : "neutral"}
          sparkline={telemetry.sparklines.receivables}
          footer={
            telemetry.overdueReceivables > 0
              ? `${formatCurrency(telemetry.overdueReceivables, currency, true)} overdue`
              : `${telemetry.openInvoiceCount} open invoices`
          }
          onClick={() => setActiveDrawer("receivables")}
        />
      </div>

      {/* Asymmetric Executive Bento Hero: Cash & Runway Trajectory + Business Health Score */}
      <div className="grid gap-4 xl:grid-cols-12">
        <GlassPanel
          title="Cash balance & runway trajectory"
          subtitle={
            forecastMode === "forecast"
              ? `Next 3 months · ${cash.confidence}% model confidence · avg net ${formatCurrency(cash.averageMonthlyNet, currency, true)}/mo${cash.seasonalityApplied ? " · seasonal" : ""}`
              : cash.backtest.summary
          }
          className="xl:col-span-8 flex flex-col justify-between"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center rounded-lg border border-border/80 bg-background/80 p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setForecastMode("forecast")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                    forecastMode === "forecast"
                      ? "bg-primary text-primary-foreground shadow-2xs font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Activity className="size-3.5" />
                  <span>Forward Forecast</span>
                </button>
                <button
                  type="button"
                  onClick={() => setForecastMode("backtest")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                    forecastMode === "backtest"
                      ? "bg-primary text-primary-foreground shadow-2xs font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Target className="size-3.5" />
                  <span>Backtest vs Actual</span>
                  {cash.backtest.mape !== null && (
                    <span
                      className={cn(
                        "ml-0.5 rounded px-1.5 py-0.2 text-[10px] font-semibold",
                        forecastMode === "backtest"
                          ? "bg-primary-foreground/15 text-primary-foreground"
                          : "bg-primary/15 text-primary border border-primary/30",
                      )}
                    >
                      {cash.backtest.mape}% MAPE
                    </span>
                  )}
                </button>
              </div>
              <AgentBadge name="Cash Flow Agent" />
            </div>
          }
        >
          {/* Executive Runway Telemetry Ribbon */}
          <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 rounded-xl border border-border/70 bg-muted/35 p-3">
            <div>
              <span className="text-[11px] text-muted-foreground">Bank Cash</span>
              <p className="num text-sm font-bold text-foreground">
                {formatCurrency(telemetry.bankCashBalance, currency, true)}
              </p>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">Runway</span>
              <p className="num text-sm font-bold text-foreground">
                {cash.runwayMonths === null ? "Cash+" : `${cash.runwayMonths} mo`}
              </p>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">{period} Net</span>
              <p
                className={cn(
                  "num text-sm font-bold",
                  telemetry.periodNetCash >= 0 ? "text-success" : "text-destructive",
                )}
              >
                {telemetry.periodNetCash >= 0 ? "+" : ""}
                {formatCurrency(telemetry.periodNetCash, currency, true)}
              </p>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">3M Projected Cash</span>
              <p className="num text-sm font-bold text-foreground">
                {formatCurrency(cash.points[cash.points.length - 1]?.cash ?? 0, currency, true)}
              </p>
            </div>
          </div>

          {forecastMode === "backtest" ? (
            <div className="space-y-4">
              {cash.backtest.points.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  {cash.backtest.summary}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      Rolling out-of-sample predictions trained strictly on prior completed months
                      vs recorded ledger actuals.
                    </p>
                    <div className="inline-flex shrink-0 items-center rounded-md border border-border/80 bg-background/60 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setBacktestMetric("spend")}
                        className={cn(
                          "rounded px-2 py-0.5 font-medium transition-colors cursor-pointer",
                          backtestMetric === "spend"
                            ? "bg-primary/15 text-primary font-semibold"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Spend
                      </button>
                      <button
                        type="button"
                        onClick={() => setBacktestMetric("revenue")}
                        className={cn(
                          "rounded px-2 py-0.5 font-medium transition-colors cursor-pointer",
                          backtestMetric === "revenue"
                            ? "bg-primary/15 text-primary font-semibold"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Revenue
                      </button>
                    </div>
                  </div>

                  <div className="h-[250px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={cash.backtest.points}
                        margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--color-border)"
                          vertical={false}
                        />
                        <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                        <YAxis
                          tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                          tickLine={false}
                          axisLine={false}
                          fontSize={11}
                          width={64}
                        />
                        <RTooltip
                          content={({ active, payload, label }) => {
                            if (!active || !payload?.length) return null;
                            const point = payload[0]?.payload as BacktestPoint;
                            if (!point) return null;
                            const isSpend = backtestMetric === "spend";
                            const actual = isSpend ? point.actualSpend : point.actualRevenue;
                            const predicted = isSpend
                              ? point.predictedSpend
                              : point.predictedRevenue;
                            const variance = isSpend ? point.spendVariance : point.revenueVariance;
                            const errPct = isSpend
                              ? point.spendErrorPercent
                              : point.revenueErrorPercent;
                            return (
                              <div className="rounded-xl border border-border bg-popover p-3 shadow-xl text-xs space-y-1.5 min-w-[220px]">
                                <div className="flex items-center justify-between border-b border-border/80 pb-1.5">
                                  <span className="font-semibold text-foreground">
                                    {label} Out-of-Sample ({isSpend ? "Spend" : "Revenue"})
                                  </span>
                                  <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                                    {errPct !== null ? `${errPct}% error` : "n/a"}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-muted-foreground">
                                  <span className="flex items-center gap-1.5">
                                    <span className="size-2 rounded-full bg-success" />
                                    Actual:
                                  </span>
                                  <span className="font-semibold text-foreground num">
                                    {formatCurrency(actual, currency)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-muted-foreground">
                                  <span className="flex items-center gap-1.5">
                                    <span className="size-2 rounded-full bg-primary" />
                                    Predicted:
                                  </span>
                                  <span className="font-semibold text-foreground num">
                                    {formatCurrency(predicted, currency)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between border-t border-border/80 pt-1 text-[11px]">
                                  <span className="text-muted-foreground">Variance:</span>
                                  <span className="font-medium num text-foreground">
                                    {variance >= 0 ? "+" : ""}
                                    {formatCurrency(variance, currency)}
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar
                          dataKey={backtestMetric === "spend" ? "actualSpend" : "actualRevenue"}
                          name={backtestMetric === "spend" ? "Actual Spend" : "Actual Revenue"}
                          fill="var(--color-chart-3)"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={44}
                        />
                        <Bar
                          dataKey={
                            backtestMetric === "spend" ? "predictedSpend" : "predictedRevenue"
                          }
                          name={
                            backtestMetric === "spend"
                              ? "Predicted Spend (Out-of-Sample)"
                              : "Predicted Revenue (Out-of-Sample)"
                          }
                          fill="var(--color-chart-1)"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={44}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 rounded-xl border border-border/80 bg-card/40 p-3 text-xs">
                    <div>
                      <span className="text-[11px] text-muted-foreground">Spend MAPE</span>
                      <p className="mt-0.5 num text-sm font-bold text-foreground">
                        {cash.backtest.spendMape !== null ? `${cash.backtest.spendMape}%` : "N/A"}
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        {cash.backtest.points.length} completed months
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground">Revenue MAPE</span>
                      <p className="mt-0.5 num text-sm font-bold text-foreground">
                        {cash.backtest.revenueMape !== null
                          ? `${cash.backtest.revenueMape}%`
                          : "N/A"}
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        Out-of-sample OLS{cash.seasonalityApplied ? " + seasonal" : ""}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground">Backtest Spend</span>
                      <p className="mt-0.5 num text-sm font-bold text-foreground">
                        {formatCurrency(cash.backtest.totalActualSpend, currency, true)}
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        Pred {formatCurrency(cash.backtest.totalPredictedSpend, currency, true)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground">Backtest Revenue</span>
                      <p className="mt-0.5 num text-sm font-bold text-foreground">
                        {formatCurrency(cash.backtest.totalActualRevenue, currency, true)}
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        Pred {formatCurrency(cash.backtest.totalPredictedRevenue, currency, true)}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="h-[265px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={forecastData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="cashFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--color-border)"
                      vertical={false}
                    />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                    <YAxis
                      tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={64}
                    />
                    <RTooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as {
                          actual?: number;
                          forecast?: number;
                          band?: [number, number];
                        } & Partial<ForecastPoint>;
                        if (!row) return null;
                        return (
                          <div className="rounded-xl border border-border bg-popover p-3 shadow-xl text-xs space-y-1 min-w-[220px]">
                            <p className="font-semibold text-foreground border-b border-border/70 pb-1">
                              {label}
                            </p>
                            {typeof row.actual === "number" && (
                              <div className="flex justify-between gap-3">
                                <span className="text-muted-foreground">Actual cash:</span>
                                <span className="num font-semibold">
                                  {formatCurrency(row.actual, currency)}
                                </span>
                              </div>
                            )}
                            {typeof row.forecast === "number" && (
                              <>
                                <div className="flex justify-between gap-3">
                                  <span className="text-muted-foreground">Projected cash:</span>
                                  <span className="num font-semibold">
                                    {formatCurrency(row.forecast, currency)}
                                  </span>
                                </div>
                                {row.band && (
                                  <div className="flex justify-between gap-3 text-[11px]">
                                    <span className="text-muted-foreground">80% band:</span>
                                    <span className="num">
                                      {formatCurrency(row.band[0], currency, true)} –{" "}
                                      {formatCurrency(row.band[1], currency, true)}
                                    </span>
                                  </div>
                                )}
                                <div className="flex justify-between gap-3 text-[11px]">
                                  <span className="text-muted-foreground">Est. AR inflow:</span>
                                  <span className="num text-success font-medium">
                                    +{formatCurrency(row.expectedReceivables ?? 0, currency, true)}
                                  </span>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Area
                      dataKey="band"
                      stroke="none"
                      fill="var(--color-chart-2)"
                      fillOpacity={0.15}
                      name="80% confidence band"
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
                      name="Forward forecast"
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                <span>
                  <strong className="text-foreground">Forward Drivers:</strong> Completed-month OLS
                  {cash.seasonalityApplied ? " + 12M seasonal factors" : ""} ·{" "}
                  <strong className="text-foreground">
                    {formatCurrency(totalExpectedAr, currency, true)}
                  </strong>{" "}
                  open AR shifted by predicted delay.
                  {cash.backtest.mape !== null ? ` Backtest MAPE: ${cash.backtest.mape}%.` : ""}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs font-medium text-primary hover:text-primary gap-1"
                  onClick={() => setForecastMode("backtest")}
                >
                  View Historical Backtest &rarr;
                </Button>
              </div>
            </div>
          )}
        </GlassPanel>

        <GlassPanel
          title="Business health score"
          subtitle={`${health.summary}${basis === "accrual" ? " (Accrual)" : ""}`}
          action={<AgentBadge name="Health Agent" />}
          className={cn(
            "xl:col-span-4 surface-gold flex flex-col justify-between",
            roleView === "ca" && "border-primary/50",
          )}
        >
          <div className="flex flex-col items-center gap-5 sm:flex-row xl:flex-col 2xl:flex-row xl:items-stretch">
            <div className="flex flex-col items-center justify-center shrink-0">
              <div className="relative grid size-32 place-items-center">
                <svg viewBox="0 0 100 100" className="size-32 -rotate-90">
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke="var(--color-muted)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke={healthStrokeColor(health.grade)}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${(health.score / 100) * 264} 264`}
                    className="transition-[stroke-dasharray] duration-500 ease-out"
                  />
                </svg>
                <div className="absolute text-center">
                  <p className="num text-3xl font-bold leading-none text-foreground">
                    {health.score}
                  </p>
                  <p className="mt-1 text-[11px] font-semibold text-primary">
                    Grade {health.grade}
                  </p>
                </div>
              </div>
              <span className="mt-1.5 rounded-full border border-border bg-card/80 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                A–E Institutional Rating
              </span>
            </div>

            <div className="w-full flex-1 space-y-3">
              {health.components.map((c) => (
                <div key={c.key}>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-foreground truncate">
                      {c.label}{" "}
                      <span className="text-[10px] text-muted-foreground">
                        ({Math.round(c.weight * 100)}%)
                      </span>
                    </span>
                    <span className="num shrink-0 font-semibold text-foreground">
                      {c.score}/100
                    </span>
                  </div>
                  <Progress value={c.score} className="mt-1 h-1.5" />
                  <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{c.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </GlassPanel>
      </div>

      {/* Middle Analytical Band: Cash Bridge Waterfall + Monthly Cash/Spend with Anomaly Pins */}
      <div className="grid gap-4 xl:grid-cols-12">
        <GlassPanel
          title={`Cash bridge · ${bridge.windowLabel}`}
          subtitle="Opening Cash → +Inflows → -Payroll → -Operating Spend → -Est. GST → Closing Cash"
          className="xl:col-span-5 flex flex-col justify-between"
          action={
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedBridgeMonth && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-[11px] text-primary"
                  onClick={() => setSelectedBridgeMonth(null)}
                >
                  <RotateCcw className="size-3" />
                  Reset to {period}
                </Button>
              )}
              {canFocusWaterfall && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setWaterfallZeroBase((z) => !z)}
                >
                  {useFocusedScale ? "0-baseline" : "Focus flows"}
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-3">
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={waterfallData} margin={{ top: 14, right: 8, left: 0, bottom: 4 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--color-border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    tickLine={false}
                    axisLine={false}
                    fontSize={10}
                    interval={0}
                  />
                  <YAxis
                    domain={[waterfallYMin, "auto"]}
                    tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                    tickLine={false}
                    axisLine={false}
                    fontSize={10}
                    width={58}
                  />
                  <ReferenceLine y={0} stroke="var(--color-border)" />
                  <RTooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const step = payload[0]?.payload as WaterfallChartRow | undefined;
                      if (!step) return null;
                      return (
                        <div className="rounded-xl border border-border bg-popover p-3 shadow-xl text-xs space-y-1 min-w-[205px]">
                          <p className="font-semibold text-foreground border-b border-border/70 pb-1">
                            {step.label}
                          </p>
                          <div className="flex justify-between gap-3">
                            <span className="text-muted-foreground">Step delta:</span>
                            <span
                              className={cn(
                                "num font-bold",
                                step.kind === "inflow"
                                  ? "text-success"
                                  : step.kind === "outflow" || step.kind === "tax"
                                    ? "text-destructive"
                                    : "text-foreground",
                              )}
                            >
                              {step.kind === "inflow" && step.amount > 0 ? "+" : ""}
                              {formatCurrency(step.amount, currency)}
                            </span>
                          </div>
                          {step.kind !== "total" && (
                            <div className="flex justify-between gap-3 text-[11px]">
                              <span className="text-muted-foreground">Running cash:</span>
                              <span className="num font-medium text-foreground">
                                {formatCurrency(step.end, currency)}
                              </span>
                            </div>
                          )}
                          {step.key === "closing" && (
                            <div className="flex justify-between gap-3 border-t border-border/70 pt-1 text-[11px]">
                              <span className="text-muted-foreground">Pre-GST ledger cash:</span>
                              <span className="num font-medium text-foreground">
                                {formatCurrency(bridge.ledgerClosingCash, currency)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="displayRange" radius={[5, 5, 5, 5]} maxBarSize={42}>
                    {waterfallData.map((step) => (
                      <Cell key={step.key} fill={waterfallBarFill(step.kind)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-muted/30 p-2.5 text-[11px] sm:grid-cols-6">
              {bridge.steps.map((s) => (
                <div key={s.key} className="min-w-0">
                  <p className="truncate text-muted-foreground">{s.shortLabel}</p>
                  <p
                    className={cn(
                      "num truncate font-semibold",
                      s.kind === "inflow"
                        ? "text-success"
                        : s.kind === "outflow" || s.kind === "tax"
                          ? "text-destructive"
                          : "text-foreground",
                    )}
                  >
                    {formatCurrency(s.amount, currency, true)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </GlassPanel>

        <GlassPanel
          title="Monthly revenue, spend & anomaly pins"
          subtitle={
            period === "MTD"
              ? "6-month context with current MTD active · click any bar to inspect its Cash Bridge or hover warning pins"
              : `${period} monthly trajectory · click any bar to inspect its Cash Bridge or hover warning pins`
          }
          className="xl:col-span-7 flex flex-col justify-between"
          action={<AgentBadge name="Expense Intelligence" />}
        >
          <div className="space-y-3">
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={monthlyChartData}
                  margin={{ top: 36, right: 10, left: 0, bottom: 0 }}
                  onClick={(state) => {
                    const clickedKey = (
                      state as { activePayload?: Array<{ payload?: DashboardChartPoint }> }
                    )?.activePayload?.[0]?.payload?.key;
                    if (clickedKey) {
                      setSelectedBridgeMonth((prev) => (prev === clickedKey ? null : clickedKey));
                    }
                  }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--color-border)"
                    vertical={false}
                  />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    width={62}
                  />
                  <RTooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0]?.payload as DashboardChartPoint | undefined;
                      if (!row) return null;
                      return (
                        <div className="rounded-xl border border-border bg-popover p-3 shadow-xl text-xs space-y-1 min-w-[200px]">
                          <div className="flex items-center justify-between border-b border-border/70 pb-1">
                            <span className="font-semibold text-foreground">{label}</span>
                            {row.anomalyPin && (
                              <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                                {row.anomalyPin.items.length} flag
                                {row.anomalyPin.items.length === 1 ? "" : "s"}
                              </span>
                            )}
                          </div>
                          <div className="flex justify-between gap-3">
                            <span className="text-muted-foreground">Revenue:</span>
                            <span className="num font-semibold text-foreground">
                              {formatCurrency(row.revenue, currency)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-3">
                            <span className="text-muted-foreground">Expenses:</span>
                            <span className="num font-semibold text-foreground">
                              {formatCurrency(row.expenses, currency)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-3 border-t border-border/70 pt-1">
                            <span className="text-muted-foreground">Net cash flow:</span>
                            <span
                              className={cn(
                                "num font-bold",
                                row.net >= 0 ? "text-success" : "text-destructive",
                              )}
                            >
                              {row.net >= 0 ? "+" : ""}
                              {formatCurrency(row.net, currency)}
                            </span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="revenue"
                    name="Revenue"
                    fill="var(--color-chart-1)"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                  >
                    {monthlyChartData.map((entry) => (
                      <Cell
                        key={`rev-${entry.key}`}
                        fill="var(--color-chart-1)"
                        fillOpacity={entry.inActivePeriod ? 1 : 0.45}
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="expenses"
                    name="Expenses"
                    fill="var(--color-chart-4)"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                  >
                    {monthlyChartData.map((entry) => (
                      <Cell
                        key={`exp-${entry.key}`}
                        fill={
                          entry.anomalyPin
                            ? entry.anomalyPin.maxSeverity === "high"
                              ? "var(--color-destructive)"
                              : "var(--color-warning)"
                            : "var(--color-chart-4)"
                        }
                        fillOpacity={entry.inActivePeriod ? 0.92 : 0.5}
                      />
                    ))}
                  </Bar>
                  <Line
                    type="monotone"
                    dataKey="net"
                    name="Net Flow"
                    stroke="var(--color-chart-3)"
                    strokeWidth={2}
                    dot={{ r: 2.5, fill: "var(--color-chart-3)" }}
                  />
                  <Line
                    type="monotone"
                    dataKey="pinAnchor"
                    stroke="none"
                    isAnimationActive={false}
                    legendType="none"
                    tooltipType="none"
                    activeDot={false}
                    dot={(dotProps: {
                      cx?: number;
                      cy?: number;
                      payload?: DashboardChartPoint & { pinAnchor?: number };
                      index?: number;
                    }) => (
                      <AnomalyMarkerDot
                        key={`pin-dot-${dotProps.payload?.key ?? dotProps.index ?? 0}`}
                        cx={dotProps.cx}
                        cy={dotProps.cy}
                        payload={dotProps.payload}
                        currency={currency}
                        onInspectVendor={(vendor) => navigateToRoute("/expenses", { q: vendor })}
                      />
                    )}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            {/* Accessible flagged-month pin ribbon for quick inspection */}
            {telemetry.monthlyChart.some((m) => m.anomalyPin) && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs">
                <span className="font-medium text-muted-foreground">Flagged months:</span>
                {telemetry.monthlyChart
                  .filter((m): m is DashboardChartPoint & { anomalyPin: MonthlyAnomalyPin } =>
                    Boolean(m.anomalyPin),
                  )
                  .map((m) => {
                    const first = m.anomalyPin.items[0];
                    return (
                      <HoverCard key={m.key} openDelay={80} closeDelay={150}>
                        <HoverCardTrigger asChild>
                          <button
                            type="button"
                            onClick={() =>
                              first && navigateToRoute("/expenses", { q: first.vendor })
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer",
                              m.anomalyPin.maxSeverity === "high"
                                ? "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15"
                                : "border-warning/40 bg-warning/15 text-warning hover:bg-warning/20",
                            )}
                          >
                            <AlertTriangle className="size-3" />
                            <span>
                              {m.anomalyPin.monthLabel} · {first?.vendor ?? "Flagged"}
                            </span>
                          </button>
                        </HoverCardTrigger>
                        <HoverCardContent className="w-68 p-3 text-xs">
                          <p className="font-semibold text-foreground">
                            {first?.vendor} · {formatCurrency(first?.amount ?? 0, currency)}
                          </p>
                          <p className="mt-1 text-[11px] text-muted-foreground">{first?.reason}</p>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="mt-2.5 h-7 w-full justify-between text-[11px]"
                            onClick={() =>
                              first && navigateToRoute("/expenses", { q: first.vendor })
                            }
                          >
                            <span>
                              {first?.kind === "duplicate" ? "Review duplicate" : "Inspect spend"}
                            </span>
                            <ArrowRight className="size-3" />
                          </Button>
                        </HoverCardContent>
                      </HoverCard>
                    );
                  })}
              </div>
            )}
          </div>
        </GlassPanel>
      </div>

      {/* Diagnostic Trio: Expense Mix + Late Invoices + Tax & Compliance */}
      <div className="grid gap-4 lg:grid-cols-12">
        <GlassPanel
          title="Where the money goes"
          subtitle={`Expense mix · ${period} (${formatCurrency(telemetry.periodExpenses, currency, true)})`}
          action={<AgentBadge name="Expense Agent" />}
          className="lg:col-span-4"
        >
          {periodExpenseMix.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No expenses recorded in {period}.
            </p>
          ) : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={periodExpenseMix}
                    dataKey="amount"
                    nameKey="category"
                    innerRadius={54}
                    outerRadius={86}
                    paddingAngle={3}
                  >
                    {periodExpenseMix.map((entry, index) => (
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
          )}
        </GlassPanel>

        <GlassPanel
          title="Invoices most likely paid late"
          subtitle={`Average customer delay: ${invoices.averageDelay} days`}
          action={<AgentBadge name="Invoice Agent" />}
          className={cn("lg:col-span-4", roleView === "accountant" && "border-primary/40")}
        >
          {invoices.risks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Nothing outstanding. Every invoice is settled.
            </p>
          ) : (
            <div className="space-y-2.5">
              <ul className="space-y-2">
                {invoices.risks.slice(0, 4).map((r) => (
                  <li
                    key={r.invoiceId}
                    className="flex items-center gap-2.5 rounded-xl bg-muted/50 p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">
                        {r.invoiceNumber} · {r.customer}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Due {formatDate(r.dueDate)} · {r.predictedDelayDays}d delay
                        {r.daysOverdue > 0 ? ` · ${r.daysOverdue}d overdue` : ""}
                      </p>
                    </div>
                    <span className="num text-xs font-semibold">
                      {formatCurrency(r.amount, currency, true)}
                    </span>
                    <Badge
                      variant={r.riskLabel === "high" ? "destructive" : "secondary"}
                      className="text-[10px] capitalize"
                    >
                      {r.riskLabel}
                    </Badge>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-full justify-between text-xs font-semibold text-primary"
                onClick={() => navigateToRoute("/invoices", { status: "overdue" })}
              >
                <span>Inspect open &amp; overdue invoices</span>
                <ArrowRight className="size-3.5" />
              </Button>
            </div>
          )}
        </GlassPanel>

        <GlassPanel
          title="Tax & compliance"
          subtitle={`${tax.quarterLabel} · ${basis === "accrual" ? "Accrual" : "Cash"} estimate`}
          action={<AgentBadge name="Tax Agent" />}
          className={cn("lg:col-span-4", roleView === "ca" && "border-primary/40")}
        >
          <dl className="space-y-2.5 text-xs">
            {[
              ["GST collected", formatCurrency(tax.gstCollected, currency, true)],
              ["Input tax credit", formatCurrency(tax.gstCredit, currency, true)],
              ["Net GST payable", formatCurrency(tax.gstPayable, currency, true)],
              ["Advance tax estimate", formatCurrency(tax.advanceTaxEstimate, currency, true)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex items-center justify-between border-b border-border/60 pb-2"
              >
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="num font-semibold text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3.5 flex items-center gap-3 rounded-xl bg-primary-soft p-3">
            <Gauge className="size-5 shrink-0 text-primary" />
            <p className="text-xs">
              Next filing due <strong>{formatDate(tax.nextFilingDate)}</strong> · in{" "}
              {Math.abs(tax.daysToFiling)} days
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 h-8 w-full justify-between text-xs font-semibold text-primary"
            onClick={() => navigateToRoute("/reports")}
          >
            <span>Open GST &amp; P&amp;L reports</span>
            <ArrowRight className="size-3.5" />
          </Button>
        </GlassPanel>
      </div>

      {/* Bottom Execution Band: Actionable CFO Advisor + Expense Intelligence Log */}
      <div className="grid gap-4 xl:grid-cols-12">
        <GlassPanel
          title="What your CFO recommends"
          subtitle="Ranked by financial impact — click any action to resolve directly"
          action={<AgentBadge name="Advisor Agent" />}
          className={cn("xl:col-span-7", roleView === "owner" && "border-primary/35")}
        >
          <ul className="space-y-3">
            {recs.map((rec) => (
              <li
                key={rec.id}
                className="rounded-xl border border-border/75 bg-card/60 p-4 transition-colors hover:border-primary/35"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Lightbulb className="size-4 shrink-0 text-primary" />
                  <p className="flex-1 text-sm font-semibold text-foreground">{rec.title}</p>
                  <Badge variant={rec.impact === "high" ? "destructive" : "secondary"}>
                    {rec.impact} impact
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{rec.detail}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{rec.action}</span>
                  {rec.to && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1.5 border-primary/30 bg-primary/5 px-2.5 text-xs font-semibold text-primary hover:bg-primary/10 hover:text-primary"
                      onClick={() => navigateToRoute(rec.to!, rec.search)}
                    >
                      <span>{rec.ctaLabel ?? "Take action"}</span>
                      <ArrowRight className="size-3.5" />
                    </Button>
                  )}
                </div>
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
          title="Expense anomalies & duplicates"
          subtitle="Statistical Median+MAD outliers and 7-day duplicate checks"
          action={<AgentBadge name="Expense Agent" />}
          className={cn("xl:col-span-5", roleView === "accountant" && "border-primary/40")}
        >
          {expense.anomalies.length === 0 && expense.duplicates.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No unusual spending detected. Your categories are behaving normally.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {expense.duplicates.slice(0, 2).map((d) => (
                <li
                  key={d.id}
                  className="flex flex-col gap-2 rounded-xl border border-destructive/25 bg-destructive/5 p-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Activity className="mt-0.5 size-4 shrink-0 text-destructive" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground">
                        Possible duplicate · {d.vendor}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {d.reason} ({d.dates.join(" & ")})
                      </p>
                    </div>
                    <span className="num text-xs font-bold text-foreground">
                      {formatCurrency(d.amount, currency, true)}
                    </span>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 gap-1 px-2 text-[11px] font-semibold text-destructive hover:text-destructive"
                      onClick={() => navigateToRoute("/expenses", { q: d.vendor })}
                    >
                      <span>Review duplicate</span>
                      <ArrowRight className="size-3" />
                    </Button>
                  </div>
                </li>
              ))}
              {expense.anomalies.slice(0, 4).map((a) => (
                <li key={a.id} className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className={
                        a.severity === "high"
                          ? "mt-0.5 size-4 shrink-0 text-destructive"
                          : "mt-0.5 size-4 shrink-0 text-warning"
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground">
                        {a.vendor} · {a.category}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {formatDate(a.date)} · {a.reason}
                      </p>
                    </div>
                    <span className="num text-xs font-semibold text-foreground">
                      {formatCurrency(a.amount, currency, true)}
                    </span>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 gap-1 px-2 text-[11px] font-semibold text-primary"
                      onClick={() => navigateToRoute("/expenses", { q: a.vendor })}
                    >
                      <span>Inspect vendor</span>
                      <ArrowRight className="size-3" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
      </div>

      {/* Unified KPI Slide-Over Drill-Down Sheet */}
      <Sheet open={activeDrawer !== null} onOpenChange={(open) => !open && setActiveDrawer(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          {activeDrawer === "cash" && (
            <>
              <SheetHeader>
                <SheetTitle>Cash &amp; Runway Breakdown</SheetTitle>
                <SheetDescription>
                  Live liquidity position, {period} flows ({basis} basis), and 3-month projection.
                </SheetDescription>
              </SheetHeader>
              <div className="mt-6 space-y-5">
                <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      Current bank cash balance
                    </span>
                    <Badge variant={telemetry.bankCashBalance >= 0 ? "secondary" : "destructive"}>
                      {cash.runwayMonths === null
                        ? "Cash-flow positive"
                        : `${cash.runwayMonths} mo runway`}
                    </Badge>
                  </div>
                  <p className="num text-2xl font-bold text-foreground">
                    {formatCurrency(telemetry.bankCashBalance, currency)}
                  </p>
                  <dl className="space-y-2 border-t border-border/70 pt-3 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">{period} opening cash</dt>
                      <dd className="num font-medium">
                        {formatCurrency(telemetry.cashBridge.openingCash, currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">
                        {period} inflows ({basis})
                      </dt>
                      <dd className="num font-medium text-success">
                        +{formatCurrency(telemetry.periodRevenue, currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">{period} outflows</dt>
                      <dd className="num font-medium text-destructive">
                        -{formatCurrency(telemetry.periodExpenses, currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-border/70 pt-2">
                      <dt className="text-muted-foreground">Avg monthly net cash flow</dt>
                      <dd
                        className={cn(
                          "num font-semibold",
                          cash.averageMonthlyNet >= 0 ? "text-success" : "text-destructive",
                        )}
                      >
                        {cash.averageMonthlyNet >= 0 ? "+" : ""}
                        {formatCurrency(cash.averageMonthlyNet, currency, true)}/mo
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      3-Month Projected Runway
                    </h3>
                    <span className="text-[11px] text-muted-foreground">
                      {cash.confidence}% confidence
                    </span>
                  </div>
                  <div className="space-y-2">
                    {cash.points.map((point) => (
                      <div
                        key={point.label}
                        className="rounded-xl border border-border/80 bg-muted/30 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between font-semibold">
                          <span>{point.label}</span>
                          <span className="num">{formatCurrency(point.cash, currency, true)}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                          <div>
                            <span>Est. rev</span>
                            <p className="num font-medium text-foreground">
                              {formatCurrency(point.predictedRevenue, currency, true)}
                            </p>
                          </div>
                          <div>
                            <span>Est. spend</span>
                            <p className="num font-medium text-foreground">
                              {formatCurrency(point.predictedExpenses, currency, true)}
                            </p>
                          </div>
                          <div>
                            <span>AR inflow</span>
                            <p className="num font-medium text-success">
                              +{formatCurrency(point.expectedReceivables, currency, true)}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="justify-between"
                    onClick={() => {
                      setActiveDrawer(null);
                      navigateToRoute("/scenarios");
                    }}
                  >
                    <span>What-If Simulator</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    className="justify-between"
                    onClick={() => {
                      setActiveDrawer(null);
                      navigateToRoute("/reports");
                    }}
                  >
                    <span>Full Briefing</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}

          {activeDrawer === "revenue" && (
            <>
              <SheetHeader>
                <SheetTitle>Revenue Drivers · {period}</SheetTitle>
                <SheetDescription>
                  {telemetry.bounds.rangeLabel} ·{" "}
                  {basis === "accrual" ? "Accrual (incl. open AR)" : "Cash receipts"}
                </SheetDescription>
              </SheetHeader>
              <div className="mt-6 space-y-5">
                <div className="rounded-xl border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Period revenue</span>
                    <span>{telemetry.bounds.priorLabel}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="num text-2xl font-bold text-foreground">
                      {formatCurrency(telemetry.periodRevenue, currency)}
                    </p>
                    {telemetry.revenueDeltaPercent !== null && (
                      <Badge
                        variant={telemetry.revenueDeltaPercent >= 0 ? "secondary" : "destructive"}
                      >
                        {telemetry.revenueDeltaPercent >= 0 ? "+" : ""}
                        {telemetry.revenueDeltaPercent}%
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Prior baseline: {formatCurrency(telemetry.priorRevenue, currency)}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    By Revenue Stream
                  </h3>
                  {telemetry.revenueByCategory.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No revenue recorded in {period}.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {telemetry.revenueByCategory.slice(0, 5).map((cat) => (
                        <div key={cat.category} className="space-y-1 text-xs">
                          <div className="flex justify-between">
                            <span className="font-medium text-foreground">{cat.category}</span>
                            <span className="num font-semibold">
                              {formatCurrency(cat.amount, currency, true)} ({cat.share.toFixed(0)}%)
                            </span>
                          </div>
                          <Progress value={cat.share} className="h-1.5" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Top Contributing Entries
                  </h3>
                  <ul className="space-y-2">
                    {telemetry.topIncomes.map((inc) => (
                      <li
                        key={inc.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-muted/40 p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">{inc.source}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatDate(inc.date)} · {inc.category}
                            {inc.isAccrued ? " · Accrued" : ""}
                          </p>
                        </div>
                        <span className="num shrink-0 font-bold text-success">
                          +{formatCurrency(inc.amount, currency, true)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    className="justify-between"
                    onClick={() => {
                      setActiveDrawer(null);
                      navigateToRoute("/income");
                    }}
                  >
                    <span>Income Ledger</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="justify-between"
                    onClick={() => {
                      setActiveDrawer(null);
                      navigateToRoute("/invoices");
                    }}
                  >
                    <span>Invoices</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}

          {activeDrawer === "expenses" && (
            <>
              <SheetHeader>
                <SheetTitle>Expense Drivers · {period}</SheetTitle>
                <SheetDescription>
                  {telemetry.bounds.rangeLabel} · Category share and largest spend entries
                </SheetDescription>
              </SheetHeader>
              <div className="mt-6 space-y-5">
                <div className="rounded-xl border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Period expenses</span>
                    <span>{telemetry.bounds.priorLabel}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="num text-2xl font-bold text-foreground">
                      {formatCurrency(telemetry.periodExpenses, currency)}
                    </p>
                    {telemetry.expenseDeltaPercent !== null && (
                      <Badge
                        variant={telemetry.expenseDeltaPercent > 10 ? "destructive" : "secondary"}
                      >
                        {telemetry.expenseDeltaPercent >= 0 ? "+" : ""}
                        {telemetry.expenseDeltaPercent}%
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Prior baseline: {formatCurrency(telemetry.priorExpenses, currency)}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Top Categories
                  </h3>
                  {telemetry.expensesByCategory.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No expenses recorded in {period}.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {telemetry.expensesByCategory.slice(0, 6).map((cat) => (
                        <div key={cat.category} className="space-y-1 text-xs">
                          <div className="flex justify-between">
                            <span className="font-medium text-foreground">{cat.category}</span>
                            <span className="num font-semibold">
                              {formatCurrency(cat.amount, currency, true)} ({cat.share.toFixed(0)}%)
                            </span>
                          </div>
                          <Progress value={cat.share} className="h-1.5" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Largest Spend Entries
                  </h3>
                  <ul className="space-y-2">
                    {telemetry.topExpenses.map((exp) => (
                      <li
                        key={exp.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-muted/40 p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">{exp.vendor}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatDate(exp.date)} · {exp.category}
                          </p>
                        </div>
                        <span className="num shrink-0 font-bold text-foreground">
                          {formatCurrency(exp.amount, currency, true)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  size="sm"
                  className="w-full justify-between"
                  onClick={() => {
                    setActiveDrawer(null);
                    navigateToRoute("/expenses");
                  }}
                >
                  <span>Open Expenses Ledger</span>
                  <ArrowRight className="size-3.5" />
                </Button>
              </div>
            </>
          )}

          {activeDrawer === "receivables" && (
            <>
              <SheetHeader>
                <SheetTitle>Receivables &amp; Aging Breakdown</SheetTitle>
                <SheetDescription>
                  Open invoice exposure, aging buckets, and AI-predicted customer payment risk.
                </SheetDescription>
              </SheetHeader>
              <div className="mt-6 space-y-5">
                <div className="rounded-xl border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Total open receivables</span>
                    <span>Avg delay: {invoices.averageDelay}d</span>
                  </div>
                  <p className="num text-2xl font-bold text-foreground">
                    {formatCurrency(telemetry.outstandingReceivables, currency)}
                  </p>
                  <p className="text-[11px] text-warning font-medium">
                    {formatCurrency(telemetry.overdueReceivables, currency)} overdue across{" "}
                    {telemetry.overdueInvoiceCount} invoice
                    {telemetry.overdueInvoiceCount === 1 ? "" : "s"}
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Aging Buckets
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {invoices.aging.map((bucket) => (
                      <div
                        key={bucket.bucket}
                        className="rounded-xl border border-border/70 bg-muted/35 p-2.5 text-xs"
                      >
                        <span className="text-[11px] text-muted-foreground">{bucket.bucket}</span>
                        <p className="num mt-0.5 font-bold text-foreground">
                          {formatCurrency(bucket.amount, currency, true)}
                        </p>
                        <span className="text-[10px] text-muted-foreground">
                          {bucket.count} invoice{bucket.count === 1 ? "" : "s"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Highest Risk Accounts
                  </h3>
                  <ul className="space-y-2">
                    {invoices.risks.slice(0, 5).map((r) => (
                      <li
                        key={r.invoiceId}
                        className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">
                            {r.invoiceNumber} · {r.customer}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Due {formatDate(r.dueDate)} · Risk {r.riskScore}/100
                          </p>
                        </div>
                        <span className="num shrink-0 font-bold text-foreground">
                          {formatCurrency(r.amount, currency, true)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="justify-between"
                    onClick={() => {
                      setActiveDrawer(null);
                      navigateToRoute("/invoices", { status: "overdue" });
                    }}
                  >
                    <span>Overdue Only</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    className="justify-between"
                    onClick={() => {
                      setActiveDrawer(null);
                      navigateToRoute("/invoices");
                    }}
                  >
                    <span>All Invoices</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
