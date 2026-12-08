/**
 * Wealth Catalyst agent engine.
 * Six autonomous specialist agents that compute signals from raw financial ledger records.
 *
 * Each exported function is pure and deterministic so it can run reliably
 * in the browser, on the server, and in automated unit tests.
 */
import {
  daysBetween,
  formatCurrency,
  formatISODate,
  monthKey,
  monthLabel,
  parseCalendarDate,
} from "./format";
import type { Expense, Income, Snapshot } from "./types";

export type MonthPoint = {
  key: string;
  label: string;
  revenue: number;
  expenses: number;
  profit: number;
  net: number;
};

export type ForecastPoint = {
  label: string;
  cash: number;
  low: number;
  high: number;
  predictedRevenue: number;
  predictedExpenses: number;
  expectedReceivables: number;
};

export type BacktestPoint = {
  key: string;
  label: string;
  predictedSpend: number;
  actualSpend: number;
  spendVariance: number;
  spendErrorPercent: number | null;
  predictedRevenue: number;
  actualRevenue: number;
  revenueVariance: number;
  revenueErrorPercent: number | null;
};

export type BacktestSummary = {
  points: BacktestPoint[];
  spendMape: number | null;
  revenueMape: number | null;
  mape: number | null;
  totalPredictedSpend: number;
  totalActualSpend: number;
  totalPredictedRevenue: number;
  totalActualRevenue: number;
  summary: string;
};

export type Forecast = {
  history: { label: string; cash: number }[];
  points: ForecastPoint[];
  runwayMonths: number | null;
  averageMonthlyNet: number;
  confidence: number;
  seasonalityApplied: boolean;
  backtest: BacktestSummary;
};

export type Anomaly = {
  id: string;
  date: string;
  category: string;
  vendor: string;
  amount: number;
  expected: number;
  deviation: number;
  severity: "high" | "medium";
  reason: string;
};

export type DuplicateFlag = {
  id: string;
  vendor: string;
  amount: number;
  dates: string[];
  reason: string;
};

export type PaymentRisk = {
  invoiceId: string;
  invoiceNumber: string;
  customer: string;
  amount: number;
  dueDate: string;
  daysOverdue: number;
  predictedDelayDays: number;
  riskScore: number;
  riskLabel: "high" | "medium" | "low";
};

export type HealthScore = {
  score: number;
  grade: string;
  summary: string;
  components: { key: string; label: string; score: number; weight: number; detail: string }[];
};

export type TaxEstimate = {
  gstCollected: number;
  gstCredit: number;
  gstPayable: number;
  nextFilingDate: string;
  daysToFiling: number;
  quarterLabel: string;
  advanceTaxEstimate: number;
};

export type Recommendation = {
  id: string;
  agent: string;
  title: string;
  detail: string;
  impact: "high" | "medium" | "low";
  action: string;
  ctaLabel?: string;
  to?: string;
  search?: Record<string, string>;
};

export type DashboardPeriod = "MTD" | "QTD" | "FYTD" | "12M";
export type AccountingBasis = "cash" | "accrual";

export type PeriodBounds = {
  period: DashboardPeriod;
  start: Date;
  end: Date;
  startISO: string;
  endISO: string;
  priorStart: Date;
  priorEnd: Date;
  priorStartISO: string;
  priorEndISO: string;
  label: string;
  priorLabel: string;
  rangeLabel: string;
};

export type WaterfallStep = {
  key: "opening" | "inflows" | "payroll" | "operating" | "gst" | "closing";
  label: string;
  shortLabel: string;
  amount: number;
  start: number;
  end: number;
  range: [number, number];
  kind: "total" | "inflow" | "outflow" | "tax";
};

export type CashBridgeResult = {
  windowLabel: string;
  basis: AccountingBasis;
  openingCash: number;
  inflows: number;
  payroll: number;
  operatingSpend: number;
  estimatedGst: number;
  ledgerClosingCash: number;
  closingCash: number;
  steps: WaterfallStep[];
};

export type MonthlyAnomalyItem = {
  id: string;
  kind: "anomaly" | "duplicate";
  vendor: string;
  category: string;
  amount: number;
  expected?: number;
  deviation?: number;
  severity: "high" | "medium";
  dates: string[];
  reason: string;
};

export type MonthlyAnomalyPin = {
  monthKey: string;
  monthLabel: string;
  maxSeverity: "high" | "medium";
  totalFlaggedAmount: number;
  items: MonthlyAnomalyItem[];
};

export type CategoryTotal = {
  category: string;
  amount: number;
  share: number;
};

export type TopIncomeDriver = {
  id: string;
  date: string;
  source: string;
  category: string;
  amount: number;
  isAccrued: boolean;
};

export type TopExpenseDriver = {
  id: string;
  date: string;
  vendor: string;
  category: string;
  amount: number;
};

export type DashboardChartPoint = MonthPoint & {
  inActivePeriod: boolean;
  anomalyPin?: MonthlyAnomalyPin | undefined;
};

export type DashboardTelemetry = {
  bounds: PeriodBounds;
  basis: AccountingBasis;
  bankCashBalance: number;
  bankCashDeltaPercent: number | null;
  bankCashSparkline: number[];
  endingCash: number;
  openingPeriodCash: number;
  periodNetCash: number;
  cashDeltaPercent: number | null;
  periodRevenue: number;
  priorRevenue: number;
  revenueDeltaPercent: number | null;
  periodExpenses: number;
  priorExpenses: number;
  expenseDeltaPercent: number | null;
  outstandingReceivables: number;
  overdueReceivables: number;
  openInvoiceCount: number;
  overdueInvoiceCount: number;
  accruedOpenReceivables: number;
  sparklines: {
    cash: number[];
    revenue: number[];
    expenses: number[];
    receivables: number[];
  };
  revenueByCategory: CategoryTotal[];
  expensesByCategory: CategoryTotal[];
  topIncomes: TopIncomeDriver[];
  topExpenses: TopExpenseDriver[];
  monthlyChart: DashboardChartPoint[];
  cashBridge: CashBridgeResult;
  anomalyPins: MonthlyAnomalyPin[];
};

export type MtdComparison = {
  currentMtd: number;
  priorMtd: number;
  deltaPercent: number | null;
  cutoffDay: number;
};

export const ITC_INELIGIBLE_CATEGORIES = new Set(["payroll", "rent", "salaries", "wages"]);

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const avg = (values: number[]) => (values.length ? sum(values) / values.length : 0);
const round1 = (value: number) => Math.round(value * 10) / 10;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function fitOls(values: number[]): { slope: number; intercept: number } {
  const n = values.length;
  if (n === 0) return { slope: 0, intercept: 0 };
  if (n === 1) return { slope: 0, intercept: values[0] ?? 0 };
  const xs = values.map((_, i) => i);
  const meanX = avg(xs);
  const meanY = avg(values);
  const denom = sum(xs.map((x) => (x - meanX) ** 2)) || 1;
  const slope = sum(xs.map((x, i) => (x - meanX) * ((values[i] ?? 0) - meanY))) / denom;
  const intercept = meanY - slope * meanX;
  return { slope, intercept };
}

function computeSeasonalFactors(
  series: MonthPoint[],
  field: "revenue" | "expenses",
): number[] | null {
  if (series.length < 12) return null;
  const values = series.map((p) => p[field]);
  const { slope, intercept } = fitOls(values);
  const buckets: number[][] = Array.from({ length: 12 }, () => []);

  series.forEach((point, i) => {
    const trend = intercept + slope * i;
    const actual = point[field];
    if (trend > 0 && actual >= 0) {
      const monthIdx = Number(point.key.split("-")[1]) - 1;
      const bucket = buckets[monthIdx];
      if (bucket) {
        bucket.push(Math.max(0.5, Math.min(2.0, actual / trend)));
      }
    }
  });

  const raw = buckets.map((bucket) => (bucket.length ? avg(bucket) : 1));
  const meanFactor = avg(raw) || 1;
  return raw.map((factor) => factor / meanFactor);
}

/** Deduplicate income rows that explicitly link to the same invoice_id so invoice settlements never double-count. */
export function dedupeIncomes(incomes: Income[]): Income[] {
  const seenInvoices = new Set<string>();
  const result: Income[] = [];
  for (const inc of incomes) {
    const invoiceId = inc.invoice_id?.trim();
    if (invoiceId) {
      if (seenInvoices.has(invoiceId)) continue;
      seenInvoices.add(invoiceId);
    }
    result.push(inc);
  }
  return result;
}

export function isItcIneligibleCategory(category: string | null | undefined): boolean {
  return ITC_INELIGIBLE_CATEGORIES.has((category ?? "").trim().toLowerCase());
}

/** Pure transition helper: marks an invoice paid in a snapshot without double-counting revenue. */
export function markInvoicePaid(
  snapshot: Snapshot,
  invoiceId: string,
  paidDate?: string,
  now: Date = new Date(),
): Snapshot {
  const target = snapshot.invoices.find((inv) => inv.id === invoiceId);
  if (!target) return snapshot;

  const effectivePaidDate = paidDate || target.paid_date || formatISODate(now);
  const wasPaid = target.status === "paid";

  const nextInvoices = snapshot.invoices.map((inv) =>
    inv.id === invoiceId ? { ...inv, status: "paid", paid_date: effectivePaidDate } : inv,
  );

  const alreadyLinked = snapshot.incomes.some((inc) => inc.invoice_id === invoiceId);
  if (alreadyLinked || wasPaid) {
    const nextIncomes = snapshot.incomes.map((inc) =>
      inc.invoice_id === invoiceId ? { ...inc, date: effectivePaidDate } : inc,
    );
    return { ...snapshot, invoices: nextInvoices, incomes: nextIncomes };
  }

  const baseAmount = Number(target.amount);
  const totalAmount = baseAmount + Number(target.tax_amount);
  const matchingUnlinked = snapshot.incomes.find(
    (inc) =>
      !inc.invoice_id &&
      (Number(inc.amount) === baseAmount || Number(inc.amount) === totalAmount) &&
      (inc.customer_id ?? null) === (target.customer_id ?? null) &&
      Math.abs(daysBetween(inc.date, effectivePaidDate)) <= 3,
  );

  if (matchingUnlinked) {
    const nextIncomes = snapshot.incomes.map((inc) =>
      inc.id === matchingUnlinked.id ? { ...inc, invoice_id: invoiceId } : inc,
    );
    return { ...snapshot, invoices: nextInvoices, incomes: nextIncomes };
  }

  if (baseAmount <= 0) {
    return { ...snapshot, invoices: nextInvoices };
  }

  const settlementIncome: Income = {
    id: `inv-paid-${target.id}`,
    date: effectivePaidDate,
    amount: baseAmount,
    source: `Invoice ${target.invoice_number}`,
    category: "Service Revenue",
    customer_id: target.customer_id,
    invoice_id: target.id,
    notes: `Settled invoice ${target.invoice_number}`,
  };

  return {
    ...snapshot,
    invoices: nextInvoices,
    incomes: [settlementIncome, ...snapshot.incomes],
  };
}

