import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Clock,
  FileBarChart,
  FlaskConical,
  LineChart,
  Moon,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingDown,
  Users,
  Wallet,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentBadge } from "@/components/kpi";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { WealthCatalystLogo } from "@/components/wealth-catalyst-logo";
import { supabase } from "@/integrations/supabase/client";
import {
  cashFlowAgent,
  expenseAgent,
  healthAgent,
  simulateScenario,
  type HealthScore,
  type ScenarioParams,
  type ScenarioSimulation,
} from "@/lib/agents";
import { formatCurrency } from "@/lib/format";
import { localDb } from "@/lib/local-db";
import { seedDemoData } from "@/lib/seed";
import type { Expense, Income, Invoice, Snapshot } from "@/lib/types";
import { cn } from "@/lib/utils";
import { enterSandboxMode, isSandboxMode } from "@/lib/workspace-mode";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Wealth Catalyst — Autonomous AI Financial Intelligence" },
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

/** Canonical 6 specialist agents matching src/lib/agents.ts exports. */
const AGENTS = [
  {
    icon: Wallet,
    name: "Cash Flow Agent",
    tag: "Forecast & Runway",
    detail:
      "Completed-month OLS + seasonal decomposition, rolling out-of-sample backtest, 3-month confidence bands & AR-coupled runway.",
  },
  {
    icon: AlertTriangle,
    name: "Expense Intelligence Agent",
    tag: "Outliers & Dupes",
    detail:
      "Per-category Median + MAD modified z-score outliers, 7-day duplicate vendor billing detection & MTD spend drift alerts.",
  },
  {
    icon: ReceiptText,
    name: "Invoice Agent",
    tag: "AR Delay Risk",
    detail:
      "Ensemble payment-delay prediction from customer settlement history, invoice size pressure & 5-bucket receivables aging.",
  },
  {
    icon: ShieldCheck,
    name: "Business Health Agent",
    tag: "Grade A–E",
    detail:
      "Weighted 5-factor scoring across profitability, liquidity, receivables, growth & cash flow stability with monthly A–E grading.",
  },
  {
    icon: FileBarChart,
    name: "Tax & Compliance Agent",
    tag: "GST & Filings",
    detail:
      "Fiscal-year-aware quarterly GST liability, ITC-ineligible category exclusions, advance tax & filing calendar countdown.",
  },
  {
    icon: BrainCircuit,
    name: "Financial Advisor Agent",
    tag: "Board Actions",
    detail:
      "Synthesizes telemetry from all five specialist peer agents into ranked, high-impact capital moves with direct ledger links.",
  },
] as const;

/** Fixed reference clock so the interactive landing preview is 100% deterministic across SSR and client hydration. */
const HERO_NOW = new Date(2026, 11, 8, 12, 0, 0);
const HERO_CURRENCY = "INR";
const SAMPLE_QUESTION = "Why did OpEx jump?";

const HERO_SAMPLE_INCOMES: Income[] = [
  // Jun–Nov 2026 completed months (steady SaaS + geospatial growth)
  {
    id: "h-inc-1",
    date: "2026-06-06",
    amount: 8_80_000,
    source: "Drone Survey Contracts",
    category: "Service Revenue",
    customer_id: "h-cust-1",
    notes: null,
  },
  {
    id: "h-inc-2",
    date: "2026-06-19",
    amount: 6_20_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-2",
    notes: null,
  },
  {
    id: "h-inc-3",
    date: "2026-07-05",
    amount: 9_20_000,
    source: "Drone Survey Contracts",
    category: "Service Revenue",
    customer_id: "h-cust-1",
    notes: null,
  },
  {
    id: "h-inc-4",
    date: "2026-07-20",
    amount: 6_60_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-2",
    notes: null,
  },
  {
    id: "h-inc-5",
    date: "2026-08-06",
    amount: 9_60_000,
    source: "Drone Survey Contracts",
    category: "Service Revenue",
    customer_id: "h-cust-3",
    notes: null,
  },
  {
    id: "h-inc-6",
    date: "2026-08-21",
    amount: 7_00_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-2",
    notes: null,
  },
  {
    id: "h-inc-7",
    date: "2026-09-04",
    amount: 10_10_000,
    source: "Drone Survey Contracts",
    category: "Service Revenue",
    customer_id: "h-cust-1",
    notes: null,
  },
  {
    id: "h-inc-8",
    date: "2026-09-18",
    amount: 7_40_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-3",
    notes: null,
  },
  {
    id: "h-inc-9",
    date: "2026-10-05",
    amount: 10_60_000,
    source: "Drone Survey Contracts",
    category: "Service Revenue",
    customer_id: "h-cust-2",
    notes: null,
  },
  {
    id: "h-inc-10",
    date: "2026-10-20",
    amount: 7_70_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-1",
    notes: null,
  },
  {
    id: "h-inc-11",
    date: "2026-11-05",
    amount: 11_10_000,
    source: "Drone Survey Contracts",
    category: "Service Revenue",
    customer_id: "h-cust-3",
    notes: null,
  },
  {
    id: "h-inc-12",
    date: "2026-11-19",
    amount: 8_10_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-2",
    notes: null,
  },
  // Dec MTD 2026 receipts
  {
    id: "h-inc-13",
    date: "2026-12-03",
    amount: 11_40_000,
    source: "Enterprise Milestone",
    category: "Service Revenue",
    customer_id: "h-cust-1",
    notes: null,
  },
  {
    id: "h-inc-14",
    date: "2026-12-06",
    amount: 7_20_000,
    source: "GIS Analytics SaaS",
    category: "Subscriptions",
    customer_id: "h-cust-2",
    notes: null,
  },
];

