import { Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Copy,
  FileBarChart,
  Lightbulb,
  Mail,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  advisorAgent,
  cashBalance,
  cashFlowAgent,
  expenseAgent,
  healthAgent,
  invoiceAgent,
  simulateScenario,
  taxAgent,
  type PaymentRisk,
  type ScenarioParams,
} from "@/lib/agents";
import type { SimulateScenarioResult } from "@/lib/cfo-tools";
import type { ContextCanvasView, ScenarioLinkSearch } from "@/lib/chat-studio";
import { formatCurrency, formatDate } from "@/lib/format";
import type { Snapshot } from "@/lib/types";
import { cn } from "@/lib/utils";

const VIEW_TABS: Array<{
  id: ContextCanvasView;
  label: string;
  icon: typeof Activity;
}> = [
  { id: "overview", label: "Overview", icon: ShieldCheck },
  { id: "runway", label: "Runway", icon: Wallet },
  { id: "invoices", label: "Receivables", icon: ReceiptText },
  { id: "expenses", label: "Expenses", icon: TrendingDown },
];

type ReminderTone = "polite" | "firm" | "escalation";

function buildReminderContent(args: {
  risk: PaymentRisk;
  tone: ReminderTone;
  businessName: string;
  currency: string;
}) {
  const { risk, tone, businessName, currency } = args;
  const formattedAmt = formatCurrency(risk.amount, currency);
  const formattedDue = formatDate(risk.dueDate);
  const overdueNote =
    risk.daysOverdue > 0
      ? `now ${risk.daysOverdue} day${risk.daysOverdue === 1 ? "" : "s"} past its due date (${formattedDue})`
      : `due on ${formattedDue}`;

  if (tone === "polite") {
    return {
      subject: `Friendly payment reminder: Invoice ${risk.invoiceNumber} (${formattedAmt})`,
      body: `Hi ${risk.customer} team,\n\nHope you are doing well. This is a quick reminder regarding Invoice ${risk.invoiceNumber} for ${formattedAmt}, which is ${overdueNote}.\n\nCould you please share an expected payment confirmation or UTR reference at your convenience?\n\nThank you,\n${businessName} Finance Team`,
    };
  }
  if (tone === "firm") {
    return {
      subject: `Action required: Overdue Invoice ${risk.invoiceNumber} — ${formattedAmt}`,
      body: `Dear ${risk.customer} Accounts Payable,\n\nOur records indicate Invoice ${risk.invoiceNumber} totaling ${formattedAmt} remains unpaid and is ${overdueNote}.\n\nPlease prioritize settlement this week or reply with a confirmed disbursement date so we can keep your account current.\n\nRegards,\n${businessName} Finance Team`,
    };
  }
  return {
    subject: `Escalation notice: Immediate settlement needed for ${risk.invoiceNumber}`,
    body: `Dear ${risk.customer} Finance Lead,\n\nInvoice ${risk.invoiceNumber} (${formattedAmt}) is ${overdueNote} and currently flagged as high collection risk in our treasury review.\n\nKindly arrange immediate remittance or escalate with your finance controller within 48 hours to avoid service hold.\n\nSincerely,\n${businessName} CFO Office`,
  };
}