export function monthlySeries(
  incomes: Income[],
  expenses: Expense[],
  months = 12,
  now: Date = new Date(),
): MonthPoint[] {
  const uniqueIncomes = dedupeIncomes(incomes);
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(monthKey(d));
  }
  return keys.map((key) => {
    const revenue = sum(
      uniqueIncomes.filter((i) => monthKey(i.date) === key).map((i) => Number(i.amount)),
    );
    const spend = sum(
      expenses.filter((e) => monthKey(e.date) === key).map((e) => Number(e.amount)),
    );
    return {
      key,
      label: monthLabel(key),
      revenue,
      expenses: spend,
      profit: revenue - spend,
      net: revenue - spend,
    };
  });
}

/**
 * Contiguous monthly series of COMPLETED calendar months only (strictly before `now`'s month),
 * starting at the earliest recorded transaction month (capped at `maxMonths`) to avoid leading zero padding.
 */
export function completedMonthlySeries(
  incomes: Income[],
  expenses: Expense[],
  now: Date = new Date(),
  maxMonths = 36,
): MonthPoint[] {
  const uniqueIncomes = dedupeIncomes(incomes);
  const currentKey = monthKey(now);

  const byMonth = new Map<string, { revenue: number; expenses: number }>();
  for (const inc of uniqueIncomes) {
    const k = monthKey(inc.date);
    if (!/^\d{4}-\d{2}$/.test(k) || k >= currentKey) continue;
    const entry = byMonth.get(k) ?? { revenue: 0, expenses: 0 };
    entry.revenue += Number(inc.amount);
    byMonth.set(k, entry);
  }
  for (const exp of expenses) {
    const k = monthKey(exp.date);
    if (!/^\d{4}-\d{2}$/.test(k) || k >= currentKey) continue;
    const entry = byMonth.get(k) ?? { revenue: 0, expenses: 0 };
    entry.expenses += Number(exp.amount);
    byMonth.set(k, entry);
  }

  if (byMonth.size === 0) return [];

  const keys = [...byMonth.keys()].sort();
  const earliestKey = keys[0]!;
  const [eYearStr, eMonthStr] = earliestKey.split("-");
  const earliestDate = new Date(Number(eYearStr), Number(eMonthStr) - 1, 1);
  const lastCompletedDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const capStartDate = new Date(
    lastCompletedDate.getFullYear(),
    lastCompletedDate.getMonth() - (maxMonths - 1),
    1,
  );
  const startDate = earliestDate > capStartDate ? earliestDate : capStartDate;

  const series: MonthPoint[] = [];
  for (
    let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
    cursor <= lastCompletedDate;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
  ) {
    const key = monthKey(cursor);
    const agg = byMonth.get(key) ?? { revenue: 0, expenses: 0 };
    series.push({
      key,
      label: monthLabel(key),
      revenue: agg.revenue,
      expenses: agg.expenses,
      profit: agg.revenue - agg.expenses,
      net: agg.revenue - agg.expenses,
    });
  }
  return series;
}

/** True Month-to-Date vs Prior Month-to-Date comparison (days 1..cutoffDay). */
export function mtdComparison(
  records: { date: string; amount: number }[],
  now: Date = new Date(),
): MtdComparison {
  const cutoffDay = now.getDate();
  const currentKey = monthKey(now);
  const priorMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const priorKey = monthKey(priorMonthDate);
  const daysInPriorMonth = new Date(
    priorMonthDate.getFullYear(),
    priorMonthDate.getMonth() + 1,
    0,
  ).getDate();
  const priorCutoffDay = Math.min(cutoffDay, daysInPriorMonth);

  let currentMtd = 0;
  let priorMtd = 0;

  for (const record of records) {
    const parsed = parseCalendarDate(record.date);
    if (Number.isNaN(parsed.getTime())) continue;
    const k = monthKey(parsed);
    const day = parsed.getDate();
    if (k === currentKey && day <= cutoffDay) {
      currentMtd += Number(record.amount);
    } else if (k === priorKey && day <= priorCutoffDay) {
      priorMtd += Number(record.amount);
    }
  }

  const deltaPercent = priorMtd > 0 ? ((currentMtd - priorMtd) / priorMtd) * 100 : null;
  return { currentMtd, priorMtd, deltaPercent, cutoffDay };
}

export function cashBalance(snapshot: Snapshot): number {
  const opening = Number(snapshot.business?.opening_cash_balance ?? 0);
  const uniqueIncomes = dedupeIncomes(snapshot.incomes);
  return (
    opening +
    sum(uniqueIncomes.map((i) => Number(i.amount))) -
    sum(snapshot.expenses.map((e) => Number(e.amount)))
  );
}

/** Cash Flow Agent — completed-month OLS + seasonal decomposition, out-of-sample backtest & AR coupling. */
export function cashFlowAgent(snapshot: Snapshot, horizon = 3, now: Date = new Date()): Forecast {
  const completed = completedMonthlySeries(snapshot.incomes, snapshot.expenses, now, 36);
  const n = completed.length;

  const revTrend = fitOls(completed.map((p) => p.revenue));
  const expTrend = fitOls(completed.map((p) => p.expenses));
  const revSeason = computeSeasonalFactors(completed, "revenue");
  const expSeason = computeSeasonalFactors(completed, "expenses");
  const seasonalityApplied = n >= 12;

  const nets = completed.map((p) => p.net);
  const averageMonthlyNet = n > 0 ? Math.round(avg(nets)) : 0;

  let volatility = 0;
  let confidence = 0;

  if (n === 1) {
    volatility = Math.abs(nets[0] ?? 0) * 0.25;
    confidence = 25;
  } else if (n === 2) {
    const meanNet = avg(nets);
    volatility = Math.sqrt(sum(nets.map((v) => (v - meanNet) ** 2)));
    const spread = Math.abs(meanNet) || Math.max(1, avg(completed.map((p) => p.expenses)));
    confidence = Math.max(25, Math.min(55, Math.round(65 - (volatility / spread) * 25)));
  } else if (n >= 3) {
    const residuals = completed.map((p, i) => {
      const calMonth = Number(p.key.split("-")[1]) - 1;
      const predRev = Math.max(
        0,
        (revTrend.intercept + revTrend.slope * i) * (revSeason?.[calMonth] ?? 1),
      );
      const predExp = Math.max(
        0,
        (expTrend.intercept + expTrend.slope * i) * (expSeason?.[calMonth] ?? 1),
      );
      return p.net - (predRev - predExp);
    });
    volatility = Math.sqrt(sum(residuals.map((r) => r * r)) / Math.max(1, n - 2));
    const spread =
      Math.abs(avg(nets)) || Math.max(1, avg(completed.map((p) => (p.revenue + p.expenses) / 2)));
    const dataSufficiency = Math.min(1, n / 6);
    const rawConfidence = Math.round(100 - (volatility / spread) * 35);
    confidence = Math.max(
      20,
      Math.min(95, Math.round(rawConfidence * (0.55 + 0.45 * dataSufficiency))),
    );
  }

  // Rolling out-of-sample backtest for completed months t-4 ... t-1 (requires >= 2 prior training months)
  const backtestPoints: BacktestPoint[] = [];
  const startIdx = Math.max(2, n - 4);
  for (let j = startIdx; j < n; j += 1) {
    const train = completed.slice(0, j);
    const target = completed[j];
    if (!target) continue;

    const trainRev = fitOls(train.map((p) => p.revenue));
    const trainExp = fitOls(train.map((p) => p.expenses));
    const trainRevSeason = computeSeasonalFactors(train, "revenue");
    const trainExpSeason = computeSeasonalFactors(train, "expenses");
    const calMonth = Number(target.key.split("-")[1]) - 1;

    const predictedRevenue = Math.round(
      Math.max(0, (trainRev.intercept + trainRev.slope * j) * (trainRevSeason?.[calMonth] ?? 1)),
    );
    const predictedSpend = Math.round(
      Math.max(0, (trainExp.intercept + trainExp.slope * j) * (trainExpSeason?.[calMonth] ?? 1)),
    );
    const actualRevenue = Math.round(target.revenue);
    const actualSpend = Math.round(target.expenses);
    const spendVariance = actualSpend - predictedSpend;
    const revenueVariance = actualRevenue - predictedRevenue;

    const spendErrorPercent =
      actualSpend > 0
        ? round1((Math.abs(spendVariance) / actualSpend) * 100)
        : predictedSpend === 0
          ? 0
          : null;
    const revenueErrorPercent =
      actualRevenue > 0
        ? round1((Math.abs(revenueVariance) / actualRevenue) * 100)
        : predictedRevenue === 0
          ? 0
          : null;

    backtestPoints.push({
      key: target.key,
      label: target.label,
      predictedSpend,
      actualSpend,
      spendVariance,
      spendErrorPercent,
      predictedRevenue,
      actualRevenue,
      revenueVariance,
      revenueErrorPercent,
    });
  }

  const spendErrors = backtestPoints
    .map((p) => p.spendErrorPercent)
    .filter((v): v is number => v !== null);
  const revenueErrors = backtestPoints
    .map((p) => p.revenueErrorPercent)
    .filter((v): v is number => v !== null);
  const allErrors = [...spendErrors, ...revenueErrors];

  const spendMape = spendErrors.length ? round1(avg(spendErrors)) : null;
  const revenueMape = revenueErrors.length ? round1(avg(revenueErrors)) : null;
  const mape = allErrors.length ? round1(avg(allErrors)) : null;

  const backtest: BacktestSummary = {
    points: backtestPoints,
    spendMape,
    revenueMape,
    mape,
    totalPredictedSpend: sum(backtestPoints.map((p) => p.predictedSpend)),
    totalActualSpend: sum(backtestPoints.map((p) => p.actualSpend)),
    totalPredictedRevenue: sum(backtestPoints.map((p) => p.predictedRevenue)),
    totalActualRevenue: sum(backtestPoints.map((p) => p.actualRevenue)),
    summary:
      backtestPoints.length === 0
        ? "At least 3 completed months are required for rolling out-of-sample backtesting."
        : `Out-of-sample backtest across ${backtestPoints.length} completed month${backtestPoints.length === 1 ? "" : "s"}: Spend MAPE ${spendMape !== null ? `${spendMape}%` : "n/a"}, Revenue MAPE ${revenueMape !== null ? `${revenueMape}%` : "n/a"}.`,
  };

  // Historical ending cash reconstruction
  const recentSeries = monthlySeries(snapshot.incomes, snapshot.expenses, 6, now);
  const balance = cashBalance(snapshot);
  const history = recentSeries.map((p) => ({ label: p.label, cash: 0 }));
  let backfill = balance;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const point = history[i];
    if (!point) continue;
    point.cash = Math.round(backfill);
    backfill -= recentSeries[i]?.net ?? 0;
  }

  // Open receivables from Invoice Agent shifted by predictedDelayDays
  const invoiceSignals = invoiceAgent(snapshot, now);
  const forecastKeys: string[] = [];
  for (let h = 1; h <= horizon; h += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() + h, 1);
    forecastKeys.push(monthKey(d));
  }
  const forecastKeySet = new Set(forecastKeys);
  const receivablesByMonth = new Map<string, number>();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentKey = monthKey(now);

  for (const risk of invoiceSignals.risks) {
    const due = parseCalendarDate(risk.dueDate);
    if (Number.isNaN(due.getTime())) continue;
    const shifted = new Date(
      due.getFullYear(),
      due.getMonth(),
      due.getDate() + risk.predictedDelayDays,
    );
    const effective = shifted < todayMid ? todayMid : shifted;
    const effectiveKey = monthKey(effective);
    const targetKey = effectiveKey <= currentKey ? forecastKeys[0] : effectiveKey;
    if (targetKey && forecastKeySet.has(targetKey)) {
      receivablesByMonth.set(targetKey, (receivablesByMonth.get(targetKey) ?? 0) + risk.amount);
    }
  }

  // Forward projection
  let running = balance;
  const points: ForecastPoint[] = [];
  for (let h = 1; h <= horizon; h += 1) {
    const date = new Date(now.getFullYear(), now.getMonth() + h, 1);
    const key = monthKey(date);
    const calMonth = date.getMonth();

    const rawRev =
      n > 0
        ? Math.max(
            0,
            (revTrend.intercept + revTrend.slope * (n - 1 + h)) * (revSeason?.[calMonth] ?? 1),
          )
        : 0;
    const rawExp =
      n > 0
        ? Math.max(
            0,
            (expTrend.intercept + expTrend.slope * (n - 1 + h)) * (expSeason?.[calMonth] ?? 1),
          )
        : 0;
    const expectedReceivables = Math.round(receivablesByMonth.get(key) ?? 0);
    const predictedNet = rawRev - rawExp;

    running += predictedNet + expectedReceivables;
    const band = volatility * Math.sqrt(h) * 1.28;

    points.push({
      label: monthLabel(key),
      cash: Math.round(running),
      low: Math.round(running - band),
      high: Math.round(running + band),
      predictedRevenue: Math.round(rawRev),
      predictedExpenses: Math.round(rawExp),
      expectedReceivables,
    });
  }

  const burn = avg(nets.filter((v) => v < 0).map((v) => Math.abs(v)));
  const runwayMonths = burn > 0 ? Math.max(0, round1(balance / burn)) : null;

  return {
    history,
    points,
    runwayMonths,
    averageMonthlyNet,
    confidence,
    seasonalityApplied,
    backtest,
  };
}