const HERO_SAMPLE_EXPENSES: Expense[] = [
  // Jun 2026: 13.4L total
  {
    id: "h-exp-jun-1",
    date: "2026-06-01",
    amount: 9_80_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-jun-2",
    date: "2026-06-05",
    amount: 1_05_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-jun-3",
    date: "2026-06-12",
    amount: 2_55_000,
    vendor: "Prestige Tech Park & SaaS",
    category: "Rent",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  // Jul 2026: 14.1L total
  {
    id: "h-exp-jul-1",
    date: "2026-07-01",
    amount: 10_20_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-jul-2",
    date: "2026-07-05",
    amount: 1_12_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-jul-3",
    date: "2026-07-12",
    amount: 2_78_000,
    vendor: "Prestige Tech Park & SaaS",
    category: "Rent",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  // Aug 2026: 15.0L total
  {
    id: "h-exp-aug-1",
    date: "2026-08-01",
    amount: 10_80_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-aug-2",
    date: "2026-08-05",
    amount: 1_18_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-aug-3",
    date: "2026-08-12",
    amount: 3_02_000,
    vendor: "Prestige Tech Park & SaaS",
    category: "Rent",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  // Sep 2026: 16.4L total
  {
    id: "h-exp-sep-1",
    date: "2026-09-01",
    amount: 11_70_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-sep-2",
    date: "2026-09-05",
    amount: 1_22_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-sep-3",
    date: "2026-09-12",
    amount: 3_48_000,
    vendor: "Prestige Tech Park & SaaS",
    category: "Rent",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  // Oct 2026: 18.6L total (Q4 ramp begins)
  {
    id: "h-exp-oct-1",
    date: "2026-10-01",
    amount: 13_40_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-oct-2",
    date: "2026-10-05",
    amount: 1_15_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-oct-3",
    date: "2026-10-12",
    amount: 4_05_000,
    vendor: "Prestige Tech Park & SaaS",
    category: "Rent",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  // Nov 2026: 22.8L total (includes GPU cluster outlier + Planet Labs duplicate)
  {
    id: "h-exp-nov-1",
    date: "2026-11-01",
    amount: 14_20_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-nov-2",
    date: "2026-11-05",
    amount: 1_20_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-nov-3",
    date: "2026-11-12",
    amount: 1_25_000,
    vendor: "Planet Labs Geospatial",
    category: "Software",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-nov-4",
    date: "2026-11-15",
    amount: 1_25_000,
    vendor: "Planet Labs Geospatial",
    category: "Software",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: "Duplicate billing flag",
  },
  {
    id: "h-exp-nov-5",
    date: "2026-11-18",
    amount: 3_15_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: "Unthrottled GPU cluster",
  },
  {
    id: "h-exp-nov-6",
    date: "2026-11-22",
    amount: 1_75_000,
    vendor: "Prestige Tech Park & SaaS",
    category: "Rent",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  // Dec MTD 2026 (1..8 Dec) — higher MTD OpEx vs Nov 1..8
  {
    id: "h-exp-dec-1",
    date: "2026-12-01",
    amount: 14_80_000,
    vendor: "Geosense Payroll",
    category: "Payroll",
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  },
  {
    id: "h-exp-dec-2",
    date: "2026-12-05",
    amount: 2_35_000,
    vendor: "Amazon Web Services",
    category: "Cloud & Infrastructure",
    payment_method: "Credit Card",
    supplier_id: null,
    notes: "GPU cluster spillover",
  },
];

const HERO_SAMPLE_INVOICES: Invoice[] = [
  {
    id: "h-inv-paid-1",
    invoice_number: "GEO-981",
    customer_id: "h-cust-1",
    issue_date: "2026-09-01",
    due_date: "2026-10-01",
    amount: 6_20_000,
    tax_amount: 1_11_600,
    status: "paid",
    paid_date: "2026-10-03",
  },
  {
    id: "h-inv-paid-2",
    invoice_number: "GEO-982",
    customer_id: "h-cust-2",
    issue_date: "2026-10-01",
    due_date: "2026-11-01",
    amount: 5_40_000,
    tax_amount: 97_200,
    status: "paid",
    paid_date: "2026-11-04",
  },
  // Open receivables across horizon months (sensitive to +30d client delay)
  {
    id: "h-inv-open-1",
    invoice_number: "GEO-1014",
    customer_id: "h-cust-2",
    issue_date: "2026-10-25",
    due_date: "2026-11-28",
    amount: 2_10_000,
    tax_amount: 37_800,
    status: "overdue",
    paid_date: null,
  },
  {
    id: "h-inv-open-2",
    invoice_number: "GEO-1016",
    customer_id: "h-cust-1",
    issue_date: "2026-12-02",
    due_date: "2027-01-12",
    amount: 7_20_000,
    tax_amount: 1_29_600,
    status: "sent",
    paid_date: null,
  },
  {
    id: "h-inv-open-3",
    invoice_number: "GEO-1018",
    customer_id: "h-cust-3",
    issue_date: "2026-12-05",
    due_date: "2027-06-10",
    amount: 11_00_000,
    tax_amount: 1_98_000,
    status: "sent",
    paid_date: null,
  },
];

const HERO_SAMPLE_SNAPSHOT: Snapshot = {
  business: {
    id: "hero-sample-biz",
    name: "Geosense Technologies",
    industry: "Geospatial & Surveying",
    gstin: "29AABCG7824K1Z2",
    currency: HERO_CURRENCY,
    fiscal_year_start: 4,
    opening_cash_balance: 92_00_000,
    address: "Bengaluru, India",
  },
  customers: [
    {
      id: "h-cust-1",
      name: "Larsen & Toubro Geo",
      email: "ap@ltgeo.in",
      phone: null,
      company: "L&T GeoStructure",
      gstin: null,
      payment_terms_days: 30,
    },
    {
      id: "h-cust-2",
      name: "NHAI Corridor Ops",
      email: "billing@nhai.gov.in",
      phone: null,
      company: "NHAI",
      gstin: null,
      payment_terms_days: 45,
    },
    {
      id: "h-cust-3",
      name: "Tata Projects Infra",
      email: "finance@tataprojects.in",
      phone: null,
      company: "Tata Projects Ltd",
      gstin: null,
      payment_terms_days: 30,
    },
  ],
  suppliers: [],
  inventory: [],
  incomes: HERO_SAMPLE_INCOMES,
  expenses: HERO_SAMPLE_EXPENSES,
  invoices: HERO_SAMPLE_INVOICES,
};

type HeroScenarioId = "baseline" | "hire_2" | "delay_30d";

const HERO_SCENARIOS: {
  id: HeroScenarioId;
  label: string;
  caption: string;
  params: Partial<ScenarioParams>;
}[] = [
  {
    id: "baseline",
    label: "Baseline Growth",
    caption: "Current trajectory & scheduled AR collections",
    params: {
      newHiresCount: 0,
      costPerHireMonthly: 1_85_000,
      revenueDeltaPercent: 0,
      opexCutPercent: 0,
      receivableDelayDays: 0,
      oneTimeCapexOrFunding: 0,
      horizonMonths: 6,
    },
  },
  {
    id: "hire_2",
    label: "Hire 2 Engineers",
    caption: `+${formatCurrency(2 * 1_85_000, HERO_CURRENCY, true)}/mo engineering payroll expansion`,
    params: {
      newHiresCount: 2,
      costPerHireMonthly: 1_85_000,
      revenueDeltaPercent: 0,
      opexCutPercent: 0,
      receivableDelayDays: 0,
      oneTimeCapexOrFunding: 0,
      horizonMonths: 6,
    },
  },
  {
    id: "delay_30d",
    label: "Client Delay 30d",
    caption: "Open receivables pushed out by +30 days",
    params: {
      newHiresCount: 0,
      costPerHireMonthly: 1_85_000,
      revenueDeltaPercent: 0,
      opexCutPercent: 0,
      receivableDelayDays: 30,
      oneTimeCapexOrFunding: 0,
      horizonMonths: 6,
    },
  },
];

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function buildScenarioHealthSnapshot(
  base: Snapshot,
  scenarioId: HeroScenarioId,
  simulation: ScenarioSimulation,
): Snapshot {
  if (scenarioId === "baseline") {
    return base;
  }

  if (scenarioId === "hire_2") {
    const addedMonthly = simulation.params.newHiresCount * simulation.params.costPerHireMonthly;
    const hireExpenses: Expense[] = [
      {
        id: "h-sim-hire-oct",
        date: "2026-10-02",
        amount: addedMonthly,
        vendor: "Planned Engineering Payroll",
        category: "Payroll",
        payment_method: "Bank Transfer",
        supplier_id: null,
        notes: null,
      },
      {
        id: "h-sim-hire-nov",
        date: "2026-11-02",
        amount: addedMonthly,
        vendor: "Planned Engineering Payroll",
        category: "Payroll",
        payment_method: "Bank Transfer",
        supplier_id: null,
        notes: null,
      },
      {
        id: "h-sim-hire-dec",
        date: "2026-12-02",
        amount: addedMonthly,
        vendor: "Planned Engineering Payroll",
        category: "Payroll",
        payment_method: "Bank Transfer",
        supplier_id: null,
        notes: null,
      },
    ];
    return {
      ...base,
      business: base.business
        ? {
            ...base.business,
            opening_cash_balance: Math.max(
              0,
              (base.business.opening_cash_balance ?? 0) - addedMonthly * 3,
            ),
          }
        : null,
      expenses: [...base.expenses, ...hireExpenses],
    };
  }

  // Client Delay 30d: open invoices age into overdue pressure and near-term cash tightens
  const delayedInvoices = base.invoices.map((inv) => {
    if (inv.status === "paid" || inv.status === "cancelled") return inv;
    return {
      ...inv,
      due_date: shiftIsoDate(inv.due_date, -38),
      status: "overdue",
    };
  });
  const delayedPinch = Math.max(0, Math.abs(simulation.endingCashDelta));
  return {
    ...base,
    business: base.business
      ? {
          ...base.business,
          opening_cash_balance: Math.max(
            0,
            (base.business.opening_cash_balance ?? 0) - delayedPinch,
          ),
        }
      : null,
    invoices: delayedInvoices,
  };
}

function useAnimatedValue(target: number, durationMs = 360): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const from = currentRef.current;
    if (
      !Number.isFinite(target) ||
      !Number.isFinite(from) ||
      from === target ||
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return display;
}

function useAnimatedSeries(targets: number[], durationMs = 380): number[] {
  const [display, setDisplay] = useState<number[]>(targets);
  const currentRef = useRef<number[]>(targets);

  useEffect(() => {
    const from = currentRef.current;
    if (
      from.length !== targets.length ||
      from.every((v, idx) => v === targets[idx]) ||
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      currentRef.current = targets;
      setDisplay(targets);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = targets.map((t, idx) => {
        const prev = from[idx] ?? t;
        return prev + (t - prev) * eased;
      });
      currentRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = targets;
        setDisplay(targets);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [targets, durationMs]);

  return display;
}

function buildSmoothCurvePath(
  pts: { x: number; y: number }[],
  minY: number,
  maxY: number,
  bottomBaselineY: number,
): { linePath: string; areaPath: string } {
  if (pts.length === 0) return { linePath: "", areaPath: "" };
  if (pts.length === 1) {
    const p = pts[0]!;
    return {
      linePath: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      areaPath: "",
    };
  }

  const slopes: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const dx = pts[i + 1]!.x - pts[i]!.x || 1;
    slopes.push((pts[i + 1]!.y - pts[i]!.y) / dx);
  }
  const tangents: number[] = [slopes[0] ?? 0];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = slopes[i - 1]!;
    const curr = slopes[i]!;
    tangents.push(prev * curr <= 0 ? 0 : (prev + curr) / 2);
  }
  tangents.push(slopes[slopes.length - 1] ?? 0);

  let linePath = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const dx = (p1.x - p0.x) / 3;
    const cp1x = p0.x + dx;
    const cp1y = Math.max(minY, Math.min(maxY, p0.y + tangents[i]! * dx));
    const cp2x = p1.x - dx;
    const cp2y = Math.max(minY, Math.min(maxY, p1.y - tangents[i + 1]! * dx));
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }

  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${bottomBaselineY.toFixed(2)} L ${first.x.toFixed(2)} ${bottomBaselineY.toFixed(2)} Z`;
  return { linePath, areaPath };
}

function healthStrokeColor(grade: string): string {
  if (grade === "A") return "var(--color-success)";
  if (grade === "B") return "var(--color-primary)";
  if (grade === "C") return "var(--color-warning)";
  return "var(--color-destructive)";
}

function MiniTrajectoryChart({
  labels,
  activeValues,
  baselineValues,
  showBaselineComparison,
  strokeColor,
}: {
  labels: string[];
  activeValues: number[];
  baselineValues: number[];
  showBaselineComparison: boolean;
  strokeColor: string;
}) {
  const rawId = useId();
  const gradId = `hero-traj-${rawId.replace(/:/g, "")}`;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const animatedActive = useAnimatedSeries(activeValues, 380);

  const width = 360;
  const height = 114;
  const padLeft = 6;
  const padRight = 8;
  const padTop = 10;
  const padBottom = 18;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allValues = [...activeValues, ...baselineValues];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const padding = Math.max(2_00_000, (rawMax - rawMin) * 0.14);
  const domainMin = Math.max(0, Math.floor((rawMin - padding) / 5_00_000) * 5_00_000);
  const domainMax = Math.ceil((rawMax + padding) / 5_00_000) * 5_00_000;
  const span = Math.max(1, domainMax - domainMin);

  const toPoint = (val: number, idx: number, count: number) => {
    const x = padLeft + (idx / Math.max(1, count - 1)) * plotW;
    const y = padTop + (1 - (val - domainMin) / span) * plotH;
    return { x, y };
  };

  const activePts = animatedActive.map((v, i) => toPoint(v, i, animatedActive.length));
  const baselinePts = baselineValues.map((v, i) => toPoint(v, i, baselineValues.length));

  const activePaths = buildSmoothCurvePath(activePts, padTop, padTop + plotH, padTop + plotH);
  const baselinePaths = buildSmoothCurvePath(baselinePts, padTop, padTop + plotH, padTop + plotH);

  const activeIdx = hoverIdx ?? activeValues.length - 1;
  const selectedLabel = labels[activeIdx] ?? labels[labels.length - 1] ?? "";
  const selectedVal = activeValues[activeIdx] ?? activeValues[activeValues.length - 1] ?? 0;
  const activePoint = activePts[activeIdx];

  return (
    <div className="rounded-xl border border-border/80 bg-background/55 p-3">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">6M Cash Trajectory</span>
          {showBaselineComparison && (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <span className="inline-block h-0.5 w-3 border-t border-dashed border-muted-foreground/80" />
              Baseline
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 rounded-md border border-border/70 bg-card/80 px-2 py-0.5">
          <span className="text-[10px] text-muted-foreground">{selectedLabel}</span>
          <span className="num text-[11px] font-bold text-foreground">
            {formatCurrency(selectedVal, HERO_CURRENCY, true)}
          </span>
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[112px] w-full overflow-visible select-none"
          role="img"
          aria-label={`6-month cash trajectory ending at ${formatCurrency(activeValues[activeValues.length - 1] ?? 0, HERO_CURRENCY, true)}`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.28} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.01} />
            </linearGradient>
          </defs>

          {/* Subtle horizontal gridlines */}
          {[0, 0.5, 1].map((frac) => {
            const y = padTop + frac * plotH;
            return (
              <line
                key={frac}
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--color-border)"
                strokeDasharray="3 3"
                strokeWidth={0.8}
              />
            );
          })}

          {/* Baseline dashed comparison curve when stress scenario is selected */}
          {showBaselineComparison && baselinePaths.linePath && (
            <path
              d={baselinePaths.linePath}
              fill="none"
              stroke="var(--color-muted-foreground)"
              strokeOpacity={0.55}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
          )}

          {/* Active scenario gradient area & smooth line */}
          {activePaths.areaPath && <path d={activePaths.areaPath} fill={`url(#${gradId})`} />}
          {activePaths.linePath && (
            <path
              d={activePaths.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Selected vertical hairline & data marker */}
          {activePoint && (
            <>
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={padTop}
                y2={padTop + plotH}
                stroke={strokeColor}
                strokeOpacity={0.35}
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r={5.5}
                fill={strokeColor}
                fillOpacity={0.2}
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r={3.25}
                fill={strokeColor}
                stroke="var(--color-card)"
                strokeWidth={1.5}
              />
            </>
          )}

          {/* X-axis month labels */}
          {labels.map((lbl, idx) => {
            const pt = activePts[idx];
            if (!pt) return null;
            const isSelected = idx === activeIdx;
            return (
              <text
                key={lbl}
                x={pt.x}
                y={height - 3}
                textAnchor={idx === 0 ? "start" : idx === labels.length - 1 ? "end" : "middle"}
                fontSize={9.5}
                fontFamily="var(--font-mono)"
                fill={isSelected ? "var(--color-foreground)" : "var(--color-muted-foreground)"}
                fontWeight={isSelected ? 600 : 400}
              >
                {lbl}
              </text>
            );
          })}

          {/* Invisible interactive columns for mouse & tap scrubbing */}
          {activePts.map((pt, idx) => {
            const colW = plotW / Math.max(1, activePts.length);
            return (
              <rect
                key={`hit-${labels[idx] ?? idx}`}
                x={Math.max(0, pt.x - colW / 2)}
                y={0}
                width={colW}
                height={height}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onClick={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>
      </div>

      <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
        <span>
          Scale {formatCurrency(domainMin, HERO_CURRENCY, true)} –{" "}
          {formatCurrency(domainMax, HERO_CURRENCY, true)}
        </span>
        <span>Hover or tap month to inspect</span>
      </div>
    </div>
  );
}

function LiveCfoPreviewCard({
  onAskInChat,
  chatBusy,
}: {
  onAskInChat: (prompt: string) => void;
  chatBusy: boolean;
}) {
  const [scenarioId, setScenarioId] = useState<HeroScenarioId>("baseline");
  const [questionOpen, setQuestionOpen] = useState(false);

  const previewData = useMemo(() => {
    const baselineSim = simulateScenario(HERO_SAMPLE_SNAPSHOT, HERO_SCENARIOS[0]!.params, HERO_NOW);
    const expenseSignals = expenseAgent(HERO_SAMPLE_SNAPSHOT.expenses, HERO_NOW);
    const cashSignals = cashFlowAgent(HERO_SAMPLE_SNAPSHOT, 3, HERO_NOW);

    const byScenario = new Map<
      HeroScenarioId,
      {
        simulation: ScenarioSimulation;
        health: HealthScore;
      }
    >();

    for (const sc of HERO_SCENARIOS) {
      const simulation = simulateScenario(HERO_SAMPLE_SNAPSHOT, sc.params, HERO_NOW);
      const healthSnap = buildScenarioHealthSnapshot(HERO_SAMPLE_SNAPSHOT, sc.id, simulation);
      const health = healthAgent(healthSnap, HERO_NOW);
      byScenario.set(sc.id, { simulation, health });
    }

    return {
      baselineSim,
      expenseSignals,
      cashSignals,
      byScenario,
    };
  }, []);

  const activeScenario = HERO_SCENARIOS.find((s) => s.id === scenarioId) ?? HERO_SCENARIOS[0]!;
  const current = previewData.byScenario.get(scenarioId)!;
  const { simulation, health } = current;

  const runwayTarget = simulation.simulatedRunwayMonths ?? 24;
  const animatedRunway = useAnimatedValue(runwayTarget, 340);
  const animatedHealth = useAnimatedValue(health.score, 340);
  const animatedEndingCash = useAnimatedValue(simulation.simulatedEndingCash, 340);

  const baselineRunway = previewData.baselineSim.simulatedRunwayMonths;
  const runwayDelta =
    baselineRunway !== null && simulation.simulatedRunwayMonths !== null
      ? Math.round((simulation.simulatedRunwayMonths - baselineRunway) * 10) / 10
      : null;

  const chartLabels = useMemo(
    () => ["Dec", ...simulation.points.map((p) => p.label.split(" ")[0] ?? p.label)],
    [simulation.points],
  );

  const activeTrajectory = useMemo(
    () => [simulation.startingCash, ...simulation.points.map((p) => p.simulatedCash)],
    [simulation.startingCash, simulation.points],
  );

  const baselineTrajectory = useMemo(
    () => [
      previewData.baselineSim.startingCash,
      ...previewData.baselineSim.points.map((p) => p.simulatedCash),
    ],
    [previewData.baselineSim],
  );

  const curveColor =
    scenarioId === "baseline"
      ? "var(--color-chart-1)"
      : scenarioId === "hire_2"
        ? "var(--color-destructive)"
        : "var(--color-warning)";

  const topOutlier = previewData.expenseSignals.anomalies[0];
  const topDuplicate = previewData.expenseSignals.duplicates[0];
  const mtdJumpPct = Math.round(previewData.expenseSignals.monthOverMonth);

  const healthGaugeStroke = healthStrokeColor(health.grade);
  const scoreRingDash = `${(Math.max(0, Math.min(100, animatedHealth)) / 100) * 238.76} 238.76`;

  const weakestFactor = [...health.components].sort((a, b) => a.score - b.score)[0];

  return (
    <div className="surface-gold relative overflow-hidden p-4 sm:p-5 shadow-[var(--shadow-lift)]">
      {/* Console Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="relative flex size-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-success" />
          </span>
          <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground">
            Live CFO Console
          </span>
          <span className="hidden sm:inline-flex items-center rounded-md border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            Geosense Sample
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
          <Sparkles className="size-3" />6 Agents Synced
        </span>
      </div>

      {/* 3 Interactive Scenario Pills */}
      <div className="mt-3">
        <div
          role="group"
          aria-label="Preview cash flow scenario"
          className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/70 p-1"
        >
          {HERO_SCENARIOS.map((sc) => {
            const active = sc.id === scenarioId;
            return (
              <button
                key={sc.id}
                type="button"
                aria-pressed={active}
                onClick={() => setScenarioId(sc.id)}
                className={cn(
                  "rounded-lg px-2 py-1.5 text-center text-[11px] font-medium leading-tight transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-xs",
                  active
                    ? "bg-card text-foreground border border-primary/35 shadow-xs font-semibold"
                    : "border border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {sc.label}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {scenarioId === "hire_2" ? (
            <Users className="size-3.5 shrink-0 text-destructive" />
          ) : scenarioId === "delay_30d" ? (
            <Clock className="size-3.5 shrink-0 text-warning" />
          ) : (
            <ShieldCheck className="size-3.5 shrink-0 text-primary" />
          )}
          <span className="truncate">{activeScenario.caption}</span>
        </p>
      </div>

      {/* Runway + Health Score Gauge Row */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1.15fr_0.85fr]">
        {/* Runway & Ending Cash Card */}
        <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-card/75 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">Projected Runway</span>
            {scenarioId === "baseline" ? (
              <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success">
                Baseline
              </span>
            ) : runwayDelta !== null ? (
              <span
                className={cn(
                  "num rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  runwayDelta < 0
                    ? "bg-destructive/15 text-destructive"
                    : "bg-success/15 text-success",
                )}
              >
                {runwayDelta > 0 ? "+" : ""}
                {runwayDelta.toFixed(1)} mo
              </span>
            ) : null}
          </div>

          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="num text-3xl font-extrabold tracking-tight text-foreground">
              {simulation.simulatedRunwayMonths === null ? "Cash+" : `${animatedRunway.toFixed(1)}`}
            </span>
            {simulation.simulatedRunwayMonths !== null && (
              <span className="text-xs font-semibold text-muted-foreground">months</span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-2.5 text-[11px]">
            <div>
              <span className="block text-[10px] text-muted-foreground">6M Ending Cash</span>
              <span className="num font-bold text-foreground">
                {formatCurrency(Math.round(animatedEndingCash), HERO_CURRENCY, true)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-muted-foreground">Avg Monthly Net</span>
              <span
                className={cn(
                  "num font-bold",
                  simulation.simulatedMonthlyNet >= 0 ? "text-success" : "text-destructive",
                )}
              >
                {simulation.simulatedMonthlyNet >= 0 ? "+" : ""}
                {formatCurrency(simulation.simulatedMonthlyNet, HERO_CURRENCY, true)}
              </span>
            </div>
          </div>
        </div>

        {/* Health Score Circular Gauge */}
        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-card/75 p-3.5 sm:flex-col sm:justify-center sm:text-center">
          <div className="relative grid size-[86px] shrink-0 place-items-center">
            <svg viewBox="0 0 92 92" className="size-[86px] -rotate-90">
              <circle
                cx="46"
                cy="46"
                r="38"
                fill="none"
                stroke="var(--color-muted)"
                strokeWidth="8"
              />
              <circle
                cx="46"
                cy="46"
                r="38"
                fill="none"
                stroke={healthGaugeStroke}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={scoreRingDash}
                className="transition-[stroke-dasharray,stroke] duration-500 ease-out"
              />
            </svg>
            <div className="absolute text-center">
              <p className="num text-2xl font-extrabold leading-none text-foreground">
                {Math.round(animatedHealth)}
              </p>
              <p className="mt-0.5 text-[10px] font-semibold text-primary">Grade {health.grade}</p>
            </div>
          </div>

          <div className="min-w-0 flex-1 sm:w-full">
            <p className="text-[11px] font-semibold text-foreground">Business Health</p>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
              {weakestFactor
                ? `${weakestFactor.label}: ${weakestFactor.score}/100`
                : health.summary}
            </p>
          </div>
        </div>
      </div>

      {/* Mini Cash-Trajectory SVG Curve */}
      <div className="mt-3">
        <MiniTrajectoryChart
          labels={chartLabels}
          activeValues={activeTrajectory}
          baselineValues={baselineTrajectory}
          showBaselineComparison={scenarioId !== "baseline"}
          strokeColor={curveColor}
        />
      </div>

      {/* Interactive 1-line "Ask sample question" preview chip */}
      <div className="mt-3 border-t border-border/80 pt-3">
        <button
          type="button"
          aria-expanded={questionOpen}
          onClick={() => setQuestionOpen((prev) => !prev)}
          className={cn(
            "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            questionOpen
              ? "border-primary/40 bg-primary/10"
              : "border-border bg-card/75 hover:border-primary/35 hover:bg-card",
          )}
        >
          <span className="flex min-w-0 items-center gap-2 text-xs">
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="hidden text-muted-foreground sm:inline">Ask sample question:</span>
            <span className="truncate font-semibold text-foreground">"{SAMPLE_QUESTION}"</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
            <span>{questionOpen ? "Hide" : "Simulate"}</span>
            {questionOpen ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </span>
        </button>

        {questionOpen && (
          <div className="mt-2.5 animate-rise rounded-xl border border-primary/25 bg-card p-3.5 text-xs space-y-2.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <AgentBadge name="Expense Intelligence Agent" />
              <AgentBadge name="Cash Flow Agent" />
            </div>

            <p className="leading-relaxed text-muted-foreground">
              Dec MTD OpEx jumped{" "}
              <strong className="num text-foreground">+{mtdJumpPct}% vs prior MTD</strong>,
              compounding November&apos;s spend surge driven by{" "}
              {topOutlier ? (
                <>
                  an <strong className="text-foreground">{topOutlier.vendor}</strong> compute spike
                  of{" "}
                  <strong className="num text-foreground">
                    {formatCurrency(topOutlier.amount, HERO_CURRENCY)}
                  </strong>{" "}
                  (vs{" "}
                  <span className="num">{formatCurrency(topOutlier.expected, HERO_CURRENCY)}</span>{" "}
                  median, {topOutlier.deviation.toFixed(1)}σ)
                </>
              ) : (
                "cloud GPU compute spillover"
              )}
              {topDuplicate ? (
                <>
                  {" "}
                  and a duplicate{" "}
                  <strong className="num text-foreground">
                    {formatCurrency(topDuplicate.amount, HERO_CURRENCY)}
                  </strong>{" "}
                  charge from <strong className="text-foreground">{topDuplicate.vendor}</strong>{" "}
                  within 3 days.
                </>
              ) : (
                "."
              )}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                {topOutlier && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-2 py-0.5 font-semibold text-warning">
                    <TrendingDown className="size-3" />
                    Outlier {formatCurrency(topOutlier.amount, HERO_CURRENCY, true)}
                  </span>
                )}
                {topDuplicate && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-semibold text-destructive">
                    Duplicate {formatCurrency(topDuplicate.amount, HERO_CURRENCY, true)}
                  </span>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                className="h-7 gap-1.5 px-2.5 text-[11px] font-semibold"
                disabled={chatBusy}
                onClick={() => onAskInChat(SAMPLE_QUESTION)}
              >
                <span>{chatBusy ? "Opening Studio…" : "Open in AI CFO Studio"}</span>
                <ArrowRight className="size-3" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Landing() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const [hasSession, setHasSession] = useState(false);
  const [inSandbox, setInSandbox] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setInSandbox(isSandboxMode());
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setHasSession(Boolean(data.session));
    });
    return () => {
      active = false;
    };
  }, []);

  async function ensureSandboxWorkspace() {
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      await supabase.auth.signOut();
    }
    enterSandboxMode();
    const existing = await localDb.from("business_profiles").select("id").maybeSingle();
    if (!existing.data) {
      await seedDemoData({ mode: "sandbox", organizationId: null, userId: null });
    }
    queryClient.clear();
  }

  async function launchDemoWorkspace() {
    setDemoBusy(true);
    try {
      await ensureSandboxWorkspace();
      await navigate({ to: "/dashboard" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not launch demo workspace");
    } finally {
      setDemoBusy(false);
    }
  }

  async function openChatWithPrompt(prompt: string) {
    setChatBusy(true);
    try {
      if (!hasSession && !inSandbox) {
        await ensureSandboxWorkspace();
      }
      await navigate({ to: "/chat", search: { prompt } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open AI CFO Studio");
    } finally {
      setChatBusy(false);
    }
  }

  return (
    <div className="min-h-screen overflow-x-hidden canvas-gradient selection:bg-primary/20 selection:text-primary">
      {/* Navigation Header */}
      <header className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-5">
        <Link to="/" className="flex shrink-0 items-center">
          <WealthCatalystLogo size="md" />
        </Link>
        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggle}
            aria-label="Toggle theme"
            className="size-9 shrink-0"
          >
            {theme === "dark" ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
          </Button>
          {hasSession || inSandbox ? (
            <>
              <Link to="/chat">
                <Button variant="ghost" className="px-2.5 text-xs font-medium sm:px-3.5 sm:text-sm">
                  Ask AI
                </Button>
              </Link>
              <Link to="/dashboard">
                <Button variant="default" className="px-3 text-xs sm:px-4 sm:text-sm">
                  Launch Console
                </Button>
              </Link>
            </>
          ) : (
            <>
              <Link to="/login">
                <Button variant="ghost" className="px-2.5 text-xs font-medium sm:px-3.5 sm:text-sm">
                  Sign in
                </Button>
              </Link>
              <Link to="/signup">
                <Button variant="default" className="px-3 text-xs sm:px-4 sm:text-sm">
                  Get Started
                </Button>
              </Link>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-5 sm:pb-24">
        {/* Hero Section */}
        <section className="grid items-center gap-10 py-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:py-14">
          <div className="animate-rise min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1 text-xs font-semibold text-primary">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" />
              <span>Multi-Agent Financial Operating System</span>
            </div>

            <h1 className="mt-5 text-3xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-[54px]">
              Institutional-grade financial intelligence,{" "}
              <span className="text-gradient">automated.</span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
              Wealth Catalyst unifies your revenue, expenses, invoices, and working capital. Six
              autonomous specialist agents forecast liquidity, surface spend anomalies, and steer
              high-conviction capital decisions from your live ledger.
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              {hasSession || inSandbox ? (
                <Link to="/dashboard">
                  <Button size="lg" className="gap-2 text-sm font-semibold">
                    Open Financial Dashboard <ArrowRight className="size-4" />
                  </Button>
                </Link>
              ) : (
                <Link to="/signup">
                  <Button size="lg" className="gap-2 text-sm font-semibold">
                    Create Workspace <ArrowRight className="size-4" />
                  </Button>
                </Link>
              )}
              <Button
                size="lg"
                variant="outline"
                className="gap-2 text-sm font-medium"
                onClick={() => void launchDemoWorkspace()}
                disabled={demoBusy}
              >
                <FlaskConical className="size-4 text-primary" />
                {demoBusy ? "Opening Sandbox…" : "Explore with sample dataset"}
              </Button>
            </div>

            <dl className="mt-9 grid grid-cols-3 gap-4 border-t border-border/80 pt-6">
              {[
                { k: "6", v: "Specialist Agents" },
                { k: "A–E", v: "Institutional Grade" },
                { k: "OLS + MAD", v: "Deterministic Engine" },
              ].map((item) => (
                <div key={item.k} className="min-w-0">
                  <dt className="num text-lg font-bold text-foreground sm:text-xl">{item.k}</dt>
                  <dd className="mt-0.5 text-xs text-muted-foreground">{item.v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="animate-rise min-w-0">
            <LiveCfoPreviewCard onAskInChat={openChatWithPrompt} chatBusy={chatBusy} />
          </div>
        </section>

        {/* Specialized Agents Architecture Grid */}
        <section className="mt-10 sm:mt-14">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">
              Autonomous Agent Architecture
            </span>
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Six specialist agents grounded in your ledger
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Every agent runs pure, deterministic financial models over your transactions and
              receivables—cross-sharing telemetry with the AI CFO Studio.
            </p>
          </div>

          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {AGENTS.map((agent) => (
              <article
                key={agent.name}
                className="surface group relative p-5 transition-all duration-200 hover:border-primary/40 hover:shadow-[var(--shadow-lift)] hover:-translate-y-px"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary transition-colors group-hover:bg-primary/15">
                    <agent.icon className="size-5 text-primary" />
                  </span>
                  <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {agent.tag}
                  </span>
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-foreground transition-colors group-hover:text-primary">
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
        <section className="surface-gold relative mt-14 flex flex-wrap items-center justify-between gap-6 overflow-hidden p-6 sm:mt-16 sm:p-8">
          <div className="max-w-lg">
            <div className="mb-3 inline-flex size-9 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary">
              <LineChart className="size-5" />
            </div>
            <h2 className="text-xl font-bold text-foreground">
              Gain complete command over runway &amp; working capital
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Explore the full 18-month Geosense dataset in a browser sandbox, or connect your live
              workspace ledger.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to={hasSession || inSandbox ? "/dashboard" : "/signup"}>
              <Button size="lg" className="gap-2 font-semibold">
                {hasSession || inSandbox ? "Enter Workspace" : "Get Started"}{" "}
                <ArrowRight className="size-4" />
              </Button>
            </Link>
            {!hasSession && !inSandbox && (
              <Button
                size="lg"
                variant="outline"
                className="gap-2 font-medium"
                onClick={() => void launchDemoWorkspace()}
                disabled={demoBusy}
              >
                <FlaskConical className="size-4 text-primary" />{" "}
                {demoBusy ? "Opening Sandbox…" : "Explore with sample dataset"}
              </Button>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/80 py-8 text-center text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-5">
          <WealthCatalystLogo size="sm" />
          <span>
            Wealth Catalyst &copy; 2026 — Autonomous Financial Intelligence for Growing Enterprises.
          </span>
        </div>
      </footer>
    </div>
  );
}