export function LiveContextCanvas({
  snapshot,
  activeView,
  isAutoSynced,
  activeSimulation,
  onSelectView,
  onResetAutoSync,
  onConsultPrompt,
}: {
  snapshot: Snapshot | null | undefined;
  activeView: ContextCanvasView;
  isAutoSynced: boolean;
  activeSimulation?: SimulateScenarioResult | undefined;
  onSelectView: (view: ContextCanvasView) => void;
  onResetAutoSync: () => void;
  onConsultPrompt: (prompt: string) => void;
}) {
  const currency = snapshot?.business?.currency ?? "INR";
  const isInr = currency === "INR";
  const businessName = snapshot?.business?.name ?? "Your Business";

  const intelligence = useMemo(() => {
    if (!snapshot) return null;
    return {
      balance: cashBalance(snapshot),
      cash: cashFlowAgent(snapshot, 6),
      expense: expenseAgent(snapshot.expenses),
      invoices: invoiceAgent(snapshot),
      health: healthAgent(snapshot),
      tax: taxAgent(snapshot),
      recs: advisorAgent(snapshot),
    };
  }, [snapshot]);

  const highRiskCount =
    intelligence?.invoices.risks.filter((r) => r.riskLabel === "high").length ?? 0;
  const anomalyCount =
    (intelligence?.expense.anomalies.length ?? 0) + (intelligence?.expense.duplicates.length ?? 0);

  return (
    <div data-testid="live-context-canvas" className="surface flex h-full flex-col overflow-hidden">
      {/* Top Header + View Switcher */}
      <div className="border-b border-border/80 bg-card/80 px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-bold tracking-tight text-foreground">
                Live Context Canvas
              </h2>
              <Badge
                variant="outline"
                className={cn(
                  "h-5 px-1.5 text-[10px] font-medium",
                  isAutoSynced
                    ? "border-primary/35 bg-primary/10 text-primary"
                    : "border-border text-muted-foreground",
                )}
              >
                {isAutoSynced ? "Auto-synced" : "Manual view"}
              </Badge>
            </div>
            <p className="truncate text-[11px] text-muted-foreground">
              Live telemetry grounded in {businessName} ledger
            </p>
          </div>
          {!isAutoSynced && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onResetAutoSync}
              className="h-7 shrink-0 gap-1 px-2 text-[11px] text-primary"
            >
              <RotateCcw className="size-3" /> Auto-sync
            </Button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Context Canvas views"
          className="grid grid-cols-4 gap-1 rounded-xl border border-border/70 bg-muted/60 p-1"
        >
          {VIEW_TABS.map((tab) => {
            const selected = activeView === tab.id;
            const badgeCount =
              tab.id === "invoices" ? highRiskCount : tab.id === "expenses" ? anomalyCount : 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelectView(tab.id)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-all cursor-pointer",
                  selected
                    ? "bg-card text-foreground shadow-xs border border-border font-semibold"
                    : "text-muted-foreground hover:text-foreground border border-transparent",
                )}
              >
                <tab.icon className={cn("size-3.5 shrink-0", selected && "text-primary")} />
                <span className="truncate">{tab.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1 text-[9px] font-bold leading-4",
                      selected ? "bg-primary/15 text-primary" : "bg-warning/20 text-warning",
                    )}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Canvas Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {!snapshot || !intelligence ? (
          <div className="flex h-full items-center justify-center text-center text-sm text-muted-foreground">
            Loading live ledger telemetry…
          </div>
        ) : activeView === "runway" ? (
          <RunwayStressCanvas
            snapshot={snapshot}
            currency={currency}
            isInr={isInr}
            activeSimulation={activeSimulation}
          />
        ) : activeView === "invoices" ? (
          <ReceivablesCanvas
            snapshot={snapshot}
            currency={currency}
            businessName={businessName}
            onConsultPrompt={onConsultPrompt}
          />
        ) : activeView === "expenses" ? (
          <ExpensesCanvas snapshot={snapshot} currency={currency} />
        ) : (
          <OverviewBriefingCanvas
            snapshot={snapshot}
            currency={currency}
            onSelectView={onSelectView}
            onConsultPrompt={onConsultPrompt}
          />
        )}
      </div>
    </div>
  );
}

// ─── 1. Runway Projection & Cash Stress Canvas ────────────────────────────────