/** Expense Intelligence Agent — Median + MAD modified z-score outliers, duplicates & MTD spend drift. */
export function expenseAgent(
  expenses: Expense[],
  now: Date = new Date(),
): {
  anomalies: Anomaly[];
  duplicates: DuplicateFlag[];
  byCategory: { category: string; amount: number; share: number }[];
  monthOverMonth: number;
  mtdSpend: number;
  priorMtdSpend: number;
} {
  const byCat = new Map<string, Expense[]>();
  expenses.forEach((e) => {
    const list = byCat.get(e.category) ?? [];
    list.push(e);
    byCat.set(e.category, list);
  });

  const anomalies: Anomaly[] = [];
  byCat.forEach((items, category) => {
    if (items.length < 4) return;
    const amounts = items.map((i) => Number(i.amount));
    const med = median(amounts);
    const absDevs = amounts.map((a) => Math.abs(a - med));
    const mad = median(absDevs);

    let scale: number;
    let threshold: number;
    let highThreshold: number;

    if (mad > 0) {
      scale = 1.4826 * mad;
      threshold = 3.5;
      highThreshold = 5.0;
    } else {
      const meanAd = avg(absDevs);
      if (meanAd === 0) return;
      scale = Math.max(1.2533 * meanAd, Math.abs(med) * 0.05);
      threshold = 3.0;
      highThreshold = 4.5;
    }

    items.forEach((item) => {
      const amount = Number(item.amount);
      const modZ = (amount - med) / scale;
      if (modZ > threshold) {
        const isHigh = modZ > highThreshold || (mad === 0 && med > 0 && amount >= med * 2);
        anomalies.push({
          id: item.id,
          date: item.date,
          category,
          vendor: item.vendor ?? "Unknown vendor",
          amount,
          expected: Math.round(med),
          deviation: Math.round(modZ * 100) / 100,
          severity: isHigh ? "high" : "medium",
          reason: `Modified z-score ${round1(modZ)} above median ${category} spend`,
        });
      }
    });
  });

  anomalies.sort((a, b) => b.deviation - a.deviation);

  const duplicates: DuplicateFlag[] = [];
  const seen = new Map<string, Expense[]>();
  expenses.forEach((e) => {
    const key = `${(e.vendor ?? "").trim().toLowerCase()}|${Number(e.amount).toFixed(2)}`;
    const list = seen.get(key) ?? [];
    list.push(e);
    seen.set(key, list);
  });
  seen.forEach((items, key) => {
    if (items.length < 2) return;
    const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < sorted.length; i += 1) {
      const current = sorted[i];
      const previous = sorted[i - 1];
      if (!current || !previous) continue;
      if (Math.abs(daysBetween(current.date, previous.date)) <= 7) {
        duplicates.push({
          id: `${key}-${i}`,
          vendor: current.vendor ?? "Unknown vendor",
          amount: Number(current.amount),
          dates: [previous.date, current.date],
          reason: "Identical amount charged by the same vendor within 7 days",
        });
        break;
      }
    }
  });

  const total = sum(expenses.map((e) => Number(e.amount))) || 1;
  const byCategory = [...byCat.entries()]
    .map(([category, items]) => {
      const amount = sum(items.map((i) => Number(i.amount)));
      return { category, amount, share: (amount / total) * 100 };
    })
    .sort((a, b) => b.amount - a.amount);

  const mtd = mtdComparison(expenses, now);
  const monthOverMonth = mtd.deltaPercent ?? 0;

  return {
    anomalies: anomalies.slice(0, 12),
    duplicates: duplicates.slice(0, 8),
    byCategory,
    monthOverMonth,
    mtdSpend: mtd.currentMtd,
    priorMtdSpend: mtd.priorMtd,
  };
}

/** Invoice Agent — payment-delay prediction from customer payment history. */
export function invoiceAgent(
  snapshot: Snapshot,
  now: Date = new Date(),
): {
  outstanding: number;
  overdue: number;
  risks: PaymentRisk[];
  aging: { bucket: string; amount: number; count: number }[];
  averageDelay: number;
} {
  const nameOf = (id: string | null) =>
    snapshot.customers.find((c) => c.id === id)?.name ?? "Walk-in customer";

  const paid = snapshot.invoices.filter((i) => i.status === "paid" && i.paid_date);
  const delayByCustomer = new Map<string, number[]>();
  paid.forEach((inv) => {
    const delay = daysBetween(inv.paid_date as string, inv.due_date);
    const key = inv.customer_id ?? "unknown";
    const list = delayByCustomer.get(key) ?? [];
    list.push(delay);
    delayByCustomer.set(key, list);
  });
  const globalDelay = avg(paid.map((i) => daysBetween(i.paid_date as string, i.due_date)));

  const open = snapshot.invoices.filter((i) => i.status !== "paid" && i.status !== "cancelled");

  const risks: PaymentRisk[] = open
    .map((inv) => {
      const total = Number(inv.amount) + Number(inv.tax_amount);
      const history = delayByCustomer.get(inv.customer_id ?? "unknown") ?? [];
      // Ensemble: customer history (0.6) + global behaviour (0.25) + invoice size pressure (0.15)
      const sizePressure = Math.min(12, total / 100000);
      const predicted =
        (history.length ? avg(history) : globalDelay) * 0.6 +
        globalDelay * 0.25 +
        sizePressure * 0.15;
      const daysOverdue = Math.max(0, daysBetween(now, inv.due_date));
      const riskScore = Math.max(
        0,
        Math.min(
          100,
          Math.round(daysOverdue * 1.8 + Math.max(0, predicted) * 2.4 + sizePressure * 2),
        ),
      );
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoice_number,
        customer: nameOf(inv.customer_id),
        amount: total,
        dueDate: inv.due_date,
        daysOverdue,
        predictedDelayDays: Math.max(0, Math.round(predicted)),
        riskScore,
        riskLabel: riskScore >= 60 ? "high" : riskScore >= 30 ? "medium" : "low",
      } satisfies PaymentRisk;
    })
    .sort((a, b) => b.riskScore - a.riskScore);

  const buckets = [
    { bucket: "Not due", min: -9999, max: 0 },
    { bucket: "1-30 days", min: 1, max: 30 },
    { bucket: "31-60 days", min: 31, max: 60 },
    { bucket: "61-90 days", min: 61, max: 90 },
    { bucket: "90+ days", min: 91, max: 99999 },
  ];
  const aging = buckets.map((b) => {
    const items = risks.filter((r) => r.daysOverdue >= b.min && r.daysOverdue <= b.max);
    return { bucket: b.bucket, amount: sum(items.map((i) => i.amount)), count: items.length };
  });

  return {
    outstanding: sum(risks.map((r) => r.amount)),
    overdue: sum(risks.filter((r) => r.daysOverdue > 0).map((r) => r.amount)),
    risks,
    aging,
    averageDelay: Math.round(globalDelay),
  };
}

