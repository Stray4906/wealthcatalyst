import { cashBalance, cashFlowAgent, completedMonthlySeries, invoiceAgent } from "./agents";
import { monthKey, monthLabel, parseCalendarDate } from "./format";
import type { Snapshot } from "./types";

export type QueryTransactionsInput = {
  recordType?: "incomes" | "expenses" | "invoices" | "all";
  startDate?: string;
  endDate?: string;
  category?: string;
  counterparty?: string;
  status?: string;
  minAmount?: number;
  maxAmount?: number;
  limit?: number;
};

export type QueriedTransactionRow = {
  type: "income" | "expense" | "invoice";
  id: string;
  date: string;
  amount: number;
  category: string;
  counterparty: string;
  notes: string | null;
  status?: string;
  dueDate?: string;
};

export type QueryTransactionsResult = {
  currency: string;
  totalMatchingCount: number;
  returnedCount: number;
  totalMatchingAmount: number;
  totalsByType: {
    incomes: number;
    expenses: number;
    invoices: number;
  };
  rows: QueriedTransactionRow[];
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const round1 = (value: number) => Math.round(value * 10) / 10;

export function queryTransactions(
  snapshot: Snapshot,
  rawInput: QueryTransactionsInput = {},
): QueryTransactionsResult {
  const currency = snapshot.business?.currency ?? "INR";
  const recordType = rawInput.recordType ?? "all";
  const limit = clamp(Math.floor(Number(rawInput.limit ?? 20)) || 20, 1, 50);
  const categoryFilter = rawInput.category?.trim().toLowerCase() ?? "";
  const counterpartyFilter = rawInput.counterparty?.trim().toLowerCase() ?? "";
  const statusFilter = rawInput.status?.trim().toLowerCase() ?? "";
  const startDate = rawInput.startDate?.trim() ?? "";
  const endDate = rawInput.endDate?.trim() ?? "";
  const minAmount = typeof rawInput.minAmount === "number" ? rawInput.minAmount : null;
  const maxAmount = typeof rawInput.maxAmount === "number" ? rawInput.maxAmount : null;

  const customerNameById = new Map(snapshot.customers.map((c) => [c.id, c.name]));

  const candidates: QueriedTransactionRow[] = [];

  if (recordType === "all" || recordType === "incomes") {
    for (const inc of snapshot.incomes) {
      const customerName = inc.customer_id ? customerNameById.get(inc.customer_id) : undefined;
      const counterparty = customerName ? `${inc.source} (${customerName})` : inc.source;
      candidates.push({
        type: "income",
        id: inc.id,
        date: inc.date,
        amount: Number(inc.amount),
        category: inc.category,
        counterparty,
        notes: inc.notes ?? null,
      });
    }
  }

  if (recordType === "all" || recordType === "expenses") {
    for (const exp of snapshot.expenses) {
      candidates.push({
        type: "expense",
        id: exp.id,
        date: exp.date,
        amount: Number(exp.amount),
        category: exp.category,
        counterparty: exp.vendor ?? "Unknown vendor",
        notes: exp.notes ?? null,
      });
    }
  }

  if (recordType === "all" || recordType === "invoices") {
    for (const inv of snapshot.invoices) {
      const customerName =
        (inv.customer_id ? customerNameById.get(inv.customer_id) : undefined) ?? "Walk-in customer";
      candidates.push({
        type: "invoice",
        id: inv.id,
        date: inv.issue_date,
        dueDate: inv.due_date,
        status: inv.status,
        amount: Number(inv.amount) + Number(inv.tax_amount),
        category: "Receivable",
        counterparty: `${inv.invoice_number} · ${customerName}`,
        notes: inv.paid_date ? `Paid ${inv.paid_date}` : null,
      });
    }
  }

  const filtered = candidates.filter((row) => {
    if (startDate && row.date < startDate) return false;
    if (endDate && row.date > endDate) return false;
    if (categoryFilter && !row.category.toLowerCase().includes(categoryFilter)) return false;
    if (counterpartyFilter && !row.counterparty.toLowerCase().includes(counterpartyFilter)) {
      return false;
    }
    if (statusFilter) {
      if (row.type !== "invoice") return false;
      if ((row.status ?? "").toLowerCase() !== statusFilter) return false;
    }
    if (minAmount !== null && row.amount < minAmount) return false;
    if (maxAmount !== null && row.amount > maxAmount) return false;
    return true;
  });

  filtered.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);

  const totalsByType = {
    incomes: 0,
    expenses: 0,
    invoices: 0,
  };
  for (const row of filtered) {
    if (row.type === "income") totalsByType.incomes += row.amount;
    else if (row.type === "expense") totalsByType.expenses += row.amount;
    else totalsByType.invoices += row.amount;
  }

  const totalMatchingAmount = Math.round(
    totalsByType.incomes + totalsByType.expenses + totalsByType.invoices,
  );
  const rows = filtered.slice(0, limit);

  return {
    currency,
    totalMatchingCount: filtered.length,
    returnedCount: rows.length,
    totalMatchingAmount,
    totalsByType: {
      incomes: Math.round(totalsByType.incomes),
      expenses: Math.round(totalsByType.expenses),
      invoices: Math.round(totalsByType.invoices),
    },
    rows,
  };
}

