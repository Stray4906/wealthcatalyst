import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { z } from "zod";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  Clock,
  Database,
  Flame,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  invoiceAgent,
  simulateScenario,
  type ScenarioMonthPoint,
  type ScenarioParams,
} from "@/lib/agents";
import { formatCurrency } from "@/lib/format";
import { useSnapshot } from "@/lib/queries";
import { seedDemoData } from "@/lib/seed";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace-context";

const ScenariosSearchSchema = z.object({
  hires: z.coerce.number().min(0).max(100).optional(),
  hireCost: z.coerce.number().min(0).max(100_000_000).optional(),
  revPct: z.coerce.number().min(-95).max(500).optional(),
  opexCutPct: z.coerce.number().min(-100).max(95).optional(),
  delayDays: z.coerce.number().min(0).max(365).optional(),
  oneTime: z.coerce.number().min(-1_000_000_000).max(1_000_000_000).optional(),
  horizon: z.coerce
    .number()
    .transform((n) => (n === 12 ? (12 as const) : (6 as const)))
    .optional(),
});

export const Route = createFileRoute("/_authenticated/scenarios")({
  validateSearch: (search: Record<string, unknown>) => {
    const parsed = ScenariosSearchSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  head: () => ({
    meta: [
      { title: "What-If Runway Simulator — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Interactive runway simulator to stress-test hiring, revenue shifts, receivable delays, and capital events in real time.",
      },
      { property: "og:title", content: "What-If Runway Simulator — Wealth Catalyst" },
      {
        property: "og:description",
        content:
          "Model hiring plans, OpEx trims, payment delays, and bridge rounds against your live financial ledger.",
      },
    ],
  }),
  component: ScenariosPage,
});

type ScenarioPreset = {
  id: string;
  label: string;
  description: string;
  apply: (isInr: boolean) => Omit<ScenarioParams, "horizonMonths">;
};

function defaultCostPerHire(isInr: boolean): number {
  return isInr ? 150_000 : 10_000;
}

function buildBaselineParams(isInr: boolean, horizonMonths: 6 | 12 = 6): ScenarioParams {
  return {
    newHiresCount: 0,
    costPerHireMonthly: defaultCostPerHire(isInr),
    revenueDeltaPercent: 0,
    opexCutPercent: 0,
    receivableDelayDays: 0,
    oneTimeCapexOrFunding: 0,
    horizonMonths,
  };
}

const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "hire-3",
    label: "Hire 3 Engineers",
    description: "Add 3 engineering hires to model payroll expansion",
    apply: (isInr) => ({
      newHiresCount: 3,
      costPerHireMonthly: defaultCostPerHire(isInr),
      revenueDeltaPercent: 0,
      opexCutPercent: 0,
      receivableDelayDays: 0,
      oneTimeCapexOrFunding: 0,
    }),
  },
  {
    id: "delay-45d",
    label: "Top Customer Delays 45d",
    description: "Push expected open receivables out by 45 days",
    apply: (isInr) => ({
      newHiresCount: 0,
      costPerHireMonthly: defaultCostPerHire(isInr),
      revenueDeltaPercent: 0,
      opexCutPercent: 0,
      receivableDelayDays: 45,
      oneTimeCapexOrFunding: 0,
    }),
  },
  {
    id: "opex-trim-20",
    label: "20% OpEx Trim",
    description: "Reduce baseline monthly operating spend by 20%",
    apply: (isInr) => ({
      newHiresCount: 0,
      costPerHireMonthly: defaultCostPerHire(isInr),
      revenueDeltaPercent: 0,
      opexCutPercent: 20,
      receivableDelayDays: 0,
      oneTimeCapexOrFunding: 0,
    }),
  },
  {
    id: "bridge-round",
    label: "Bridge Round",
    description: "Inject one-time bridge capital into Month 1",
    apply: (isInr) => ({
      newHiresCount: 0,
      costPerHireMonthly: defaultCostPerHire(isInr),
      revenueDeltaPercent: 0,
      opexCutPercent: 0,
      receivableDelayDays: 0,
      oneTimeCapexOrFunding: isInr ? 5_000_000 : 500_000,
    }),
  },
];

function formatSignedCurrency(value: number, currency: string, compact = false): string {
  if (value === 0) return formatCurrency(0, currency, compact);
  const sign = value > 0 ? "+" : "-";
  return `${sign}${formatCurrency(Math.abs(value), currency, compact)}`;
}