/** Business Health Agent — weighted 5-factor score. */
export function healthAgent(snapshot: Snapshot, now: Date = new Date()): HealthScore {
  const series = monthlySeries(snapshot.incomes, snapshot.expenses, 6, now);
  const revenue = sum(series.map((s) => s.revenue));
  const spend = sum(series.map((s) => s.expenses));
  const profit = revenue - spend;
  const margin = revenue > 0 ? (profit / revenue) * 100 : 0;

  const invoices = invoiceAgent(snapshot, now);
  const balance = cashBalance(snapshot);
  const monthlyBurn = spend / Math.max(1, series.length);
  const liquidity = monthlyBurn > 0 ? balance / monthlyBurn : 6;

  const recent = series.slice(-3);
  const older = series.slice(0, 3);
  const growth =
    sum(older.map((s) => s.revenue)) > 0
      ? ((sum(recent.map((s) => s.revenue)) - sum(older.map((s) => s.revenue))) /
          sum(older.map((s) => s.revenue))) *
        100
      : 0;

  const positiveMonths = series.filter((s) => s.net > 0).length;
  const receivablePressure = revenue > 0 ? (invoices.overdue / revenue) * 100 : 0;

  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  const components = [
    {
      key: "profitability",
      label: "Profitability",
      score: clamp(50 + margin * 2),
      weight: 0.25,
      detail: `${margin.toFixed(1)}% net margin over 6 months`,
    },
    {
      key: "liquidity",
      label: "Liquidity",
      score: clamp((liquidity / 6) * 100),
      weight: 0.25,
      detail: `${liquidity.toFixed(1)} months of cash cover`,
    },
    {
      key: "receivables",
      label: "Receivables & debt",
      score: clamp(100 - receivablePressure * 3),
      weight: 0.2,
      detail: `${receivablePressure.toFixed(1)}% of revenue stuck in overdue invoices`,
    },
    {
      key: "growth",
      label: "Growth",
      score: clamp(50 + growth * 1.5),
      weight: 0.15,
      detail: `${growth.toFixed(1)}% revenue change quarter over quarter`,
    },
    {
      key: "cashflow",
      label: "Cash flow stability",
      score: clamp((positiveMonths / Math.max(1, series.length)) * 100),
      weight: 0.15,
      detail: `${positiveMonths} of ${series.length} months cash positive`,
    },
  ];

  const score = Math.round(sum(components.map((c) => c.score * c.weight)));
  const grade = score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "E";
  const summary =
    score >= 70
      ? "Financially healthy with room to invest in growth."
      : score >= 55
        ? "Stable but watch liquidity and collections closely."
        : "Under pressure — protect cash and cut discretionary spend now.";

  return { score, grade, summary, components };
}

/** Tax & Compliance Agent — fiscal-year-aware GST liability (excluding ITC-ineligible categories) & filing calendar. */
export function taxAgent(snapshot: Snapshot, now: Date = new Date()): TaxEstimate {
  const rawFy = Number(snapshot.business?.fiscal_year_start ?? 4);
  const fyStart = Number.isInteger(rawFy) && rawFy >= 1 && rawFy <= 12 ? rawFy : 4;

  const nowMonth = now.getMonth() + 1;
  const nowYear = now.getFullYear();
  const monthsSinceFyStart = (nowMonth - fyStart + 12) % 12;
  const quarterIndex = Math.floor(monthsSinceFyStart / 3);
  const quarterNumber = quarterIndex + 1;
  const fyStartYear = nowMonth >= fyStart ? nowYear : nowYear - 1;

  const quarterStart = new Date(fyStartYear, fyStart - 1 + quarterIndex * 3, 1);
  const quarterEnd = new Date(fyStartYear, fyStart - 1 + (quarterIndex + 1) * 3, 1);

  const uniqueIncomes = dedupeIncomes(snapshot.incomes);
  const inQuarter = (dateStr: string) => {
    const d = parseCalendarDate(dateStr);
    return !Number.isNaN(d.getTime()) && d >= quarterStart && d < quarterEnd;
  };

  const quarterIncomes = uniqueIncomes.filter((i) => inQuarter(i.date));
  const quarterExpenses = snapshot.expenses.filter((e) => inQuarter(e.date));

  const quarterIncome = sum(quarterIncomes.map((i) => Number(i.amount)));
  const quarterExpense = sum(quarterExpenses.map((e) => Number(e.amount)));
  const itcEligibleExpense = sum(
    quarterExpenses
      .filter((e) => !isItcIneligibleCategory(e.category))
      .map((e) => Number(e.amount)),
  );

  const gstCollected = quarterIncome * 0.18;
  const gstCredit = itcEligibleExpense * 0.18;
  const gstPayable = Math.max(0, gstCollected - gstCredit);

  const filing =
    now.getDate() <= 20
      ? new Date(now.getFullYear(), now.getMonth(), 20)
      : new Date(now.getFullYear(), now.getMonth() + 1, 20);
  const profit = Math.max(0, quarterIncome - quarterExpense);

  const quarterLabel =
    fyStart === 1
      ? `Q${quarterNumber} ${fyStartYear}`
      : `Q${quarterNumber} FY${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, "0")}`;

  return {
    gstCollected: Math.round(gstCollected),
    gstCredit: Math.round(gstCredit),
    gstPayable: Math.round(gstPayable),
    nextFilingDate: formatISODate(filing),
    daysToFiling: daysBetween(filing, now),
    quarterLabel,
    advanceTaxEstimate: Math.round(profit * 0.25),
  };
}

/** Financial Advisor Agent — turns every other agent's signal into next actions. */
export function advisorAgent(snapshot: Snapshot, now: Date = new Date()): Recommendation[] {
  const currency = snapshot.business?.currency ?? "INR";
  const health = healthAgent(snapshot, now);
  const cash = cashFlowAgent(snapshot, 3, now);
  const expense = expenseAgent(snapshot.expenses, now);
  const invoices = invoiceAgent(snapshot, now);
  const tax = taxAgent(snapshot, now);
  const recs: Recommendation[] = [];

  if (invoices.overdue > 0) {
    recs.push({
      id: "collect",
      agent: "Invoice Agent",
      title: `Chase ${formatCurrency(Math.round(invoices.overdue), currency)} in overdue receivables`,
      detail: `${invoices.risks.filter((r) => r.daysOverdue > 0).length} invoices are past due. Your highest-risk account is ${invoices.risks[0]?.customer ?? "n/a"}.`,
      impact: "high",
      action: "Send reminders to the top 3 late payers today",
      ctaLabel: "Inspect overdue invoices",
      to: "/invoices",
      search: { status: "overdue" },
    });
  }

  if (expense.duplicates.length > 0) {
    const firstDup = expense.duplicates[0]!;
    recs.push({
      id: "duplicate",
      agent: "Expense Intelligence Agent",
      title: `${expense.duplicates.length} possible duplicate payment${expense.duplicates.length === 1 ? "" : "s"} detected`,
      detail: `${firstDup.vendor} billed ${formatCurrency(Math.round(firstDup.amount), currency)} twice within 7 days (${firstDup.dates.join(" & ")}).`,
      impact: "high",
      action: "Verify duplicate vendor charges against bank statements",
      ctaLabel: "Review duplicate",
      to: "/expenses",
      search: { q: firstDup.vendor },
    });
  }

  if (expense.monthOverMonth > 10) {
    const topCategory = expense.byCategory[0]?.category;
    recs.push({
      id: "spend",
      agent: "Expense Intelligence Agent",
      title: `MTD spending rose ${expense.monthOverMonth.toFixed(0)}% vs prior MTD`,
      detail: `${topCategory ?? "Operating"} is your largest category at ${expense.byCategory[0]?.share.toFixed(0) ?? 0}% of total spend.`,
      impact: "high",
      action: "Review the top category and freeze non-essential renewals",
      ctaLabel: "Review top category",
      to: "/expenses",
      ...(topCategory ? { search: { category: topCategory } } : {}),
    });
  }

  if (expense.anomalies.length) {
    const topAnomaly = expense.anomalies[0]!;
    recs.push({
      id: "anomaly",
      agent: "Expense Intelligence Agent",
      title: `${expense.anomalies.length} unusual transactions detected`,
      detail: topAnomaly.reason ?? "Review flagged transactions.",
      impact: "medium",
      action: "Verify flagged transactions against receipts",
      ctaLabel: "Inspect flagged spend",
      to: "/expenses",
      search: { q: topAnomaly.vendor },
    });
  }

  if (cash.runwayMonths !== null && cash.runwayMonths < 4) {
    recs.push({
      id: "runway",
      agent: "Cash Flow Agent",
      title: `Only ${cash.runwayMonths} months of runway at current burn`,
      detail: "Forecast cash falls below a comfortable buffer within the next quarter.",
      impact: "high",
      action: "Build a 3-month cash preservation plan",
      ctaLabel: "Simulate cash plan",
      to: "/scenarios",
    });
  } else {
    recs.push({
      id: "invest",
      agent: "Cash Flow Agent",
      title: `Projected cash of ${formatCurrency(Math.round(cash.points[cash.points.length - 1]?.cash ?? 0), currency)} in 3 months`,
      detail: `Average monthly net cash flow is ${formatCurrency(cash.averageMonthlyNet, currency)} with ${cash.confidence}% model confidence.`,
      impact: "medium",
      action: "Allocate surplus to growth or a reserve deposit",
      ctaLabel: "Model capital allocation",
      to: "/scenarios",
    });
  }

  if (tax.daysToFiling <= 20) {
    recs.push({
      id: "gst",
      agent: "Tax & Compliance Agent",
      title: `GST of ${formatCurrency(tax.gstPayable, currency)} due in ${tax.daysToFiling} days`,
      detail: `${tax.quarterLabel} liability after input credit of ${formatCurrency(tax.gstCredit, currency)}.`,
      impact: "high",
      action: "Set aside the GST amount before month end",
      ctaLabel: "Open tax briefing",
      to: "/reports",
    });
  }

  const weakest = [...health.components].sort((a, b) => a.score - b.score)[0];
  if (weakest) {
    const healthRoute =
      weakest.key === "receivables"
        ? { to: "/invoices", ctaLabel: "Review receivables" }
        : weakest.key === "profitability" || weakest.key === "growth"
          ? { to: "/income", ctaLabel: "Inspect revenue drivers" }
          : { to: "/scenarios", ctaLabel: "Stress-test liquidity" };
    recs.push({
      id: "health",
      agent: "Business Health Agent",
      title: `${weakest.label} is your weakest health factor (${weakest.score}/100)`,
      detail: weakest.detail,
      impact: weakest.score < 45 ? "high" : "medium",
      action: `Set a 90-day target to lift ${weakest.label.toLowerCase()}`,
      ...healthRoute,
    });
  }

  return recs;
}