export type SimulateScenarioInput = {
  horizonMonths?: number;
  monthlyRevenueChangePct?: number;
  monthlyExpenseChangePct?: number;
  monthlyDeltaRevenue?: number;
  monthlyDeltaExpense?: number;
  oneTimeCashDelta?: number;
  collectOverduePct?: number;
};

export type ScenarioMonthPoint = {
  label: string;
  baselineCash: number;
  scenarioCash: number;
  baselineRevenue: number;
  scenarioRevenue: number;
  baselineExpenses: number;
  scenarioExpenses: number;
  expectedReceivables: number;
};

export type SimulateScenarioResult = {
  currency: string;
  assumptions: Required<SimulateScenarioInput>;
  baseline: {
    startingCash: number;
    endingCash: number;
    averageMonthlyNet: number;
    runwayMonths: number | null;
  };
  scenario: {
    startingCashWithOneTime: number;
    endingCash: number;
    averageMonthlyNet: number;
    runwayMonths: number | null;
  };
  delta: {
    endingCashDelta: number;
    monthlyNetDelta: number;
    runwayDeltaMonths: number | null;
  };
  months: ScenarioMonthPoint[];
};

export function simulateCashflowScenario(
  snapshot: Snapshot,
  rawInput: SimulateScenarioInput = {},
  now: Date = new Date(),
): SimulateScenarioResult {
  const currency = snapshot.business?.currency ?? "INR";
  const horizonMonths = clamp(Math.round(Number(rawInput.horizonMonths ?? 3)) || 3, 1, 12);
  const monthlyRevenueChangePct = clamp(
    Number(rawInput.monthlyRevenueChangePct ?? 0) || 0,
    -95,
    500,
  );
  const monthlyExpenseChangePct = clamp(
    Number(rawInput.monthlyExpenseChangePct ?? 0) || 0,
    -95,
    500,
  );
  const monthlyDeltaRevenue = Number.isFinite(Number(rawInput.monthlyDeltaRevenue))
    ? Number(rawInput.monthlyDeltaRevenue)
    : 0;
  const monthlyDeltaExpense = Number.isFinite(Number(rawInput.monthlyDeltaExpense))
    ? Number(rawInput.monthlyDeltaExpense)
    : 0;
  const oneTimeCashDelta = Number.isFinite(Number(rawInput.oneTimeCashDelta))
    ? Number(rawInput.oneTimeCashDelta)
    : 0;
  const collectOverduePct = clamp(Number(rawInput.collectOverduePct ?? 0) || 0, 0, 100);

  const startingCash = Math.round(cashBalance(snapshot));
  const baselineForecast = cashFlowAgent(snapshot, horizonMonths, now);
  const invSignals = invoiceAgent(snapshot, now);

  // Build month keys matching cashFlowAgent's projection horizon
  const forecastKeys: string[] = [];
  for (let h = 1; h <= horizonMonths; h += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() + h, 1);
    forecastKeys.push(monthKey(d));
  }
  const forecastKeySet = new Set(forecastKeys);
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentKey = monthKey(now);

  // Reallocate overdue receivables without double-counting baseline scheduled AR
  const scenarioReceivablesByMonth = new Map<string, number>();
  const overdueFactor = collectOverduePct / 100;

  for (const risk of invSignals.risks) {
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

    if (risk.daysOverdue > 0 && overdueFactor > 0) {
      const acceleratedAmount = risk.amount * overdueFactor;
      const month1Key = forecastKeys[0];
      if (month1Key) {
        scenarioReceivablesByMonth.set(
          month1Key,
          (scenarioReceivablesByMonth.get(month1Key) ?? 0) + acceleratedAmount,
        );
      }
      const remainingAmount = risk.amount * (1 - overdueFactor);
      if (targetKey && forecastKeySet.has(targetKey) && remainingAmount > 0) {
        scenarioReceivablesByMonth.set(
          targetKey,
          (scenarioReceivablesByMonth.get(targetKey) ?? 0) + remainingAmount,
        );
      }
    } else if (targetKey && forecastKeySet.has(targetKey)) {
      scenarioReceivablesByMonth.set(
        targetKey,
        (scenarioReceivablesByMonth.get(targetKey) ?? 0) + risk.amount,
      );
    }
  }

  let runningScenario = startingCash;
  const months: ScenarioMonthPoint[] = [];

  for (let i = 0; i < baselineForecast.points.length; i += 1) {
    const basePoint = baselineForecast.points[i]!;
    const key = forecastKeys[i] ?? monthKey(new Date(now.getFullYear(), now.getMonth() + i + 1, 1));
    const scenarioRevenue = Math.max(
      0,
      Math.round(
        basePoint.predictedRevenue * (1 + monthlyRevenueChangePct / 100) + monthlyDeltaRevenue,
      ),
    );
    const scenarioExpenses = Math.max(
      0,
      Math.round(
        basePoint.predictedExpenses * (1 + monthlyExpenseChangePct / 100) + monthlyDeltaExpense,
      ),
    );
    const expectedReceivables = Math.round(scenarioReceivablesByMonth.get(key) ?? 0);
    const oneTime = i === 0 ? Math.round(oneTimeCashDelta) : 0;

    runningScenario += scenarioRevenue - scenarioExpenses + expectedReceivables + oneTime;

    months.push({
      label: basePoint.label || monthLabel(key),
      baselineCash: basePoint.cash,
      scenarioCash: Math.round(runningScenario),
      baselineRevenue: basePoint.predictedRevenue,
      scenarioRevenue,
      baselineExpenses: basePoint.predictedExpenses,
      scenarioExpenses,
      expectedReceivables,
    });
  }

  // Scenario net & runway calculation from adjusted historical completed months + forward projection
  const completed = completedMonthlySeries(snapshot.incomes, snapshot.expenses, now, 36);
  const adjustedHistoryNets = completed.map((p) => {
    const rev = Math.max(0, p.revenue * (1 + monthlyRevenueChangePct / 100) + monthlyDeltaRevenue);
    const exp = Math.max(0, p.expenses * (1 + monthlyExpenseChangePct / 100) + monthlyDeltaExpense);
    return rev - exp;
  });

  const scenarioProjectedNets = months.map((m) => m.scenarioRevenue - m.scenarioExpenses);
  const scenarioAverageMonthlyNet = adjustedHistoryNets.length
    ? Math.round(adjustedHistoryNets.reduce((a, b) => a + b, 0) / adjustedHistoryNets.length)
    : Math.round(
        scenarioProjectedNets.reduce((a, b) => a + b, 0) /
          Math.max(1, scenarioProjectedNets.length),
      );

  const histNegativeBurns = adjustedHistoryNets.filter((n) => n < 0).map((n) => Math.abs(n));
  const projectedNegativeBurns = scenarioProjectedNets.filter((n) => n < 0).map((n) => Math.abs(n));

  // If the scenario makes projected months burn even when history was positive, surface projected burn runway
  const scenarioBurn =
    projectedNegativeBurns.length > 0
      ? projectedNegativeBurns.reduce((a, b) => a + b, 0) / projectedNegativeBurns.length
      : histNegativeBurns.length > 0
        ? histNegativeBurns.reduce((a, b) => a + b, 0) / histNegativeBurns.length
        : 0;

  const startingCashWithOneTime = Math.round(startingCash + oneTimeCashDelta);
  const scenarioRunwayMonths =
    scenarioBurn > 0
      ? Math.max(0, round1(Math.max(0, startingCashWithOneTime) / scenarioBurn))
      : null;

  const baselineEndingCash =
    baselineForecast.points[baselineForecast.points.length - 1]?.cash ?? startingCash;
  const scenarioEndingCash = months[months.length - 1]?.scenarioCash ?? startingCashWithOneTime;

  const runwayDeltaMonths =
    baselineForecast.runwayMonths !== null && scenarioRunwayMonths !== null
      ? round1(scenarioRunwayMonths - baselineForecast.runwayMonths)
      : null;

  return {
    currency,
    assumptions: {
      horizonMonths,
      monthlyRevenueChangePct,
      monthlyExpenseChangePct,
      monthlyDeltaRevenue,
      monthlyDeltaExpense,
      oneTimeCashDelta,
      collectOverduePct,
    },
    baseline: {
      startingCash,
      endingCash: baselineEndingCash,
      averageMonthlyNet: baselineForecast.averageMonthlyNet,
      runwayMonths: baselineForecast.runwayMonths,
    },
    scenario: {
      startingCashWithOneTime,
      endingCash: scenarioEndingCash,
      averageMonthlyNet: scenarioAverageMonthlyNet,
      runwayMonths: scenarioRunwayMonths,
    },
    delta: {
      endingCashDelta: Math.round(scenarioEndingCash - baselineEndingCash),
      monthlyNetDelta: Math.round(scenarioAverageMonthlyNet - baselineForecast.averageMonthlyNet),
      runwayDeltaMonths,
    },
    months,
  };
}