function formatRunway(months: number | null): string {
  return months === null ? "Cash+" : `${months} mo`;
}

function ScenariosPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/_authenticated/scenarios" });
  const { data: snapshot, isLoading, refetch } = useSnapshot();
  const { mode, organizationId, userId, role, canWrite } = useWorkspace();

  const currency = snapshot?.business?.currency ?? "INR";
  const isInr = currency === "INR";

  const [params, setParams] = useState<ScenarioParams>(() => {
    const base = buildBaselineParams(true, search.horizon ?? 6);
    return {
      newHiresCount: search.hires ?? base.newHiresCount,
      costPerHireMonthly: search.hireCost ?? base.costPerHireMonthly,
      revenueDeltaPercent: search.revPct ?? base.revenueDeltaPercent,
      opexCutPercent: search.opexCutPct ?? base.opexCutPercent,
      receivableDelayDays: search.delayDays ?? base.receivableDelayDays,
      oneTimeCapexOrFunding: search.oneTime ?? base.oneTimeCapexOrFunding,
      horizonMonths: search.horizon ?? base.horizonMonths,
    };
  });
  const [showBufferLine, setShowBufferLine] = useState(true);
  const [showNetBars, setShowNetBars] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const prevCurrencyRef = useRef(currency);
  useEffect(() => {
    if (prevCurrencyRef.current !== currency) {
      prevCurrencyRef.current = currency;
      setParams((prev) => ({
        ...prev,
        costPerHireMonthly: search.hireCost ?? defaultCostPerHire(currency === "INR"),
      }));
    }
  }, [currency, search.hireCost]);

  const simulation = useMemo(() => {
    if (!snapshot) return null;
    return simulateScenario(snapshot, params);
  }, [snapshot, params]);

  const openReceivables = useMemo(() => {
    if (!snapshot) return { count: 0, total: 0 };
    const inv = invoiceAgent(snapshot);
    return { count: inv.risks.length, total: inv.outstanding };
  }, [snapshot]);

  const empty =
    !!snapshot &&
    snapshot.incomes.length === 0 &&
    snapshot.expenses.length === 0 &&
    snapshot.invoices.length === 0;

  const isModified =
    params.newHiresCount !== 0 ||
    params.revenueDeltaPercent !== 0 ||
    params.opexCutPercent !== 0 ||
    params.receivableDelayDays !== 0 ||
    params.oneTimeCapexOrFunding !== 0;

  const activePresetId = useMemo(() => {
    const match = SCENARIO_PRESETS.find((preset) => {
      const target = preset.apply(isInr);
      return (
        params.newHiresCount === target.newHiresCount &&
        params.costPerHireMonthly === target.costPerHireMonthly &&
        params.revenueDeltaPercent === target.revenueDeltaPercent &&
        params.opexCutPercent === target.opexCutPercent &&
        params.receivableDelayDays === target.receivableDelayDays &&
        params.oneTimeCapexOrFunding === target.oneTimeCapexOrFunding
      );
    });
    return match?.id ?? null;
  }, [params, isInr]);

  async function loadDemo() {
    setSeeding(true);
    try {
      await seedDemoData({ mode, organizationId, userId, role });
      await refetch();
      toast.success("Sample dataset loaded — ready for What-If runway simulation");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load sample dataset");
    } finally {
      setSeeding(false);
    }
  }

  function handleAskAiCfo() {
    if (!simulation) return;
    const addedPayroll = params.newHiresCount * params.costPerHireMonthly;
    const runwaySummary =
      simulation.runwayMonthsDelta !== null
        ? `${simulation.runwayMonthsDelta > 0 ? "+" : ""}${simulation.runwayMonthsDelta} months (${formatRunway(simulation.baselineRunwayMonths)} → ${formatRunway(simulation.simulatedRunwayMonths)})`
        : `${formatRunway(simulation.baselineRunwayMonths)} → ${formatRunway(simulation.simulatedRunwayMonths)}`;

    const promptLines = [
      `Stress-test this ${params.horizonMonths}-month what-if scenario against our live ledger and advise on cash risks and mitigation moves:`,
      `- Hiring plan: ${params.newHiresCount} new hires at ${formatCurrency(params.costPerHireMonthly, currency)}/mo (${formatSignedCurrency(addedPayroll, currency)}/mo payroll)`,
      `- Revenue delta: ${params.revenueDeltaPercent > 0 ? "+" : ""}${params.revenueDeltaPercent}%`,
      `- OpEx trim: ${params.opexCutPercent}%`,
      `- Receivable delay: +${params.receivableDelayDays} days`,
      `- One-time funding / capex: ${formatSignedCurrency(params.oneTimeCapexOrFunding, currency)}`,
      `Projected simulator results: Ending cash Δ ${formatSignedCurrency(simulation.endingCashDelta, currency)}, Runway Δ ${runwaySummary}, Monthly burn Δ ${formatSignedCurrency(simulation.monthlyBurnDelta, currency)}/mo, Lowest cash ${formatCurrency(simulation.lowestCashPoint.cash, currency)} in ${simulation.lowestCashPoint.label}${simulation.bufferBreachMonth ? `, 1-month burn buffer breached in ${simulation.bufferBreachMonth}` : ", no 1-month burn buffer breach"}.`,
    ];

    void navigate({
      to: "/chat",
      search: { prompt: promptLines.join("\n") },
    });
  }

  if (isLoading || !simulation) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
          <Skeleton className="h-[560px] w-full rounded-2xl" />
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-32 w-full rounded-2xl" />
              ))}
            </div>
            <Skeleton className="h-[410px] w-full rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  const hireMax = isInr ? 500_000 : 25_000;
  const hireMin = isInr ? 50_000 : 3_000;
  const hireStep = isInr ? 25_000 : 1_000;
  const capexMin = isInr ? -5_000_000 : -250_000;
  const capexMax = isInr ? 10_000_000 : 1_000_000;
  const capexStep = isInr ? 250_000 : 25_000;

  const endingCashTone =
    simulation.endingCashDelta > 0
      ? "positive"
      : simulation.endingCashDelta < 0
        ? "negative"
        : "neutral";

  const runwayDisplay = (() => {
    if (simulation.runwayMonthsDelta !== null) {
      const d = simulation.runwayMonthsDelta;
      return `${d > 0 ? "+" : ""}${d} mo`;
    }
    if (simulation.baselineRunwayMonths === null && simulation.simulatedRunwayMonths === null) {
      return "Cash+";
    }
    if (simulation.baselineRunwayMonths === null && simulation.simulatedRunwayMonths !== null) {
      return `${simulation.simulatedRunwayMonths} mo`;
    }
    return "+∞ (Cash+)";
  })();

  const runwayTone = (() => {
    if (simulation.runwayMonthsDelta !== null) {
      if (simulation.runwayMonthsDelta > 0) return "positive";
      if (simulation.runwayMonthsDelta < 0) return "negative";
      return "neutral";
    }
    if (simulation.baselineRunwayMonths === null && simulation.simulatedRunwayMonths !== null) {
      return "warning";
    }
    if (simulation.baselineRunwayMonths !== null && simulation.simulatedRunwayMonths === null) {
      return "positive";
    }
    return "neutral";
  })();

  const burnTone =
    simulation.monthlyBurnDelta < 0
      ? "positive"
      : simulation.monthlyBurnDelta > 0
        ? "negative"
        : "neutral";

  const bufferLabel =
    simulation.criticalBufferKind === "net_burn" ? "1-Mo Burn Buffer" : "1-Mo OpEx Buffer";

  return (
    <div className="space-y-6">
      <PageHeader
        title="What-If Runway Simulator"
        description="Stress-test headcount, revenue shifts, OpEx cuts, customer payment delays, and capex or funding in real time."
        action={
          <Button className="gap-2 font-semibold shadow-sm" onClick={handleAskAiCfo}>
            <Sparkles className="size-4" />
            Ask AI CFO to stress-test this scenario
          </Button>
        }
      />

      {empty && (
        <div className="surface flex flex-wrap items-center justify-between gap-4 border-primary/30 bg-primary-soft/40 p-5">
          <div>
            <p className="text-sm font-semibold">No ledger history yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              You can simulate hiring and capital events from a blank baseline, or load the 18-month
              Geosense sample dataset first.
            </p>
          </div>
          {canWrite && (
            <Button onClick={() => void loadDemo()} disabled={seeding} className="gap-2">
              <Database className="size-4" />
              {seeding ? "Loading…" : "Explore with sample dataset"}
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[380px_1fr] lg:items-start">
        {/* Left Control Column */}
        <GlassPanel
          title="Scenario Controls"
          subtitle={`Starting cash ${formatCurrency(simulation.startingCash, currency, true)}`}
          action={
            isModified ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setParams(buildBaselineParams(isInr, params.horizonMonths))}
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            ) : (
              <Badge variant="outline" className="text-[11px]">
                Baseline
              </Badge>
            )
          }
        >
          <div className="space-y-5">
            {/* Preset Scenario Pills */}
            <div className="space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Preset Scenarios
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SCENARIO_PRESETS.map((preset) => {
                  const active = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      aria-pressed={active}
                      onClick={() =>
                        setParams((prev) => ({
                          ...preset.apply(isInr),
                          horizonMonths: prev.horizonMonths,
                        }))
                      }
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "border-primary bg-primary text-primary-foreground shadow-2xs font-semibold"
                          : "border-border bg-muted/50 text-foreground hover:border-primary/40 hover:bg-primary/10",
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Horizon Selector */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/35 p-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <CalendarClock className="size-4 text-primary" />
                <span>Projection Horizon</span>
              </div>
              <div
                role="group"
                aria-label="Projection Horizon"
                className="inline-flex rounded-lg border border-border/80 bg-background/90 p-0.5"
              >
                {([6, 12] as const).map((h) => {
                  const selected = params.horizonMonths === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setParams((prev) => ({ ...prev, horizonMonths: h }))}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                        selected
                          ? "bg-primary text-primary-foreground font-semibold shadow-2xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {h}M
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Hiring Sliders */}
            <div className="space-y-4 border-t border-border/70 pt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="slider-hires" className="flex items-center gap-1.5 font-medium">
                    <Users className="size-3.5 text-primary" />
                    New Hires
                  </Label>
                  <span className="num font-semibold text-foreground">
                    {params.newHiresCount} {params.newHiresCount === 1 ? "hire" : "hires"}
                  </span>
                </div>
                <Slider
                  id="slider-hires"
                  aria-label="New Hires"
                  min={0}
                  max={20}
                  step={1}
                  value={[params.newHiresCount]}
                  onValueChange={([val]) =>
                    setParams((prev) => ({ ...prev, newHiresCount: val ?? 0 }))
                  }
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="slider-hire-cost" className="font-medium text-muted-foreground">
                    Monthly Cost / Hire
                  </Label>
                  <span className="num font-semibold text-foreground">
                    {formatCurrency(params.costPerHireMonthly, currency, true)}/mo
                  </span>
                </div>
                <Slider
                  id="slider-hire-cost"
                  aria-label="Monthly Cost per Hire"
                  min={hireMin}
                  max={hireMax}
                  step={hireStep}
                  value={[params.costPerHireMonthly]}
                  onValueChange={([val]) =>
                    setParams((prev) => ({
                      ...prev,
                      costPerHireMonthly: val ?? defaultCostPerHire(isInr),
                    }))
                  }
                />
                {params.newHiresCount > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    Adds{" "}
                    <span className="num font-semibold text-foreground">
                      {formatCurrency(params.newHiresCount * params.costPerHireMonthly, currency)}
                    </span>
                    /mo to payroll
                  </p>
                )}
              </div>
            </div>

            {/* Revenue & OpEx Sliders */}
            <div className="space-y-4 border-t border-border/70 pt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="slider-revenue" className="flex items-center gap-1.5 font-medium">
                    <TrendingUp className="size-3.5 text-success" />
                    Revenue Change
                  </Label>
                  <span
                    className={cn(
                      "num font-semibold",
                      params.revenueDeltaPercent > 0
                        ? "text-success"
                        : params.revenueDeltaPercent < 0
                          ? "text-destructive"
                          : "text-foreground",
                    )}
                  >
                    {params.revenueDeltaPercent > 0 ? "+" : ""}
                    {params.revenueDeltaPercent}%
                  </span>
                </div>
                <Slider
                  id="slider-revenue"
                  aria-label="Revenue Change Percentage"
                  min={-60}
                  max={100}
                  step={5}
                  value={[params.revenueDeltaPercent]}
                  onValueChange={([val]) =>
                    setParams((prev) => ({ ...prev, revenueDeltaPercent: val ?? 0 }))
                  }
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="slider-opex" className="flex items-center gap-1.5 font-medium">
                    <TrendingDown className="size-3.5 text-primary" />
                    OpEx Trim
                  </Label>
                  <span
                    className={cn(
                      "num font-semibold",
                      params.opexCutPercent > 0 ? "text-success" : "text-foreground",
                    )}
                  >
                    {params.opexCutPercent}% cut
                  </span>
                </div>
                <Slider
                  id="slider-opex"
                  aria-label="OpEx Trim Percentage"
                  min={0}
                  max={50}
                  step={5}
                  value={[params.opexCutPercent]}
                  onValueChange={([val]) =>
                    setParams((prev) => ({ ...prev, opexCutPercent: val ?? 0 }))
                  }
                />
              </div>
            </div>

            {/* Working Capital & Capital Events */}
            <div className="space-y-4 border-t border-border/70 pt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="slider-delay" className="flex items-center gap-1.5 font-medium">
                    <Clock className="size-3.5 text-warning" />
                    Receivable Delay
                  </Label>
                  <span
                    className={cn(
                      "num font-semibold",
                      params.receivableDelayDays > 0 ? "text-warning" : "text-foreground",
                    )}
                  >
                    +{params.receivableDelayDays}d
                  </span>
                </div>
                <Slider
                  id="slider-delay"
                  aria-label="Receivable Delay Days"
                  min={0}
                  max={90}
                  step={5}
                  value={[params.receivableDelayDays]}
                  onValueChange={([val]) =>
                    setParams((prev) => ({ ...prev, receivableDelayDays: val ?? 0 }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">
                  {openReceivables.count > 0
                    ? `Applies to ${openReceivables.count} open ${openReceivables.count === 1 ? "invoice" : "invoices"} (${formatCurrency(openReceivables.total, currency, true)} AR)`
                    : "No open invoices — add invoices to stress-test AR timing"}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="slider-capex" className="flex items-center gap-1.5 font-medium">
                    <Banknote className="size-3.5 text-primary" />
                    One-Time Funding / CapEx
                  </Label>
                  <span
                    className={cn(
                      "num font-semibold",
                      params.oneTimeCapexOrFunding > 0
                        ? "text-success"
                        : params.oneTimeCapexOrFunding < 0
                          ? "text-destructive"
                          : "text-foreground",
                    )}
                  >
                    {formatSignedCurrency(params.oneTimeCapexOrFunding, currency, true)}
                  </span>
                </div>
                <Slider
                  id="slider-capex"
                  aria-label="One-Time Funding or CapEx"
                  min={capexMin}
                  max={capexMax}
                  step={capexStep}
                  value={[params.oneTimeCapexOrFunding]}
                  onValueChange={([val]) =>
                    setParams((prev) => ({ ...prev, oneTimeCapexOrFunding: val ?? 0 }))
                  }
                />
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>{formatCurrency(capexMin, currency, true)} CapEx</span>
                  <span>Neutral</span>
                  <span>+{formatCurrency(capexMax, currency, true)} Funding</span>
                </div>
              </div>
            </div>
          </div>
        </GlassPanel>

        {/* Right Visualization Column */}
        <div className="space-y-5">
          {/* 3 Live Delta Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-3">
            <KpiCard
              label="Ending Cash Δ"
              value={formatSignedCurrency(simulation.endingCashDelta, currency, true)}
              icon={Banknote}
              tone={endingCashTone}
              footer={`${formatCurrency(simulation.baselineEndingCash, currency, true)} → ${formatCurrency(simulation.simulatedEndingCash, currency, true)}`}
            />
            <KpiCard
              label="Runway Δ"
              value={runwayDisplay}
              icon={Clock}
              tone={runwayTone}
              footer={`Baseline ${formatRunway(simulation.baselineRunwayMonths)} → Sim ${formatRunway(simulation.simulatedRunwayMonths)}`}
            />
            <KpiCard
              label="Monthly Burn Δ"
              value={`${formatSignedCurrency(simulation.monthlyBurnDelta, currency, true)}/mo`}
              icon={Flame}
              tone={burnTone}
              footer={`Net ${formatSignedCurrency(simulation.baselineMonthlyNet, currency, true)} → ${formatSignedCurrency(simulation.simulatedMonthlyNet, currency, true)}/mo`}
            />
          </div>

          {/* Buffer Status Banner */}
          {simulation.bufferBreachMonth ? (
            <div className="surface flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/10 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="size-4 shrink-0 text-destructive" />
                <p className="text-foreground">
                  <strong className="text-destructive">
                    Buffer breach in {simulation.bufferBreachMonth}:
                  </strong>{" "}
                  Simulated cash drops below the {bufferLabel.toLowerCase()} (
                  <span className="num font-semibold">
                    {formatCurrency(simulation.criticalBufferCash, currency)}
                  </span>
                  ). Lowest point:{" "}
                  <span className="num font-semibold">
                    {formatCurrency(simulation.lowestCashPoint.cash, currency)}
                  </span>{" "}
                  in {simulation.lowestCashPoint.label}.
                </p>
              </div>
              <Badge variant="destructive">At Risk</Badge>
            </div>
          ) : (
            <div className="surface flex flex-wrap items-center justify-between gap-3 border-success/30 bg-success/5 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="size-4 shrink-0 text-success" />
                <p className="text-foreground">
                  Cash stays above {bufferLabel.toLowerCase()} (
                  <span className="num font-semibold">
                    {formatCurrency(simulation.criticalBufferCash, currency, true)}
                  </span>
                  ) across all {params.horizonMonths} months. Lowest cash point:{" "}
                  <span className="num font-semibold">
                    {formatCurrency(simulation.lowestCashPoint.cash, currency, true)}
                  </span>{" "}
                  ({simulation.lowestCashPoint.label}).
                </p>
              </div>
              <Badge variant="secondary" className="bg-success/15 text-success">
                Buffer Safe
              </Badge>
            </div>
          )}

          {/* Dual-Curve Recharts Chart */}
          <GlassPanel
            title="Cash Trajectory: Baseline vs. Simulated"
            subtitle={`${params.horizonMonths}-month forecast · Solid baseline vs. dashed what-if curve`}
            action={
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <Switch
                    checked={showBufferLine}
                    onCheckedChange={setShowBufferLine}
                    aria-label="Toggle critical buffer line"
                  />
                  <span>{bufferLabel}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <Switch
                    checked={showNetBars}
                    onCheckedChange={setShowNetBars}
                    aria-label="Toggle simulated monthly net bars"
                  />
                  <span>Monthly net</span>
                </label>
                <AgentBadge name="Cash Flow Agent" />
              </div>
            }
          >
            <div className="h-[340px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={simulation.points}
                  margin={{ top: 14, right: 14, left: 4, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="scenarioBaselineFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-chart-4)" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="var(--color-chart-4)" stopOpacity={0} />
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
                    width={76}
                  />
                  <RTooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0]?.payload as ScenarioMonthPoint | undefined;
                      if (!row) return null;
                      const cashDiff = row.simulatedCash - row.baselineCash;
                      return (
                        <div className="rounded-xl border border-border bg-popover p-3 shadow-xl text-xs space-y-1.5 min-w-[240px]">
                          <div className="flex items-center justify-between border-b border-border/70 pb-1.5">
                            <span className="font-semibold text-foreground">{label}</span>
                            <span
                              className={cn(
                                "num rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                cashDiff >= 0
                                  ? "bg-success/15 text-success"
                                  : "bg-destructive/15 text-destructive",
                              )}
                            >
                              {formatSignedCurrency(cashDiff, currency, true)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Baseline cash:</span>
                            <span className="num font-medium text-foreground">
                              {formatCurrency(row.baselineCash, currency)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Simulated cash:</span>
                            <span className="num font-semibold text-primary">
                              {formatCurrency(row.simulatedCash, currency)}
                            </span>
                          </div>
                          <div className="border-t border-border/70 pt-1.5 space-y-1 text-[11px]">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Sim revenue:</span>
                              <span className="num text-foreground">
                                {formatCurrency(row.simulatedRevenue, currency, true)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Sim expenses:</span>
                              <span className="num text-foreground">
                                {formatCurrency(row.simulatedExpenses, currency, true)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Sim monthly net:</span>
                              <span
                                className={cn(
                                  "num font-medium",
                                  row.simulatedMonthlyNet >= 0
                                    ? "text-success"
                                    : "text-destructive",
                                )}
                              >
                                {formatSignedCurrency(row.simulatedMonthlyNet, currency, true)}
                              </span>
                            </div>
                            {row.simulatedReceivables > 0 && (
                              <div className="flex justify-between gap-4">
                                <span className="text-muted-foreground">AR inflow:</span>
                                <span className="num text-success">
                                  +{formatCurrency(row.simulatedReceivables, currency, true)}
                                </span>
                              </div>
                            )}
                            {row.oneTimeCashDelta !== 0 && (
                              <div className="flex justify-between gap-4">
                                <span className="text-muted-foreground">One-time event:</span>
                                <span
                                  className={cn(
                                    "num font-medium",
                                    row.oneTimeCashDelta > 0 ? "text-success" : "text-destructive",
                                  )}
                                >
                                  {formatSignedCurrency(row.oneTimeCashDelta, currency, true)}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {showNetBars && (
                    <Bar
                      dataKey="simulatedMonthlyNet"
                      name="Simulated Monthly Net"
                      fill="var(--color-chart-3)"
                      fillOpacity={0.28}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={26}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="baselineCash"
                    name="Baseline Cash (Solid)"
                    stroke="var(--color-chart-4)"
                    strokeWidth={2.5}
                    fill="url(#scenarioBaselineFill)"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="simulatedCash"
                    name="Simulated Cash (Dashed)"
                    stroke="var(--color-chart-1)"
                    strokeWidth={2.75}
                    strokeDasharray="6 4"
                    dot={{ r: 3, fill: "var(--color-chart-1)" }}
                    activeDot={{ r: 5 }}
                  />
                  {showBufferLine && (
                    <ReferenceLine
                      y={simulation.criticalBufferCash}
                      stroke="var(--color-destructive)"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      ifOverflow="extendDomain"
                      label={{
                        value: `${bufferLabel} (${formatCurrency(simulation.criticalBufferCash, currency, true)})`,
                        position: "insideTopRight",
                        fill: "var(--color-destructive)",
                        fontSize: 11,
                      }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </GlassPanel>

          {/* Month-by-Month Schedule Table */}
          <GlassPanel
            title="Month-by-Month Cash Schedule"
            subtitle="Compare projected baseline balances against your stressed scenario"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-[11px] text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Month</th>
                    <th className="py-2 px-3 text-right font-medium">Baseline Cash</th>
                    <th className="py-2 px-3 text-right font-medium">Simulated Cash</th>
                    <th className="py-2 px-3 text-right font-medium">Variance</th>
                    <th className="py-2 px-3 text-right font-medium">Sim Net / Mo</th>
                    <th className="py-2 pl-3 text-right font-medium">AR Inflow</th>
                  </tr>
                </thead>
                <tbody>
                  {simulation.points.map((point) => {
                    const diff = point.simulatedCash - point.baselineCash;
                    const breached =
                      simulation.criticalBufferCash > 0
                        ? point.simulatedCash < simulation.criticalBufferCash
                        : point.simulatedCash < 0;
                    return (
                      <tr
                        key={point.key}
                        className={cn(
                          "border-b border-border/50 last:border-0",
                          breached && "bg-destructive/5",
                        )}
                      >
                        <td className="py-2 pr-3 font-medium text-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            {point.label}
                            {breached && (
                              <span
                                className="size-1.5 rounded-full bg-destructive"
                                title="Below critical buffer"
                              />
                            )}
                          </span>
                        </td>
                        <td className="num py-2 px-3 text-right text-muted-foreground">
                          {formatCurrency(point.baselineCash, currency, true)}
                        </td>
                        <td className="num py-2 px-3 text-right font-semibold text-foreground">
                          {formatCurrency(point.simulatedCash, currency, true)}
                        </td>
                        <td
                          className={cn(
                            "num py-2 px-3 text-right font-medium",
                            diff > 0
                              ? "text-success"
                              : diff < 0
                                ? "text-destructive"
                                : "text-muted-foreground",
                          )}
                        >
                          {formatSignedCurrency(diff, currency, true)}
                        </td>
                        <td
                          className={cn(
                            "num py-2 px-3 text-right font-medium",
                            point.simulatedMonthlyNet >= 0 ? "text-success" : "text-destructive",
                          )}
                        >
                          {formatSignedCurrency(point.simulatedMonthlyNet, currency, true)}
                        </td>
                        <td className="num py-2 pl-3 text-right text-muted-foreground">
                          {point.simulatedReceivables > 0
                            ? `+${formatCurrency(point.simulatedReceivables, currency, true)}`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassPanel>
        </div>
      </div>
    </div>
  );
}