export type ScenarioParams = {
  newHiresCount: number;
  costPerHireMonthly: number;
  revenueDeltaPercent: number;
  opexCutPercent: number;
  receivableDelayDays: number;
  oneTimeCapexOrFunding: number;
  horizonMonths: 6 | 12;
};

export type ScenarioMonthPoint = {
  monthIndex: number;
  key: string;
  label: string;
  baselineCash: number;
  simulatedCash: number;
  baselineRevenue: number;
  simulatedRevenue: number;
  baselineExpenses: number;
  simulatedExpenses: number;
  baselineMonthlyNet: number;
  simulatedMonthlyNet: number;
  baselineReceivables: number;
  simulatedReceivables: number;
  oneTimeCashDelta: number;
};

export type ScenarioCashPoint = {
  monthIndex: number;
  key: string;
  label: string;
  cash: number;
};

export type ScenarioSimulation = {
  currency: string;
  params: ScenarioParams;
  startingCash: number;
  points: ScenarioMonthPoint[];
  baselineEndingCash: number;
  simulatedEndingCash: number;
  endingCashDelta: number;
  baselineMonthlyNet: number;
  simulatedMonthlyNet: number;
  monthlyNetDelta: number;
  baselineMonthlyBurn: number;
  simulatedMonthlyBurn: number;
  monthlyBurnDelta: number;
  baselineRunwayMonths: number | null;
  simulatedRunwayMonths: number | null;
  runwayMonthsDelta: number | null;
  lowestCashPoint: ScenarioCashPoint;
  criticalBufferCash: number;
  criticalBufferKind: "net_burn" | "opex_cover";
  bufferBreachMonth: string | null;
  bufferBreachPoint: ScenarioCashPoint | null;
};

function computeTrajectoryRunway(
  startingCash: number,
  oneTimeDelta: number,
  cashSeries: number[],
  avgMonthlyNet: number,
): number | null {
  const effectiveStart = startingCash + oneTimeDelta;
  const firstCash = cashSeries[0];

  if (effectiveStart <= 0 && (avgMonthlyNet < 0 || (firstCash !== undefined && firstCash < 0))) {
    return 0;
  }

  let prevCash = effectiveStart;
  for (let i = 0; i < cashSeries.length; i += 1) {
    const currCash = cashSeries[i] ?? prevCash;
    if (currCash <= 0) {
      if (prevCash <= 0) return 0;
      const drop = prevCash - currCash;
      const fraction = drop > 0 ? Math.max(0, Math.min(1, prevCash / drop)) : 0;
      return round1(i + fraction);
    }
    prevCash = currCash;
  }

  if (avgMonthlyNet >= 0) {
    return null;
  }

  const burn = Math.abs(avgMonthlyNet);
  const endingCash = cashSeries[cashSeries.length - 1] ?? effectiveStart;
  return round1(cashSeries.length + Math.max(0, endingCash) / burn);
}

/**
 * Pure What-If Runway Simulator.
 * Projects baseline vs simulated month-by-month cash trajectories, runway deltas,
 * lowest cash trough, and 1-month burn buffer breaches across a 6 or 12 month horizon.
 */
export function simulateScenario(
  snapshot: Snapshot,
  rawParams: Partial<ScenarioParams> = {},
  now: Date = new Date(),
): ScenarioSimulation {
  const clampNum = (value: unknown, min: number, max: number, fallback = 0) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  const horizonMonths: 6 | 12 = Number(rawParams.horizonMonths) === 12 ? 12 : 6;
  const params: ScenarioParams = {
    newHiresCount: Math.round(clampNum(rawParams.newHiresCount, 0, 100, 0)),
    costPerHireMonthly: Math.round(clampNum(rawParams.costPerHireMonthly, 0, 100_000_000, 0)),
    revenueDeltaPercent: clampNum(rawParams.revenueDeltaPercent, -95, 500, 0),
    opexCutPercent: clampNum(rawParams.opexCutPercent, -100, 95, 0),
    receivableDelayDays: Math.round(clampNum(rawParams.receivableDelayDays, 0, 365, 0)),
    oneTimeCapexOrFunding: Math.round(
      clampNum(rawParams.oneTimeCapexOrFunding, -1_000_000_000, 1_000_000_000, 0),
    ),
    horizonMonths,
  };

  const currency = snapshot.business?.currency ?? "INR";
  const startingCash = Math.round(cashBalance(snapshot));
  const baseline = cashFlowAgent(snapshot, horizonMonths, now);
  const invoiceSignals = invoiceAgent(snapshot, now);

  // Build month keys matching cashFlowAgent's forward projection horizon
  const forecastKeys: string[] = [];
  for (let h = 1; h <= horizonMonths; h += 1) {
    forecastKeys.push(monthKey(new Date(now.getFullYear(), now.getMonth() + h, 1)));
  }
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentKey = monthKey(now);

  // Shift open receivables by receivableDelayDays relative to their baseline collection month
  const simulatedReceivablesRaw = Array.from({ length: horizonMonths }, () => 0);
  const delayMonths = params.receivableDelayDays / 30;
  const wholeDelayMonths = Math.floor(delayMonths);
  const fracDelayMonths = delayMonths - wholeDelayMonths;

  for (const risk of invoiceSignals.risks) {
    const due = parseCalendarDate(risk.dueDate);
    if (Number.isNaN(due.getTime())) continue;
    const shifted = new Date(
      due.getFullYear(),
      due.getMonth(),
      due.getDate() + risk.predictedDelayDays,
    );
    const effective = shifted < todayMid ? todayMid : shifted;
    const effectiveKey = monthKey(effective);
    const targetKey = effectiveKey <= currentKey ? forecastKeys[0] : effectiveKey;
    if (!targetKey) continue;
    const baseIdx = forecastKeys.indexOf(targetKey);
    if (baseIdx === -1) continue;

    const targetIdxA = baseIdx + wholeDelayMonths;
    const targetIdxB = targetIdxA + 1;
    if (targetIdxA >= 0 && targetIdxA < horizonMonths) {
      simulatedReceivablesRaw[targetIdxA] =
        (simulatedReceivablesRaw[targetIdxA] ?? 0) + risk.amount * (1 - fracDelayMonths);
    }
    if (fracDelayMonths > 0 && targetIdxB >= 0 && targetIdxB < horizonMonths) {
      simulatedReceivablesRaw[targetIdxB] =
        (simulatedReceivablesRaw[targetIdxB] ?? 0) + risk.amount * fracDelayMonths;
    }
  }

  const revenueFactor = Math.max(0, 1 + params.revenueDeltaPercent / 100);
  const opexFactor = Math.max(0, 1 - params.opexCutPercent / 100);
  const incrementalHiringCost = params.newHiresCount * params.costPerHireMonthly;

  let runningSimulated = startingCash;
  const points: ScenarioMonthPoint[] = [];

  for (let i = 0; i < horizonMonths; i += 1) {
    const basePoint = baseline.points[i];
    const key = forecastKeys[i] ?? monthKey(new Date(now.getFullYear(), now.getMonth() + i + 1, 1));
    const label = basePoint?.label ?? monthLabel(key);

    const baselineRevenue = basePoint?.predictedRevenue ?? 0;
    const baselineExpenses = basePoint?.predictedExpenses ?? 0;
    const baselineReceivables = basePoint?.expectedReceivables ?? 0;
    const baselineCash = basePoint?.cash ?? startingCash;
    const baselineMonthlyNet = baselineRevenue - baselineExpenses;

    const simulatedRevenue = Math.max(0, Math.round(baselineRevenue * revenueFactor));
    const simulatedExpenses = Math.max(
      0,
      Math.round(baselineExpenses * opexFactor + incrementalHiringCost),
    );
    const simulatedMonthlyNet = simulatedRevenue - simulatedExpenses;
    const simulatedReceivables = Math.round(simulatedReceivablesRaw[i] ?? 0);
    const oneTimeCashDelta = i === 0 ? params.oneTimeCapexOrFunding : 0;

    runningSimulated += simulatedMonthlyNet + simulatedReceivables + oneTimeCashDelta;

    points.push({
      monthIndex: i + 1,
      key,
      label,
      baselineCash,
      simulatedCash: Math.round(runningSimulated),
      baselineRevenue,
      simulatedRevenue,
      baselineExpenses,
      simulatedExpenses,
      baselineMonthlyNet,
      simulatedMonthlyNet,
      baselineReceivables,
      simulatedReceivables,
      oneTimeCashDelta,
    });
  }

  const baselineMonthlyNet = Math.round(avg(points.map((p) => p.baselineMonthlyNet)));
  const simulatedMonthlyNet = Math.round(avg(points.map((p) => p.simulatedMonthlyNet)));
  const monthlyNetDelta = simulatedMonthlyNet - baselineMonthlyNet;

  const baselineMonthlyBurn = Math.max(0, -baselineMonthlyNet);
  const simulatedMonthlyBurn = Math.max(0, -simulatedMonthlyNet);
  const monthlyBurnDelta = baselineMonthlyNet - simulatedMonthlyNet;

  const baselineEndingCash = points[points.length - 1]?.baselineCash ?? startingCash;
  const simulatedEndingCash = points[points.length - 1]?.simulatedCash ?? startingCash;
  const endingCashDelta = simulatedEndingCash - baselineEndingCash;

  const baselineRunwayMonths = computeTrajectoryRunway(
    startingCash,
    0,
    points.map((p) => p.baselineCash),
    baselineMonthlyNet,
  );
  const simulatedRunwayMonths = computeTrajectoryRunway(
    startingCash,
    params.oneTimeCapexOrFunding,
    points.map((p) => p.simulatedCash),
    simulatedMonthlyNet,
  );
  const runwayMonthsDelta =
    baselineRunwayMonths !== null && simulatedRunwayMonths !== null
      ? round1(simulatedRunwayMonths - baselineRunwayMonths)
      : null;

  let lowestPoint = points[0];
  for (const p of points) {
    if (!lowestPoint || p.simulatedCash < lowestPoint.simulatedCash) {
      lowestPoint = p;
    }
  }
  const lowestCashPoint: ScenarioCashPoint = lowestPoint
    ? {
        monthIndex: lowestPoint.monthIndex,
        key: lowestPoint.key,
        label: lowestPoint.label,
        cash: lowestPoint.simulatedCash,
      }
    : {
        monthIndex: 1,
        key: forecastKeys[0] ?? currentKey,
        label: monthLabel(forecastKeys[0] ?? currentKey),
        cash: startingCash,
      };

  const avgSimulatedExpenses = Math.round(avg(points.map((p) => p.simulatedExpenses)));
  const criticalBufferKind: "net_burn" | "opex_cover" =
    simulatedMonthlyBurn > 0 ? "net_burn" : "opex_cover";
  const criticalBufferCash = simulatedMonthlyBurn > 0 ? simulatedMonthlyBurn : avgSimulatedExpenses;

  const firstBreach = points.find((p) =>
    criticalBufferCash > 0 ? p.simulatedCash < criticalBufferCash : p.simulatedCash < 0,
  );
  const bufferBreachPoint: ScenarioCashPoint | null = firstBreach
    ? {
        monthIndex: firstBreach.monthIndex,
        key: firstBreach.key,
        label: firstBreach.label,
        cash: firstBreach.simulatedCash,
      }
    : null;

  return {
    currency,
    params,
    startingCash,
    points,
    baselineEndingCash,
    simulatedEndingCash,
    endingCashDelta,
    baselineMonthlyNet,
    simulatedMonthlyNet,
    monthlyNetDelta,
    baselineMonthlyBurn,
    simulatedMonthlyBurn,
    monthlyBurnDelta,
    baselineRunwayMonths,
    simulatedRunwayMonths,
    runwayMonthsDelta,
    lowestCashPoint,
    criticalBufferCash,
    criticalBufferKind,
    bufferBreachMonth: firstBreach?.label ?? null,
    bufferBreachPoint,
  };
}