function RunwayStressCanvas({
  snapshot,
  currency,
  isInr,
  activeSimulation,
}: {
  snapshot: Snapshot;
  currency: string;
  isInr: boolean;
  activeSimulation?: SimulateScenarioResult | undefined;
}) {
  const [stressMode, setStressMode] = useState<"baseline" | "hire_2" | "opex_trim" | "ar_delay">(
    "baseline",
  );

  const cash = useMemo(() => cashFlowAgent(snapshot, 6), [snapshot]);
  const balance = useMemo(() => cashBalance(snapshot), [snapshot]);

  const stressParams: Partial<ScenarioParams> = useMemo(() => {
    const hireCost = isInr ? 150_000 : 10_000;
    switch (stressMode) {
      case "hire_2":
        return { newHiresCount: 2, costPerHireMonthly: hireCost, horizonMonths: 6 };
      case "opex_trim":
        return { opexCutPercent: 15, horizonMonths: 6 };
      case "ar_delay":
        return { receivableDelayDays: 30, horizonMonths: 6 };
      default:
        return { horizonMonths: 6 };
    }
  }, [stressMode, isInr]);

  const sim = useMemo(() => simulateScenario(snapshot, stressParams), [snapshot, stressParams]);

  // If the AI ran simulate_cashflow_scenario and user hasn't picked a manual stress pill, display AI tool result
  const showToolOverlay = Boolean(activeSimulation && stressMode === "baseline");

  const chartData = useMemo(() => {
    if (showToolOverlay && activeSimulation) {
      return [
        ...cash.history.slice(-3).map((h) => ({
          label: h.label,
          actual: h.cash,
        })),
        ...activeSimulation.months.map((m) => ({
          label: m.label,
          baseline: m.baselineCash,
          stressed: m.scenarioCash,
        })),
      ];
    }

    return [
      ...cash.history.slice(-3).map((h) => ({
        label: h.label,
        actual: h.cash,
      })),
      ...sim.points.map((p) => ({
        label: p.label,
        baseline: p.baselineCash,
        stressed: stressMode === "baseline" ? undefined : p.simulatedCash,
      })),
    ];
  }, [cash.history, sim.points, stressMode, showToolOverlay, activeSimulation]);

  const scenarioSearch: ScenarioLinkSearch = useMemo(() => {
    if (showToolOverlay && activeSimulation) {
      const hireCost = isInr ? 150_000 : 10_000;
      const hires =
        activeSimulation.assumptions.monthlyDeltaExpense > 0
          ? Math.max(1, Math.round(activeSimulation.assumptions.monthlyDeltaExpense / hireCost))
          : undefined;
      return {
        horizon: activeSimulation.assumptions.horizonMonths >= 9 ? 12 : 6,
        revPct: activeSimulation.assumptions.monthlyRevenueChangePct || undefined,
        opexCutPct:
          activeSimulation.assumptions.monthlyExpenseChangePct < 0
            ? Math.round(Math.abs(activeSimulation.assumptions.monthlyExpenseChangePct))
            : undefined,
        hires,
        hireCost: hires
          ? Math.round(activeSimulation.assumptions.monthlyDeltaExpense / hires)
          : undefined,
        oneTime: activeSimulation.assumptions.oneTimeCashDelta || undefined,
      };
    }
    return {
      horizon: 6,
      hires: stressParams.newHiresCount,
      hireCost: stressParams.costPerHireMonthly,
      opexCutPct: stressParams.opexCutPercent,
      delayDays: stressParams.receivableDelayDays,
    };
  }, [showToolOverlay, activeSimulation, stressParams, isInr]);

  const runwayDisplay =
    showToolOverlay && activeSimulation
      ? activeSimulation.scenario.runwayMonths === null
        ? "Cash+"
        : `${activeSimulation.scenario.runwayMonths} mo`
      : sim.simulatedRunwayMonths === null
        ? "Cash+"
        : `${sim.simulatedRunwayMonths} mo`;

  return (
    <div className="space-y-4">
      {showToolOverlay && activeSimulation && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary-soft/60 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="truncate font-medium text-foreground">
              Synced with AI CFO simulation ({activeSimulation.assumptions.horizonMonths}m)
            </span>
          </div>
          <span className="num shrink-0 font-bold text-primary">
            {activeSimulation.delta.endingCashDelta >= 0 ? "+" : ""}
            {formatCurrency(activeSimulation.delta.endingCashDelta, currency, true)}
          </span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Cash Position</p>
          <p className="num mt-1 text-base font-bold text-foreground">
            {formatCurrency(balance, currency, true)}
          </p>
          <p className="text-[10px] text-muted-foreground">{cash.confidence}% confidence</p>
        </div>
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Runway</p>
          <p className="num mt-1 text-base font-bold text-foreground">{runwayDisplay}</p>
          <p className="text-[10px] text-muted-foreground">
            {stressMode === "baseline" && !showToolOverlay ? "Baseline" : "Stressed"}
          </p>
        </div>
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Avg Monthly Net</p>
          <p
            className={cn(
              "num mt-1 text-base font-bold",
              cash.averageMonthlyNet >= 0 ? "text-success" : "text-destructive",
            )}
          >
            {cash.averageMonthlyNet >= 0 ? "+" : ""}
            {formatCurrency(cash.averageMonthlyNet, currency, true)}
          </p>
          <p className="text-[10px] text-muted-foreground">Completed months</p>
        </div>
      </div>

      {/* Quick Stress Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
          Stress test:
        </span>
        {(
          [
            ["baseline", "Baseline"],
            ["hire_2", "+2 Engineers"],
            ["opex_trim", "-15% OpEx"],
            ["ar_delay", "+30d AR Delay"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setStressMode(id)}
            className={cn(
              "rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer",
              stressMode === id
                ? "border-primary/45 bg-primary/15 text-primary font-semibold"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Trajectory Chart */}
      <div className="rounded-xl border border-border/80 bg-card/60 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-foreground">6-Month Cash Trajectory</span>
          <span className="text-[11px] text-muted-foreground">
            Ending {formatCurrency(sim.simulatedEndingCash, currency, true)}
          </span>
        </div>
        <div className="h-[200px] w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={10} />
              <YAxis
                tickFormatter={(v: number) => formatCurrency(v, currency, true)}
                tickLine={false}
                axisLine={false}
                fontSize={10}
                width={60}
              />
              <ReferenceLine y={0} stroke="var(--color-destructive)" strokeDasharray="3 3" />
              <RTooltip
                formatter={(value: number) => formatCurrency(value, currency)}
                contentStyle={{
                  borderRadius: 10,
                  border: "1px solid var(--color-border)",
                  background: "var(--color-popover)",
                  fontSize: 11,
                }}
              />
              <Area
                type="monotone"
                dataKey="actual"
                name="Historical Cash"
                stroke="var(--color-chart-4)"
                fill="var(--color-chart-4)"
                fillOpacity={0.14}
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="baseline"
                name="Baseline Forecast"
                stroke="var(--color-chart-1)"
                strokeWidth={2}
                dot={{ r: 2.5 }}
              />
              {(stressMode !== "baseline" || showToolOverlay) && (
                <Line
                  type="monotone"
                  dataKey="stressed"
                  name="Stressed Scenario"
                  stroke="var(--color-chart-3)"
                  strokeDasharray="4 3"
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly Cash Stress Table */}
      <div className="rounded-xl border border-border/80 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 px-2.5 text-[10px]">Month</TableHead>
              <TableHead className="h-8 px-2.5 text-right text-[10px]">Rev</TableHead>
              <TableHead className="h-8 px-2.5 text-right text-[10px]">Spend</TableHead>
              <TableHead className="h-8 px-2.5 text-right text-[10px]">AR</TableHead>
              <TableHead className="h-8 px-2.5 text-right text-[10px]">Cash</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sim.points.slice(0, 4).map((pt) => (
              <TableRow key={pt.key}>
                <TableCell className="px-2.5 py-2 text-xs font-medium">{pt.label}</TableCell>
                <TableCell className="num px-2.5 py-2 text-right text-xs">
                  {formatCurrency(pt.simulatedRevenue, currency, true)}
                </TableCell>
                <TableCell className="num px-2.5 py-2 text-right text-xs">
                  {formatCurrency(pt.simulatedExpenses, currency, true)}
                </TableCell>
                <TableCell className="num px-2.5 py-2 text-right text-xs text-success">
                  +{formatCurrency(pt.simulatedReceivables, currency, true)}
                </TableCell>
                <TableCell className="num px-2.5 py-2 text-right text-xs font-semibold">
                  {formatCurrency(pt.simulatedCash, currency, true)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Button asChild size="sm" className="w-full gap-2">
        <Link to="/scenarios" search={scenarioSearch}>
          <SlidersHorizontal className="size-3.5" />
          Open Full Stress Model in Scenario Lab
        </Link>
      </Button>
    </div>
  );
}

// ─── 2. High-Risk Receivables Table + Draft Reminder Dialog ──────────────────

function ReceivablesCanvas({
  snapshot,
  currency,
  businessName,
  onConsultPrompt,
}: {
  snapshot: Snapshot;
  currency: string;
  businessName: string;
  onConsultPrompt: (prompt: string) => void;
}) {
  const invAgent = useMemo(() => invoiceAgent(snapshot), [snapshot]);
  const [selectedRisk, setSelectedRisk] = useState<PaymentRisk | null>(null);
  const [tone, setTone] = useState<ReminderTone>("polite");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const customerEmailMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const inv of snapshot.invoices) {
      const cust = snapshot.customers.find((c) => c.id === inv.customer_id);
      if (cust?.email) map.set(inv.id, cust.email);
    }
    return map;
  }, [snapshot]);

  function openReminderDialog(risk: PaymentRisk, initialTone: ReminderTone = "polite") {
    const draft = buildReminderContent({ risk, tone: initialTone, businessName, currency });
    setSelectedRisk(risk);
    setTone(initialTone);
    setSubject(draft.subject);
    setBody(draft.body);
  }

  function switchTone(nextTone: ReminderTone) {
    setTone(nextTone);
    if (!selectedRisk) return;
    const draft = buildReminderContent({
      risk: selectedRisk,
      tone: nextTone,
      businessName,
      currency,
    });
    setSubject(draft.subject);
    setBody(draft.body);
  }

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      toast.success("Payment reminder copied to clipboard");
    } catch {
      toast.error("Unable to copy to clipboard");
    }
  }

  const recipientEmail = selectedRisk ? (customerEmailMap.get(selectedRisk.invoiceId) ?? "") : "";
  const mailtoHref = selectedRisk
    ? `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : "#";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Outstanding</p>
          <p className="num mt-1 text-base font-bold">
            {formatCurrency(invAgent.outstanding, currency, true)}
          </p>
          <p className="text-[10px] text-muted-foreground">{invAgent.risks.length} open</p>
        </div>
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Overdue</p>
          <p
            className={cn(
              "num mt-1 text-base font-bold",
              invAgent.overdue > 0 ? "text-warning" : "text-success",
            )}
          >
            {formatCurrency(invAgent.overdue, currency, true)}
          </p>
          <p className="text-[10px] text-muted-foreground">Past due date</p>
        </div>
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Avg Delay</p>
          <p className="num mt-1 text-base font-bold">{invAgent.averageDelay}d</p>
          <p className="text-[10px] text-muted-foreground">Historical norm</p>
        </div>
      </div>

      {/* Aging Summary Strip */}
      <div className="grid grid-cols-5 gap-1.5">
        {invAgent.aging.map((bucket) => (
          <div
            key={bucket.bucket}
            className="rounded-lg border border-border/70 bg-muted/30 px-2 py-2 text-center"
          >
            <p className="truncate text-[9px] font-medium text-muted-foreground">{bucket.bucket}</p>
            <p className="num mt-0.5 text-xs font-bold text-foreground">
              {formatCurrency(bucket.amount, currency, true)}
            </p>
            <p className="text-[9px] text-muted-foreground">{bucket.count} inv</p>
          </div>
        ))}
      </div>

      {/* High-Risk Receivables Table */}
      <div className="rounded-xl border border-border/80 overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/70 bg-muted/30 px-3 py-2">
          <span className="text-xs font-semibold text-foreground">High-Risk Receivables</span>
          <Link
            to="/invoices"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            All invoices <ArrowUpRight className="size-3" />
          </Link>
        </div>
        {invAgent.risks.length === 0 ? (
          <p className="p-6 text-center text-xs text-muted-foreground">
            All invoices are settled — zero open receivables.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-8 px-2.5 text-[10px]">Invoice / Client</TableHead>
                <TableHead className="h-8 px-2.5 text-right text-[10px]">Amount</TableHead>
                <TableHead className="h-8 px-2.5 text-center text-[10px]">Risk</TableHead>
                <TableHead className="h-8 px-2.5 text-right text-[10px]">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invAgent.risks.slice(0, 8).map((risk) => (
                <TableRow key={risk.invoiceId}>
                  <TableCell className="px-2.5 py-2">
                    <Link
                      to="/invoices"
                      search={{ q: risk.invoiceNumber }}
                      className="block text-xs font-semibold text-foreground hover:text-primary"
                    >
                      {risk.invoiceNumber}
                    </Link>
                    <p className="max-w-[150px] truncate text-[11px] text-muted-foreground">
                      {risk.customer}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {risk.daysOverdue > 0
                        ? `${risk.daysOverdue}d overdue`
                        : `Est. ${risk.predictedDelayDays}d delay`}
                    </p>
                  </TableCell>
                  <TableCell className="num px-2.5 py-2 text-right text-xs font-semibold">
                    {formatCurrency(risk.amount, currency, true)}
                  </TableCell>
                  <TableCell className="px-2.5 py-2 text-center">
                    <Badge
                      variant={
                        risk.riskLabel === "high"
                          ? "destructive"
                          : risk.riskLabel === "medium"
                            ? "outline"
                            : "secondary"
                      }
                      className={cn(
                        "text-[10px] capitalize",
                        risk.riskLabel === "medium" && "border-warning/40 text-warning",
                      )}
                    >
                      {risk.riskScore}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-2.5 py-2 text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        openReminderDialog(risk, risk.riskLabel === "high" ? "firm" : "polite")
                      }
                      className="h-7 gap-1 px-2 text-[11px]"
                    >
                      <Mail className="size-3 text-primary" />
                      Draft Reminder
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={Boolean(selectedRisk)} onOpenChange={(open) => !open && setSelectedRisk(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Draft Collection Reminder</DialogTitle>
            <DialogDescription>
              {selectedRisk
                ? `${selectedRisk.invoiceNumber} · ${selectedRisk.customer} · ${formatCurrency(selectedRisk.amount, currency)}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground mr-1">Tone:</span>
              {(
                [
                  ["polite", "Polite Nudge"],
                  ["firm", "Firm Follow-up"],
                  ["escalation", "Escalation"],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={tone === id ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => switchTone(id)}
                >
                  {label}
                </Button>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reminder-subject" className="text-xs">
                Subject
              </Label>
              <Input
                id="reminder-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reminder-body" className="text-xs">
                Message
              </Label>
              <Textarea
                id="reminder-body"
                rows={7}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="text-xs leading-relaxed"
              />
            </div>
          </div>

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => {
                if (!selectedRisk) return;
                const inv = selectedRisk.invoiceNumber;
                const cust = selectedRisk.customer;
                setSelectedRisk(null);
                onConsultPrompt(
                  `Draft a customized collection plan for overdue invoice ${inv} (${cust}) and estimate the cash runway impact if collected this week.`,
                );
              }}
            >
              <Sparkles className="size-3.5 text-primary" /> Refine with AI CFO
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void copyDraft()}>
                <Copy className="mr-1.5 size-3.5" /> Copy Draft
              </Button>
              <Button asChild size="sm">
                <a href={mailtoHref}>
                  <Mail className="mr-1.5 size-3.5" /> Open Mail
                </a>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── 3. Expense Category Breakdown + Anomalies & Duplicates Canvas ────────────

function ExpensesCanvas({ snapshot, currency }: { snapshot: Snapshot; currency: string }) {
  const exp = useMemo(() => expenseAgent(snapshot.expenses), [snapshot.expenses]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Current MTD</p>
          <p className="num mt-1 text-base font-bold">
            {formatCurrency(exp.mtdSpend, currency, true)}
          </p>
          <p className="text-[10px] text-muted-foreground">Month-to-date</p>
        </div>
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">MoM Drift</p>
          <p
            className={cn(
              "num mt-1 text-base font-bold",
              exp.monthOverMonth > 15 ? "text-warning" : "text-foreground",
            )}
          >
            {exp.monthOverMonth >= 0 ? "+" : ""}
            {exp.monthOverMonth.toFixed(1)}%
          </p>
          <p className="text-[10px] text-muted-foreground">
            vs {formatCurrency(exp.priorMtdSpend, currency, true)}
          </p>
        </div>
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
          <p className="text-[11px] text-muted-foreground">Flagged Items</p>
          <p
            className={cn(
              "num mt-1 text-base font-bold",
              exp.anomalies.length + exp.duplicates.length > 0
                ? "text-destructive"
                : "text-success",
            )}
          >
            {exp.anomalies.length + exp.duplicates.length}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {exp.anomalies.length} outliers · {exp.duplicates.length} dupes
          </p>
        </div>
      </div>

      {/* Category Breakdown */}
      <div className="rounded-xl border border-border/80 bg-card/60 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-foreground">Category Spend Breakdown</h3>
          <Link
            to="/expenses"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            Ledger <ArrowUpRight className="size-3" />
          </Link>
        </div>
        <div className="space-y-2">
          {exp.byCategory.slice(0, 6).map((cat) => (
            <Link
              key={cat.category}
              to="/expenses"
              search={{ category: cat.category }}
              className="block rounded-lg p-1.5 transition-colors hover:bg-muted/60"
            >
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="truncate font-medium text-foreground">{cat.category}</span>
                <span className="num shrink-0 text-muted-foreground">
                  <strong className="text-foreground">
                    {formatCurrency(cat.amount, currency, true)}
                  </strong>{" "}
                  ({cat.share.toFixed(0)}%)
                </span>
              </div>
              <Progress value={Math.min(100, Math.round(cat.share))} className="h-1.5" />
            </Link>
          ))}
        </div>
      </div>

      {/* Flagged Anomalies & Duplicates */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-foreground">
          Flagged Anomalies &amp; Duplicates
        </h3>
        {exp.anomalies.length === 0 && exp.duplicates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
            No statistical outliers or 7-day duplicate charges detected.
          </div>
        ) : (
          <div className="space-y-2">
            {exp.anomalies.slice(0, 5).map((anomaly) => (
              <Link
                key={anomaly.id}
                to="/expenses"
                search={{ q: anomaly.vendor }}
                className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/35 p-3 transition-colors hover:border-primary/40"
              >
                <AlertTriangle
                  className={cn(
                    "mt-0.5 size-4 shrink-0",
                    anomaly.severity === "high" ? "text-destructive" : "text-warning",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {anomaly.vendor} · {anomaly.category}
                    </p>
                    <span className="num shrink-0 text-xs font-bold">
                      {formatCurrency(anomaly.amount, currency, true)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{anomaly.reason}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {formatDate(anomaly.date)} · Expected ~
                    {formatCurrency(anomaly.expected, currency, true)} ·{" "}
                    <span className="capitalize font-medium">{anomaly.severity}</span>
                  </p>
                </div>
              </Link>
            ))}

            {exp.duplicates.slice(0, 4).map((dup) => (
              <Link
                key={dup.id}
                to="/expenses"
                search={{ q: dup.vendor }}
                className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 p-3 transition-colors hover:border-warning"
              >
                <Activity className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-foreground">
                      Possible duplicate · {dup.vendor}
                    </p>
                    <span className="num shrink-0 text-xs font-bold">
                      {formatCurrency(dup.amount, currency, true)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{dup.reason}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    Dates: {dup.dates.map((d) => formatDate(d)).join(" & ")}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 4. Default Live Agent Briefing Summary Card ──────────────────────────────

function OverviewBriefingCanvas({
  snapshot,
  currency,
  onSelectView,
  onConsultPrompt,
}: {
  snapshot: Snapshot;
  currency: string;
  onSelectView: (view: ContextCanvasView) => void;
  onConsultPrompt: (prompt: string) => void;
}) {
  const briefing = useMemo(() => {
    const balance = cashBalance(snapshot);
    const cash = cashFlowAgent(snapshot, 3);
    const expense = expenseAgent(snapshot.expenses);
    const invoices = invoiceAgent(snapshot);
    const health = healthAgent(snapshot);
    const tax = taxAgent(snapshot);
    const recs = advisorAgent(snapshot);
    return { balance, cash, expense, invoices, health, tax, recs };
  }, [snapshot]);

  return (
    <div className="space-y-4">
      {/* Composite Business Health Card */}
      <div className="surface-gold p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              Live Agent Briefing
            </p>
            <h3 className="mt-0.5 text-base font-bold text-foreground">
              Business Health Score: {briefing.health.score}/100
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{briefing.health.summary}</p>
          </div>
          <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-primary/35 bg-primary/15 text-lg font-extrabold text-primary">
            {briefing.health.grade}
          </div>
        </div>

        <div className="space-y-2 pt-1">
          {briefing.health.components.map((comp) => (
            <div key={comp.key} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-foreground">{comp.label}</span>
                <span className="num font-semibold text-muted-foreground">{comp.score}/100</span>
              </div>
              <Progress value={comp.score} className="h-1.5" />
            </div>
          ))}
        </div>
      </div>

      {/* Specialist Agent Telemetry Tiles */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onSelectView("runway")}
          className="rounded-xl border border-border/80 bg-muted/35 p-3 text-left transition-colors hover:border-primary/40 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground">Cash Flow Agent</span>
            <Wallet className="size-3.5 text-primary" />
          </div>
          <p className="num mt-1 text-sm font-bold text-foreground">
            {formatCurrency(briefing.balance, currency, true)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {briefing.cash.runwayMonths === null
              ? "Cash-flow positive"
              : `${briefing.cash.runwayMonths}m runway`}{" "}
            · {briefing.cash.confidence}% conf.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectView("invoices")}
          className="rounded-xl border border-border/80 bg-muted/35 p-3 text-left transition-colors hover:border-primary/40 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground">Invoice Agent</span>
            <ReceiptText className="size-3.5 text-primary" />
          </div>
          <p className="num mt-1 text-sm font-bold text-foreground">
            {formatCurrency(briefing.invoices.overdue, currency, true)} overdue
          </p>
          <p className="text-[10px] text-muted-foreground">
            {briefing.invoices.risks.length} open · {briefing.invoices.averageDelay}d avg delay
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectView("expenses")}
          className="rounded-xl border border-border/80 bg-muted/35 p-3 text-left transition-colors hover:border-primary/40 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground">Expense Agent</span>
            <AlertTriangle className="size-3.5 text-primary" />
          </div>
          <p className="num mt-1 text-sm font-bold text-foreground">
            {briefing.expense.anomalies.length + briefing.expense.duplicates.length} flagged
          </p>
          <p className="text-[10px] text-muted-foreground">
            {briefing.expense.monthOverMonth >= 0 ? "+" : ""}
            {briefing.expense.monthOverMonth.toFixed(1)}% MTD drift
          </p>
        </button>

        <Link
          to="/reports"
          className="rounded-xl border border-border/80 bg-muted/35 p-3 text-left transition-colors hover:border-primary/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground">Tax Agent</span>
            <FileBarChart className="size-3.5 text-primary" />
          </div>
          <p className="num mt-1 text-sm font-bold text-foreground">
            {formatCurrency(briefing.tax.gstPayable, currency, true)} GST
          </p>
          <p className="text-[10px] text-muted-foreground">
            {briefing.tax.quarterLabel} · Due in {Math.abs(briefing.tax.daysToFiling)}d
          </p>
        </Link>
      </div>

      {/* Advisor Recommendations */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-foreground">Top Advisor Moves</h3>
          <span className="text-[10px] text-muted-foreground">Click to ask AI CFO</span>
        </div>
        {briefing.recs.slice(0, 3).map((rec) => (
          <button
            key={rec.id}
            type="button"
            onClick={() =>
              onConsultPrompt(
                `Break down this recommendation and give me a concrete execution plan: "${rec.title}" (${rec.detail})`,
              )
            }
            className="w-full rounded-xl border border-border/80 bg-card/70 p-3 text-left transition-colors hover:border-primary/45 hover:bg-primary/5 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Lightbulb className="size-3.5 shrink-0 text-primary" />
                {rec.title}
              </span>
              <Badge
                variant={rec.impact === "high" ? "destructive" : "secondary"}
                className="shrink-0 text-[10px] capitalize"
              >
                {rec.impact}
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{rec.action}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