export const GEMINI_CFO_FUNCTION_DECLARATIONS = [
  {
    name: "query_transactions",
    description:
      "Search and aggregate the organization's raw incomes, expenses, and invoices by date range, category, vendor/customer/source, invoice status, or amount bounds.",
    parameters: {
      type: "OBJECT",
      properties: {
        recordType: {
          type: "STRING",
          enum: ["incomes", "expenses", "invoices", "all"],
          description: "Which ledger table(s) to query. Defaults to 'all'.",
        },
        startDate: {
          type: "STRING",
          description: "Inclusive start date in YYYY-MM-DD format.",
        },
        endDate: {
          type: "STRING",
          description: "Inclusive end date in YYYY-MM-DD format.",
        },
        category: {
          type: "STRING",
          description: "Case-insensitive substring match on transaction category.",
        },
        counterparty: {
          type: "STRING",
          description:
            "Case-insensitive match on vendor, income source, customer name, or invoice number.",
        },
        status: {
          type: "STRING",
          enum: ["draft", "sent", "paid", "overdue", "cancelled"],
          description: "Filter invoices by status.",
        },
        minAmount: {
          type: "NUMBER",
          description: "Minimum transaction amount.",
        },
        maxAmount: {
          type: "NUMBER",
          description: "Maximum transaction amount.",
        },
        limit: {
          type: "INTEGER",
          description: "Maximum rows to return (1-50, default 20).",
        },
      },
    },
  },
  {
    name: "simulate_cashflow_scenario",
    description:
      "Run a deterministic what-if cash flow and runway simulation against the live ledger (e.g., hiring costs, revenue growth/drop, expense cuts, capital raise/capex, or accelerating overdue invoice collections).",
    parameters: {
      type: "OBJECT",
      properties: {
        horizonMonths: {
          type: "INTEGER",
          description: "Projection horizon in months (1-12, default 3).",
        },
        monthlyRevenueChangePct: {
          type: "NUMBER",
          description:
            "Percentage change applied to projected monthly revenue (e.g., 15 for +15%, -20 for -20%).",
        },
        monthlyExpenseChangePct: {
          type: "NUMBER",
          description: "Percentage change applied to projected monthly expenses.",
        },
        monthlyDeltaRevenue: {
          type: "NUMBER",
          description: "Fixed monthly recurring revenue change in workspace currency.",
        },
        monthlyDeltaExpense: {
          type: "NUMBER",
          description:
            "Fixed monthly recurring expense change (positive increases spend, negative reduces spend).",
        },
        oneTimeCashDelta: {
          type: "NUMBER",
          description: "One-time cash inflow (positive) or outlay (negative) in Month 1.",
        },
        collectOverduePct: {
          type: "NUMBER",
          description:
            "Percentage (0-100) of currently overdue invoices collected immediately in Month 1.",
        },
      },
    },
  },
] as const;

export function executeCfoTool(
  name: string,
  args: Record<string, unknown> | undefined,
  snapshot: Snapshot,
  now: Date = new Date(),
): Record<string, unknown> {
  if (name === "query_transactions") {
    return queryTransactions(snapshot, (args ?? {}) as QueryTransactionsInput) as unknown as Record<
      string,
      unknown
    >;
  }
  if (name === "simulate_cashflow_scenario") {
    return simulateCashflowScenario(
      snapshot,
      (args ?? {}) as SimulateScenarioInput,
      now,
    ) as unknown as Record<string, unknown>;
  }
  return { error: `Unknown tool: ${name}` };
}