/** Compact grounding context used by the CFO Chat Agent. */
export function buildAgentBriefing(snapshot: Snapshot, now: Date = new Date()) {
  const series = monthlySeries(snapshot.incomes, snapshot.expenses, 12, now);
  return {
    business: snapshot.business?.name ?? "the business",
    currency: snapshot.business?.currency ?? "INR",
    openingCashBalance: Math.round(Number(snapshot.business?.opening_cash_balance ?? 0)),
    cashBalance: Math.round(cashBalance(snapshot)),
    monthly: series.map((s) => ({
      month: s.label,
      revenue: Math.round(s.revenue),
      expenses: Math.round(s.expenses),
      profit: Math.round(s.profit),
    })),
    forecast: cashFlowAgent(snapshot, 3, now),
    health: healthAgent(snapshot, now),
    expenses: expenseAgent(snapshot.expenses, now),
    invoices: invoiceAgent(snapshot, now),
    tax: taxAgent(snapshot, now),
    recommendations: advisorAgent(snapshot, now),
    inventoryValue: Math.round(
      sum(snapshot.inventory.map((i) => Number(i.quantity) * Number(i.unit_cost))),
    ),
    customerCount: snapshot.customers.length,
  };
}

const PAYROLL_CATEGORIES = new Set(["payroll", "salaries", "wages"]);

export function isPayrollCategory(category: string | null | undefined): boolean {
  return PAYROLL_CATEGORIES.has((category ?? "").trim().toLowerCase());
}

function toIsoCalendar(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = parseCalendarDate(trimmed);
  return Number.isNaN(parsed.getTime()) ? "" : formatISODate(parsed);
}

function clampDayInMonth(year: number, monthIndex: number, day: number): Date {
  const maxDay = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(day, maxDay));
}

function formatRangeCaption(start: Date, end: Date): string {
  const sameYear = start.getFullYear() === end.getFullYear();
  const startLabel = start.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "2-digit" }),
  });
  const endLabel = end.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${startLabel} – ${endLabel}`;
}

/** Resolves exact calendar bounds and apples-to-apples prior comparison ranges for MTD, QTD, FYTD, and 12M. */
export function getPeriodBounds(
  period: DashboardPeriod,
  fiscalYearStart = 4,
  now: Date = new Date(),
): PeriodBounds {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fyStart =
    Number.isInteger(fiscalYearStart) && fiscalYearStart >= 1 && fiscalYearStart <= 12
      ? fiscalYearStart
      : 4;

  let start: Date;
  let priorStart: Date;
  let priorEnd: Date;
  let priorLabel: string;

  if (period === "MTD") {
    start = new Date(today.getFullYear(), today.getMonth(), 1);
    priorStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    priorEnd = clampDayInMonth(priorStart.getFullYear(), priorStart.getMonth(), today.getDate());
    priorLabel = "vs prior MTD";
  } else if (period === "QTD") {
    const nowMonth = today.getMonth() + 1;
    const monthsSinceFyStart = (nowMonth - fyStart + 12) % 12;
    const quarterIndex = Math.floor(monthsSinceFyStart / 3);
    const fyStartYear = nowMonth >= fyStart ? today.getFullYear() : today.getFullYear() - 1;
    start = new Date(fyStartYear, fyStart - 1 + quarterIndex * 3, 1);
    priorStart = new Date(start.getFullYear(), start.getMonth() - 3, 1);
    const elapsedDays = Math.max(0, daysBetween(today, start));
    const priorQuarterEnd = new Date(start.getFullYear(), start.getMonth(), 0);
    const candidate = new Date(
      priorStart.getFullYear(),
      priorStart.getMonth(),
      priorStart.getDate() + elapsedDays,
    );
    priorEnd = candidate < priorQuarterEnd ? candidate : priorQuarterEnd;
    priorLabel = "vs prior QTD";
  } else if (period === "FYTD") {
    const nowMonth = today.getMonth() + 1;
    const fyStartYear = nowMonth >= fyStart ? today.getFullYear() : today.getFullYear() - 1;
    start = new Date(fyStartYear, fyStart - 1, 1);
    priorStart = new Date(fyStartYear - 1, fyStart - 1, 1);
    const elapsedDays = Math.max(0, daysBetween(today, start));
    const priorFyEnd = new Date(fyStartYear, fyStart - 1, 0);
    const candidate = new Date(
      priorStart.getFullYear(),
      priorStart.getMonth(),
      priorStart.getDate() + elapsedDays,
    );
    priorEnd = candidate < priorFyEnd ? candidate : priorFyEnd;
    priorLabel = "vs prior FYTD";
  } else {
    start = new Date(today.getFullYear(), today.getMonth() - 11, 1);
    priorStart = new Date(start.getFullYear() - 1, start.getMonth(), 1);
    priorEnd = clampDayInMonth(today.getFullYear() - 1, today.getMonth(), today.getDate());
    priorLabel = "vs prior 12M";
  }

  return {
    period,
    start,
    end: today,
    startISO: formatISODate(start),
    endISO: formatISODate(today),
    priorStart,
    priorEnd,
    priorStartISO: formatISODate(priorStart),
    priorEndISO: formatISODate(priorEnd),
    label: period,
    priorLabel,
    rangeLabel: formatRangeCaption(start, today),
  };
}

/**
 * Projects a Snapshot under Cash or Accrual accounting without double-counting:
 * - Cash: deduplicated settled `incomes` on receipt date.
 * - Accrual: re-dates invoice-linked incomes to invoice `issue_date` and includes open billed invoices (`sent` / `overdue`).
 */
export function applyAccountingBasis(snapshot: Snapshot, basis: AccountingBasis): Snapshot {
  const uniqueIncomes = dedupeIncomes(snapshot.incomes);
  if (basis === "cash") {
    return { ...snapshot, incomes: uniqueIncomes };
  }

  const invoiceById = new Map(snapshot.invoices.map((inv) => [inv.id, inv]));
  const linkedInvoiceIds = new Set<string>();

  const adjustedIncomes: Income[] = uniqueIncomes.map((inc) => {
    const invId = inc.invoice_id?.trim();
    if (invId && invoiceById.has(invId)) {
      linkedInvoiceIds.add(invId);
      const inv = invoiceById.get(invId)!;
      if (inv.status !== "cancelled") {
        return { ...inc, date: inv.issue_date };
      }
    }
    return inc;
  });

  const accruedOpenIncomes: Income[] = snapshot.invoices
    .filter(
      (inv) =>
        inv.status !== "paid" &&
        inv.status !== "cancelled" &&
        inv.status !== "draft" &&
        !linkedInvoiceIds.has(inv.id) &&
        Number(inv.amount) > 0,
    )
    .map((inv) => ({
      id: `accrued-${inv.id}`,
      date: inv.issue_date,
      amount: Number(inv.amount),
      source: `Accrued AR · ${inv.invoice_number}`,
      category: "Billed Receivables",
      customer_id: inv.customer_id,
      invoice_id: inv.id,
      notes: `Open invoice ${inv.invoice_number} accrued on issue date`,
    }));

  return {
    ...snapshot,
    incomes: [...adjustedIncomes, ...accruedOpenIncomes],
  };
}

/** Builds the 6-step Cash Bridge / Waterfall deterministically for either a timeframe or a specific YYYY-MM month. */
export function computeCashBridge(
  snapshot: Snapshot,
  options: { period?: DashboardPeriod; monthKey?: string; basis?: AccountingBasis } = {},
  now: Date = new Date(),
): CashBridgeResult {
  const basis = options.basis ?? "cash";
  const effectiveSnap = applyAccountingBasis(snapshot, basis);
  const fyStart = Number(snapshot.business?.fiscal_year_start ?? 4);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let startISO: string;
  let endISO: string;
  let windowLabel: string;

  if (options.monthKey && /^\d{4}-\d{2}$/.test(options.monthKey)) {
    const [yStr, mStr] = options.monthKey.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    const start = new Date(year, month - 1, 1);
    const naturalEnd = new Date(year, month, 0);
    const end = options.monthKey === monthKey(today) && today < naturalEnd ? today : naturalEnd;
    startISO = formatISODate(start);
    endISO = formatISODate(end);
    windowLabel = monthLabel(options.monthKey);
  } else {
    const bounds = getPeriodBounds(options.period ?? "MTD", fyStart, now);
    startISO = bounds.startISO;
    endISO = bounds.endISO;
    windowLabel = bounds.label;
  }

  let priorInflows = 0;
  let periodInflows = 0;
  for (const inc of effectiveSnap.incomes) {
    const iso = toIsoCalendar(inc.date);
    if (!iso) continue;
    const amt = Number(inc.amount);
    if (iso < startISO) priorInflows += amt;
    else if (iso <= endISO) periodInflows += amt;
  }

  let priorOutflows = 0;
  let periodPayroll = 0;
  let periodOperating = 0;
  let periodItcEligible = 0;
  for (const exp of effectiveSnap.expenses) {
    const iso = toIsoCalendar(exp.date);
    if (!iso) continue;
    const amt = Number(exp.amount);
    if (iso < startISO) {
      priorOutflows += amt;
    } else if (iso <= endISO) {
      if (isPayrollCategory(exp.category)) {
        periodPayroll += amt;
      } else {
        periodOperating += amt;
      }
      if (!isItcIneligibleCategory(exp.category)) {
        periodItcEligible += amt;
      }
    }
  }

  const baseOpening = Number(effectiveSnap.business?.opening_cash_balance ?? 0);
  const openingCash = Math.round(baseOpening + priorInflows - priorOutflows);
  const inflows = Math.round(periodInflows);
  const payroll = Math.round(periodPayroll);
  const operatingSpend = Math.round(periodOperating);
  const estimatedGst = Math.max(0, Math.round(inflows * 0.18 - periodItcEligible * 0.18));

  const afterInflows = openingCash + inflows;
  const afterPayroll = afterInflows - payroll;
  const ledgerClosingCash = afterPayroll - operatingSpend;
  const closingCash = ledgerClosingCash - estimatedGst;

  const span = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];

  const steps: WaterfallStep[] = [
    {
      key: "opening",
      label: "Opening Cash",
      shortLabel: "Opening",
      amount: openingCash,
      start: 0,
      end: openingCash,
      range: span(0, openingCash),
      kind: "total",
    },
    {
      key: "inflows",
      label: "+Inflows",
      shortLabel: "+Inflows",
      amount: inflows,
      start: openingCash,
      end: afterInflows,
      range: span(openingCash, afterInflows),
      kind: "inflow",
    },
    {
      key: "payroll",
      label: "-Payroll",
      shortLabel: "-Payroll",
      amount: -payroll,
      start: afterInflows,
      end: afterPayroll,
      range: span(afterInflows, afterPayroll),
      kind: "outflow",
    },
    {
      key: "operating",
      label: "-Operating Spend",
      shortLabel: "-OpEx",
      amount: -operatingSpend,
      start: afterPayroll,
      end: ledgerClosingCash,
      range: span(afterPayroll, ledgerClosingCash),
      kind: "outflow",
    },
    {
      key: "gst",
      label: "-Estimated GST",
      shortLabel: "-Est. GST",
      amount: -estimatedGst,
      start: ledgerClosingCash,
      end: closingCash,
      range: span(ledgerClosingCash, closingCash),
      kind: "tax",
    },
    {
      key: "closing",
      label: "Closing Cash",
      shortLabel: "Closing",
      amount: closingCash,
      start: 0,
      end: closingCash,
      range: span(0, closingCash),
      kind: "total",
    },
  ];

  return {
    windowLabel,
    basis,
    openingCash,
    inflows,
    payroll,
    operatingSpend,
    estimatedGst,
    ledgerClosingCash,
    closingCash,
    steps,
  };
}

/** Maps Expense Intelligence anomalies and duplicate payment flags onto YYYY-MM month buckets. */
export function monthlyAnomalyMap(
  expenses: Expense[],
  now: Date = new Date(),
): Map<string, MonthlyAnomalyPin> {
  const signals = expenseAgent(expenses, now);
  const byMonth = new Map<string, MonthlyAnomalyPin>();

  const ensurePin = (mk: string): MonthlyAnomalyPin => {
    const existing = byMonth.get(mk);
    if (existing) return existing;
    const created: MonthlyAnomalyPin = {
      monthKey: mk,
      monthLabel: monthLabel(mk),
      maxSeverity: "medium",
      totalFlaggedAmount: 0,
      items: [],
    };
    byMonth.set(mk, created);
    return created;
  };

  for (const a of signals.anomalies) {
    const mk = monthKey(a.date);
    if (!/^\d{4}-\d{2}$/.test(mk)) continue;
    const pin = ensurePin(mk);
    pin.items.push({
      id: a.id,
      kind: "anomaly",
      vendor: a.vendor,
      category: a.category,
      amount: a.amount,
      expected: a.expected,
      deviation: a.deviation,
      severity: a.severity,
      dates: [a.date],
      reason: a.reason,
    });
    pin.totalFlaggedAmount += a.amount;
    if (a.severity === "high") pin.maxSeverity = "high";
  }

  for (const d of signals.duplicates) {
    const anchorDate = d.dates[d.dates.length - 1] ?? d.dates[0] ?? "";
    const mk = monthKey(anchorDate);
    if (!/^\d{4}-\d{2}$/.test(mk)) continue;
    const matched = expenses.find(
      (e) =>
        (e.vendor ?? "Unknown vendor").trim().toLowerCase() === d.vendor.trim().toLowerCase() &&
        Number(e.amount) === d.amount,
    );
    const pin = ensurePin(mk);
    pin.items.push({
      id: d.id,
      kind: "duplicate",
      vendor: d.vendor,
      category: matched?.category ?? "Duplicate Spend",
      amount: d.amount,
      severity: "high",
      dates: d.dates,
      reason: d.reason,
    });
    pin.totalFlaggedAmount += d.amount;
    pin.maxSeverity = "high";
  }

  return byMonth;
}

function buildTimeBuckets(
  bounds: PeriodBounds,
): { startISO: string; endISO: string; label: string }[] {
  const buckets: { startISO: string; endISO: string; label: string }[] = [];

  if (bounds.period === "MTD") {
    let cursor = new Date(bounds.start.getFullYear(), bounds.start.getMonth(), 1);
    while (cursor <= bounds.end) {
      const iso = formatISODate(cursor);
      buckets.push({ startISO: iso, endISO: iso, label: `${cursor.getDate()}` });
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    }
    return buckets;
  }

  if (bounds.period === "QTD") {
    let cursor = new Date(
      bounds.start.getFullYear(),
      bounds.start.getMonth(),
      bounds.start.getDate(),
    );
    while (cursor <= bounds.end) {
      const weekEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 6);
      const clampedEnd = weekEnd < bounds.end ? weekEnd : bounds.end;
      buckets.push({
        startISO: formatISODate(cursor),
        endISO: formatISODate(clampedEnd),
        label: formatISODate(clampedEnd),
      });
      cursor = new Date(clampedEnd.getFullYear(), clampedEnd.getMonth(), clampedEnd.getDate() + 1);
    }
    return buckets;
  }

  // FYTD and 12M use calendar monthly buckets
  let cursor = new Date(bounds.start.getFullYear(), bounds.start.getMonth(), 1);
  const endMonth = new Date(bounds.end.getFullYear(), bounds.end.getMonth(), 1);
  while (cursor <= endMonth) {
    const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const clampedEnd = monthEnd < bounds.end ? monthEnd : bounds.end;
    buckets.push({
      startISO: formatISODate(cursor),
      endISO: formatISODate(clampedEnd),
      label: monthLabel(monthKey(cursor)),
    });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }
  return buckets;
}

/** Computes complete period-, basis-, and anomaly-aware telemetry for the /dashboard command center. */
export function buildDashboardTelemetry(
  snapshot: Snapshot,
  period: DashboardPeriod,
  basis: AccountingBasis,
  now: Date = new Date(),
  bridgeMonthKey?: string,
): DashboardTelemetry {
  const fyStart = Number(snapshot.business?.fiscal_year_start ?? 4);
  const bounds = getPeriodBounds(period, fyStart, now);
  const effectiveSnap = applyAccountingBasis(snapshot, basis);

  const normalizedIncomes = effectiveSnap.incomes
    .map((inc) => ({ ...inc, iso: toIsoCalendar(inc.date) }))
    .filter((inc) => Boolean(inc.iso));
  const normalizedExpenses = effectiveSnap.expenses
    .map((exp) => ({ ...exp, iso: toIsoCalendar(exp.date) }))
    .filter((exp) => Boolean(exp.iso));

  const baseOpening = Number(effectiveSnap.business?.opening_cash_balance ?? 0);

  let prePeriodInflows = 0;
  let periodRevenue = 0;
  let priorRevenue = 0;
  const periodIncomeRows: (typeof normalizedIncomes)[number][] = [];

  for (const inc of normalizedIncomes) {
    const amt = Number(inc.amount);
    if (inc.iso < bounds.startISO) {
      prePeriodInflows += amt;
    } else if (inc.iso <= bounds.endISO) {
      periodRevenue += amt;
      periodIncomeRows.push(inc);
    }
    if (inc.iso >= bounds.priorStartISO && inc.iso <= bounds.priorEndISO) {
      priorRevenue += amt;
    }
  }

  let prePeriodOutflows = 0;
  let periodExpenses = 0;
  let priorExpenses = 0;
  const periodExpenseRows: (typeof normalizedExpenses)[number][] = [];

  for (const exp of normalizedExpenses) {
    const amt = Number(exp.amount);
    if (exp.iso < bounds.startISO) {
      prePeriodOutflows += amt;
    } else if (exp.iso <= bounds.endISO) {
      periodExpenses += amt;
      periodExpenseRows.push(exp);
    }
    if (exp.iso >= bounds.priorStartISO && exp.iso <= bounds.priorEndISO) {
      priorExpenses += amt;
    }
  }

  const openingPeriodCash = Math.round(baseOpening + prePeriodInflows - prePeriodOutflows);
  const endingCash = Math.round(openingPeriodCash + periodRevenue - periodExpenses);
  const periodNetCash = endingCash - openingPeriodCash;
  const cashDeltaPercent =
    Math.abs(openingPeriodCash) > 0
      ? round1((periodNetCash / Math.abs(openingPeriodCash)) * 100)
      : null;

  const revenueDeltaPercent =
    priorRevenue > 0 ? round1(((periodRevenue - priorRevenue) / priorRevenue) * 100) : null;
  const expenseDeltaPercent =
    priorExpenses > 0 ? round1(((periodExpenses - priorExpenses) / priorExpenses) * 100) : null;

  const invSignals = invoiceAgent(snapshot, now);
  const overdueInvoiceCount = invSignals.risks.filter((r) => r.daysOverdue > 0).length;
  const accruedOpenReceivables = Math.round(
    sum(
      snapshot.invoices
        .filter(
          (inv) => inv.status !== "paid" && inv.status !== "cancelled" && inv.status !== "draft",
        )
        .map((inv) => Number(inv.amount)),
    ),
  );

  // Build deterministic KPI sparklines across period buckets
  const buckets = buildTimeBuckets(bounds);
  const cashSpark: number[] = [openingPeriodCash];
  const revSparkRaw: number[] = [];
  const expSparkRaw: number[] = [];
  const arSparkRaw: number[] = [];

  let runningCash = openingPeriodCash;
  let cumulativeRev = 0;
  let cumulativeExp = 0;

  for (const b of buckets) {
    const bucketRev = sum(
      periodIncomeRows
        .filter((inc) => inc.iso >= b.startISO && inc.iso <= b.endISO)
        .map((inc) => Number(inc.amount)),
    );
    const bucketExp = sum(
      periodExpenseRows
        .filter((exp) => exp.iso >= b.startISO && exp.iso <= b.endISO)
        .map((exp) => Number(exp.amount)),
    );

    runningCash += bucketRev - bucketExp;
    cashSpark.push(Math.round(runningCash));

    if (period === "MTD") {
      cumulativeRev += bucketRev;
      cumulativeExp += bucketExp;
      revSparkRaw.push(Math.round(cumulativeRev));
      expSparkRaw.push(Math.round(cumulativeExp));
    } else {
      revSparkRaw.push(Math.round(bucketRev));
      expSparkRaw.push(Math.round(bucketExp));
    }

    const bucketOpenAr = sum(
      snapshot.invoices
        .filter((inv) => {
          if (inv.status === "cancelled") return false;
          const issueIso = toIsoCalendar(inv.issue_date);
          if (!issueIso || issueIso > b.endISO) return false;
          if (inv.status !== "paid") return true;
          const paidIso = inv.paid_date ? toIsoCalendar(inv.paid_date) : "";
          return !paidIso || paidIso > b.endISO;
        })
        .map((inv) => Number(inv.amount) + Number(inv.tax_amount)),
    );
    arSparkRaw.push(Math.round(bucketOpenAr));
  }

  const ensureTwoPoints = (arr: number[], padPrefix = 0): number[] => {
    if (arr.length >= 2) return arr;
    if (arr.length === 1) return [padPrefix, arr[0]!];
    return [0, 0];
  };

  // Category breakdowns for selected period
  const revCatMap = new Map<string, number>();
  for (const inc of periodIncomeRows) {
    const cat = inc.category || "Other Income";
    revCatMap.set(cat, (revCatMap.get(cat) ?? 0) + Number(inc.amount));
  }
  const revTotalSafe = periodRevenue || 1;
  const revenueByCategory: CategoryTotal[] = [...revCatMap.entries()]
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount),
      share: (amount / revTotalSafe) * 100,
    }))
    .sort((a, b) => b.amount - a.amount);

  const expCatMap = new Map<string, number>();
  for (const exp of periodExpenseRows) {
    const cat = exp.category || "Miscellaneous";
    expCatMap.set(cat, (expCatMap.get(cat) ?? 0) + Number(exp.amount));
  }
  const expTotalSafe = periodExpenses || 1;
  const expensesByCategory: CategoryTotal[] = [...expCatMap.entries()]
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount),
      share: (amount / expTotalSafe) * 100,
    }))
    .sort((a, b) => b.amount - a.amount);

  const topIncomes: TopIncomeDriver[] = [...periodIncomeRows]
    .sort((a, b) => Number(b.amount) - Number(a.amount))
    .slice(0, 6)
    .map((inc) => ({
      id: inc.id,
      date: inc.iso,
      source: inc.source || inc.category,
      category: inc.category,
      amount: Math.round(Number(inc.amount)),
      isAccrued: inc.id.startsWith("accrued-"),
    }));

  const topExpenses: TopExpenseDriver[] = [...periodExpenseRows]
    .sort((a, b) => Number(b.amount) - Number(a.amount))
    .slice(0, 6)
    .map((exp) => ({
      id: exp.id,
      date: exp.iso,
      vendor: exp.vendor ?? exp.category,
      category: exp.category,
      amount: Math.round(Number(exp.amount)),
    }));

  // Monthly chart series scoped to active period (MTD shows 6M context with current month active)
  const anomalyMap = monthlyAnomalyMap(snapshot.expenses, now);
  const currentMonthKey = monthKey(now);
  const periodMonthCount =
    period === "12M"
      ? 12
      : period === "MTD"
        ? 6
        : Math.max(
            1,
            (now.getFullYear() - bounds.start.getFullYear()) * 12 +
              (now.getMonth() - bounds.start.getMonth()) +
              1,
          );
  const rawSeries = monthlySeries(
    effectiveSnap.incomes,
    effectiveSnap.expenses,
    periodMonthCount,
    now,
  );
  const monthlyChart: DashboardChartPoint[] = rawSeries.map((pt) => ({
    ...pt,
    inActivePeriod: period === "MTD" ? pt.key === currentMonthKey : true,
    anomalyPin: anomalyMap.get(pt.key),
  }));

  const cashBridge = computeCashBridge(
    snapshot,
    bridgeMonthKey ? { monthKey: bridgeMonthKey, basis } : { period, basis },
    now,
  );

  const anomalyPins = [...anomalyMap.values()].sort((a, b) => b.monthKey.localeCompare(a.monthKey));

  const bankCashBalance = Math.round(cashBalance(snapshot));
  let preBankIn = 0;
  let periodBankIn = 0;
  for (const inc of dedupeIncomes(snapshot.incomes)) {
    const iso = toIsoCalendar(inc.date);
    if (!iso) continue;
    const amt = Number(inc.amount);
    if (iso < bounds.startISO) preBankIn += amt;
    else if (iso <= bounds.endISO) periodBankIn += amt;
  }
  const bankOpeningCash = Math.round(baseOpening + preBankIn - prePeriodOutflows);
  const bankEndingInWindow = Math.round(bankOpeningCash + periodBankIn - periodExpenses);
  const bankCashDeltaPercent =
    Math.abs(bankOpeningCash) > 0
      ? round1(((bankEndingInWindow - bankOpeningCash) / Math.abs(bankOpeningCash)) * 100)
      : null;

  const bankCashSpark: number[] = [bankOpeningCash];
  let runningBank = bankOpeningCash;
  const bankIncomesNormalized = dedupeIncomes(snapshot.incomes)
    .map((inc) => ({ ...inc, iso: toIsoCalendar(inc.date) }))
    .filter((inc) => Boolean(inc.iso) && inc.iso >= bounds.startISO && inc.iso <= bounds.endISO);

  for (const b of buckets) {
    const bRev = sum(
      bankIncomesNormalized
        .filter((inc) => inc.iso >= b.startISO && inc.iso <= b.endISO)
        .map((inc) => Number(inc.amount)),
    );
    const bExp = sum(
      periodExpenseRows
        .filter((exp) => exp.iso >= b.startISO && exp.iso <= b.endISO)
        .map((exp) => Number(exp.amount)),
    );
    runningBank += bRev - bExp;
    bankCashSpark.push(Math.round(runningBank));
  }

  return {
    bounds,
    basis,
    bankCashBalance,
    bankCashDeltaPercent,
    bankCashSparkline: ensureTwoPoints(bankCashSpark, bankOpeningCash),
    endingCash,
    openingPeriodCash,
    periodNetCash,
    cashDeltaPercent,
    periodRevenue: Math.round(periodRevenue),
    priorRevenue: Math.round(priorRevenue),
    revenueDeltaPercent,
    periodExpenses: Math.round(periodExpenses),
    priorExpenses: Math.round(priorExpenses),
    expenseDeltaPercent,
    outstandingReceivables: Math.round(invSignals.outstanding),
    overdueReceivables: Math.round(invSignals.overdue),
    openInvoiceCount: invSignals.risks.length,
    overdueInvoiceCount,
    accruedOpenReceivables,
    sparklines: {
      cash: ensureTwoPoints(cashSpark, openingPeriodCash),
      revenue: ensureTwoPoints(revSparkRaw, 0),
      expenses: ensureTwoPoints(expSparkRaw, 0),
      receivables: ensureTwoPoints(arSparkRaw, arSparkRaw[0] ?? 0),
    },
    revenueByCategory,
    expensesByCategory,
    topIncomes,
    topExpenses,
    monthlyChart,
    cashBridge,
    anomalyPins,
  };
}
