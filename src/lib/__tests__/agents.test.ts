import { describe, expect, it } from "vitest";
import {
  advisorAgent,
  applyAccountingBasis,
  buildDashboardTelemetry,
  cashBalance,
  cashFlowAgent,
  completedMonthlySeries,
  computeCashBridge,
  expenseAgent,
  getPeriodBounds,
  healthAgent,
  invoiceAgent,
  markInvoicePaid,
  monthlyAnomalyMap,
  mtdComparison,
  simulateScenario,
  taxAgent,
} from "../agents";
import { formatCurrency } from "../format";
import type { BusinessProfile, Expense, Income, Invoice, Snapshot } from "../types";

function makeBusiness(overrides: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    id: "biz-1",
    name: "Test Corp",
    industry: "SaaS / Technology",
    gstin: "29AABCG7824K1Z2",
    currency: "INR",
    fiscal_year_start: 4,
    opening_cash_balance: 0,
    address: "Bengaluru",
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    incomes: [],
    expenses: [],
    invoices: [],
    customers: [],
    suppliers: [],
    inventory: [],
    business: makeBusiness(),
    ...overrides,
  };
}

function makeIncome(id: string, date: string, amount: number, extra: Partial<Income> = {}): Income {
  return {
    id,
    date,
    amount,
    source: "Sales",
    category: "Service Revenue",
    customer_id: null,
    notes: null,
    ...extra,
  };
}

function makeExpense(
  id: string,
  date: string,
  amount: number,
  category = "Software",
  vendor: string | null = "Vendor A",
): Expense {
  return {
    id,
    date,
    amount,
    vendor,
    category,
    payment_method: "Bank Transfer",
    supplier_id: null,
    notes: null,
  };
}

function makeInvoice(id: string, overrides: Partial<Invoice> = {}): Invoice {
  return {
    id,
    invoice_number: `INV-${id}`,
    customer_id: "cust-1",
    issue_date: "2026-11-01",
    due_date: "2026-12-15",
    amount: 100_000,
    tax_amount: 18_000,
    status: "sent",
    paid_date: null,
    ...overrides,
  };
}

describe("Wealth Catalyst agent engine", () => {
  const NOW = new Date(2026, 11, 8, 12, 0, 0); // 2026-12-08

  describe("empty data handling", () => {
    it("produces deterministic, finite outputs with zero NaN on an empty snapshot", () => {
      const snap = makeSnapshot({ business: null });

      expect(cashBalance(snap)).toBe(0);

      const cash = cashFlowAgent(snap, 3, NOW);
      expect(cash.confidence).toBe(0);
      expect(cash.runwayMonths).toBeNull();
      expect(cash.averageMonthlyNet).toBe(0);
      expect(cash.seasonalityApplied).toBe(false);
      expect(cash.backtest.points).toEqual([]);
      expect(cash.backtest.mape).toBeNull();
      expect(cash.backtest.spendMape).toBeNull();
      expect(cash.backtest.revenueMape).toBeNull();
      expect(cash.history).toHaveLength(6);
      expect(cash.points).toHaveLength(3);
      for (const p of cash.points) {
        expect(Number.isFinite(p.cash)).toBe(true);
        expect(p.cash).toBe(0);
        expect(p.low).toBe(0);
        expect(p.high).toBe(0);
      }

      const exp = expenseAgent([], NOW);
      expect(exp.anomalies).toEqual([]);
      expect(exp.duplicates).toEqual([]);
      expect(exp.byCategory).toEqual([]);
      expect(exp.monthOverMonth).toBe(0);

      const inv = invoiceAgent(snap, NOW);
      expect(inv.outstanding).toBe(0);
      expect(inv.overdue).toBe(0);
      expect(inv.risks).toEqual([]);
      expect(inv.averageDelay).toBe(0);

      const tax = taxAgent(snap, NOW);
      expect(tax.gstCollected).toBe(0);
      expect(tax.gstCredit).toBe(0);
      expect(tax.gstPayable).toBe(0);
      expect(tax.advanceTaxEstimate).toBe(0);

      const health = healthAgent(snap, NOW);
      expect(Number.isFinite(health.score)).toBe(true);
      expect(advisorAgent(snap, NOW).length).toBeGreaterThan(0);
    });
  });

  describe("single-month data handling", () => {
    it("excludes current incomplete month from OLS when only current month exists", () => {
      const snap = makeSnapshot({
        incomes: [makeIncome("i1", "2026-12-03", 200_000)],
        expenses: [makeExpense("e1", "2026-12-04", 50_000)],
      });

      expect(cashBalance(snap)).toBe(150_000);
      expect(completedMonthlySeries(snap.incomes, snap.expenses, NOW)).toEqual([]);

      const cash = cashFlowAgent(snap, 3, NOW);
      expect(cash.averageMonthlyNet).toBe(0);
      expect(cash.confidence).toBe(0);
      expect(cash.backtest.points).toEqual([]);
      expect(cash.points[0]?.cash).toBe(150_000);
    });

    it("handles a single completed month without padding leading zeros into a fake slope", () => {
      const snap = makeSnapshot({
        incomes: [makeIncome("i1", "2026-11-10", 300_000)],
        expenses: [makeExpense("e1", "2026-11-12", 100_000)],
      });

      const completed = completedMonthlySeries(snap.incomes, snap.expenses, NOW);
      expect(completed).toHaveLength(1);
      expect(completed[0]?.key).toBe("2026-11");

      const cash = cashFlowAgent(snap, 3, NOW);
      expect(cash.averageMonthlyNet).toBe(200_000);
      expect(cash.backtest.points).toEqual([]);
      expect(cash.points[0]?.predictedRevenue).toBe(300_000);
      expect(cash.points[0]?.predictedExpenses).toBe(100_000);
      expect(cash.points[0]?.cash).toBe(400_000); // 200k balance + 200k net
      expect(Number.isFinite(cash.confidence)).toBe(true);
    });
  });

  describe("partial current-month MTD and OLS exclusion", () => {
    it("computes revenue and expense deltas on a true MTD vs prior MTD basis", () => {
      const incomes: Income[] = [
        // Prior month up to day 8: 100,000; later in Nov: 400,000 (total Nov = 500,000)
        makeIncome("nov-early", "2026-11-05", 100_000),
        makeIncome("nov-late", "2026-11-25", 400_000),
        // Current month up to day 8 (Dec 8): 125,000
        makeIncome("dec-early", "2026-12-06", 125_000),
      ];
      const expenses: Expense[] = [
        makeExpense("e-nov-1", "2026-11-03", 50_000),
        makeExpense("e-nov-2", "2026-11-28", 150_000),
        makeExpense("e-dec-1", "2026-12-04", 60_000),
      ];

      const revMtd = mtdComparison(incomes, NOW);
      expect(revMtd.cutoffDay).toBe(8);
      expect(revMtd.currentMtd).toBe(125_000);
      expect(revMtd.priorMtd).toBe(100_000);
      expect(revMtd.deltaPercent).toBeCloseTo(25, 5);

      const exp = expenseAgent(expenses, NOW);
      expect(exp.mtdSpend).toBe(60_000);
      expect(exp.priorMtdSpend).toBe(50_000);
      expect(exp.monthOverMonth).toBeCloseTo(20, 5);
    });

    it("clamps prior MTD cutoff day when prior month has fewer days (e.g. Mar 31 vs Feb)", () => {
      const mar31 = new Date(2026, 2, 31, 12, 0, 0);
      const incomes = [
        makeIncome("feb-28", "2026-02-28", 80_000),
        makeIncome("mar-31", "2026-03-31", 100_000),
      ];
      const cmp = mtdComparison(incomes, mar31);
      expect(cmp.priorMtd).toBe(80_000);
      expect(cmp.currentMtd).toBe(100_000);
      expect(cmp.deltaPercent).toBeCloseTo(25, 5);
    });

    it("excludes incomplete current month from OLS regression and backtesting", () => {
      const baseMonths = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
      const incomes = baseMonths.map((m, idx) =>
        makeIncome(`i-${m}`, `${m}-10`, 100_000 + idx * 10_000),
      );
      const expenses = baseMonths.map((m, idx) =>
        makeExpense(`e-${m}`, `${m}-12`, 50_000 + idx * 5_000),
      );

      const cleanSnap = makeSnapshot({ incomes, expenses });
      const cleanForecast = cashFlowAgent(cleanSnap, 3, NOW);

      // Add a tiny partial Dec income and huge Dec spike expense; OLS predictions must be unchanged
      const partialSnap = makeSnapshot({
        incomes: [...incomes, makeIncome("i-dec", "2026-12-02", 5_000)],
        expenses: [...expenses, makeExpense("e-dec", "2026-12-03", 900_000)],
      });
      const partialForecast = cashFlowAgent(partialSnap, 3, NOW);

      expect(partialForecast.averageMonthlyNet).toBe(cleanForecast.averageMonthlyNet);
      expect(partialForecast.points[0]?.predictedRevenue).toBe(
        cleanForecast.points[0]?.predictedRevenue,
      );
      expect(partialForecast.points[0]?.predictedExpenses).toBe(
        cleanForecast.points[0]?.predictedExpenses,
      );
      expect(partialForecast.backtest).toEqual(cleanForecast.backtest);
      expect(partialForecast.backtest.points).toHaveLength(4);
      expect(partialForecast.backtest.points.map((p) => p.key)).toEqual([
        "2026-08",
        "2026-09",
        "2026-10",
        "2026-11",
      ]);
      // Exact linear trend -> out-of-sample OLS backtest error should be 0%
      expect(partialForecast.backtest.spendMape).toBe(0);
      expect(partialForecast.backtest.revenueMape).toBe(0);
    });
  });

  describe("seasonality and AR coupling in cashFlowAgent", () => {
    it("applies seasonal multipliers when >= 12 completed months exist", () => {
      const incomes: Income[] = [];
      const expenses: Expense[] = [];
      // 14 completed months: Oct 2025..Nov 2026, with Jan/Feb boosted and Jul/Aug dipped
      for (let m = 14; m >= 1; m -= 1) {
        const d = new Date(NOW.getFullYear(), NOW.getMonth() - m, 10);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        const mult = d.getMonth() === 0 ? 1.5 : d.getMonth() === 1 ? 0.7 : 1.0;
        incomes.push(makeIncome(`i-${ym}`, `${ym}-10`, Math.round(200_000 * mult)));
        expenses.push(makeExpense(`e-${ym}`, `${ym}-12`, 100_000));
      }

      const forecast = cashFlowAgent(makeSnapshot({ incomes, expenses }), 3, NOW);
      expect(forecast.seasonalityApplied).toBe(true);
      // h=1 is Jan 2027 (1.5x season), h=2 is Feb 2027 (0.7x season)
      expect(forecast.points[0]!.predictedRevenue).toBeGreaterThan(
        forecast.points[1]!.predictedRevenue,
      );
    });

    it("shifts open receivables by predictedDelayDays into the right projection month", () => {
      const snap = makeSnapshot({
        customers: [
          {
            id: "cust-slow",
            name: "Slow Payer",
            email: null,
            phone: null,
            company: null,
            gstin: null,
            payment_terms_days: 30,
          },
        ],
        invoices: [
          // Historical paid invoice: paid 14 days after due date
          makeInvoice("paid-1", {
            customer_id: "cust-slow",
            issue_date: "2026-09-01",
            due_date: "2026-10-01",
            paid_date: "2026-10-15",
            status: "paid",
            amount: 100_000,
            tax_amount: 0,
          }),
          // Open invoice due 2027-01-25. With ~12-14d delay, collection lands in Feb 2027 (h=2), not Jan (h=1)!
          makeInvoice("open-1", {
            customer_id: "cust-slow",
            issue_date: "2026-12-01",
            due_date: "2027-01-25",
            status: "sent",
            amount: 250_000,
            tax_amount: 0,
          }),
        ],
      });

      const invSignals = invoiceAgent(snap, NOW);
      expect(invSignals.risks[0]?.predictedDelayDays).toBeGreaterThanOrEqual(10);

      const forecast = cashFlowAgent(snap, 3, NOW);
      expect(forecast.points[0]?.expectedReceivables).toBe(0); // Jan 2027
      expect(forecast.points[1]?.expectedReceivables).toBe(250_000); // Feb 2027
      expect(forecast.points[1]?.cash).toBe(250_000);
    });
  });

  describe("robust anomaly detection (Median + MAD) and duplicate detection", () => {
    it("detects medium anomalies even when a single massive spike is present", () => {
      const expenses: Expense[] = [
        makeExpense("n1", "2026-01-05", 950, "Cloud & Infrastructure", "AWS"),
        makeExpense("n2", "2026-02-05", 980, "Cloud & Infrastructure", "AWS"),
        makeExpense("n3", "2026-03-05", 1000, "Cloud & Infrastructure", "AWS"),
        makeExpense("n4", "2026-04-05", 1000, "Cloud & Infrastructure", "AWS"),
        makeExpense("n5", "2026-05-05", 1010, "Cloud & Infrastructure", "AWS"),
        makeExpense("n6", "2026-06-05", 1020, "Cloud & Infrastructure", "AWS"),
        makeExpense("n7", "2026-07-05", 1030, "Cloud & Infrastructure", "AWS"),
        makeExpense("n8", "2026-08-05", 1050, "Cloud & Infrastructure", "AWS"),
        makeExpense("med", "2026-09-05", 2000, "Cloud & Infrastructure", "AWS"),
        makeExpense("mega", "2026-10-05", 100_000, "Cloud & Infrastructure", "AWS"),
      ];

      const result = expenseAgent(expenses, NOW);
      const flaggedIds = result.anomalies.map((a) => a.id);
      expect(flaggedIds).toContain("mega");
      expect(flaggedIds).toContain("med");
      expect(result.anomalies[0]?.id).toBe("mega");
      expect(result.anomalies[0]?.expected).toBe(1015);
    });

    it("handles zero-MAD identical clusters gracefully without false positives or NaN", () => {
      const constantExpenses = [
        makeExpense("c1", "2026-08-01", 50_000, "Rent", "Landlord"),
        makeExpense("c2", "2026-09-01", 50_000, "Rent", "Landlord"),
        makeExpense("c3", "2026-10-01", 50_000, "Rent", "Landlord"),
        makeExpense("c4", "2026-11-01", 50_000, "Rent", "Landlord"),
      ];
      expect(expenseAgent(constantExpenses, NOW).anomalies).toEqual([]);

      const spikedRent = [
        ...constantExpenses,
        makeExpense("c5", "2026-12-01", 150_000, "Rent", "Landlord"),
      ];
      const spikedResult = expenseAgent(spikedRent, NOW);
      expect(spikedResult.anomalies).toHaveLength(1);
      expect(spikedResult.anomalies[0]?.id).toBe("c5");
      expect(spikedResult.anomalies[0]?.severity).toBe("high");
    });

    it("flags identical vendor + amount within 7 days and ignores > 7 days apart", () => {
      const expenses: Expense[] = [
        makeExpense("d1", "2026-11-01", 145_000, "Software", "Planet Labs"),
        makeExpense("d2", "2026-11-08", 145_000, "Software", " planet labs "), // 7 days -> duplicate
        makeExpense("ok1", "2026-10-01", 25_000, "Utilities", "Airtel"),
        makeExpense("ok2", "2026-10-09", 25_000, "Utilities", "Airtel"), // 8 days -> not duplicate
      ];

      const result = expenseAgent(expenses, NOW);
      expect(result.duplicates).toHaveLength(1);
      expect(result.duplicates[0]?.amount).toBe(145_000);
      expect(result.duplicates[0]?.dates).toEqual(["2026-11-01", "2026-11-08"]);
    });
  });

  describe("taxAgent FY quarters & ITC exclusions", () => {
    it("resolves Indian Apr-Mar FY quarters correctly including Q4 (Jan-Mar)", () => {
      const snap = makeSnapshot({
        business: makeBusiness({ fiscal_year_start: 4 }),
        incomes: [
          makeIncome("dec", "2026-12-20", 100_000), // Q3 FY2026-27
          makeIncome("jan", "2027-01-15", 200_000), // Q4 FY2026-27
          makeIncome("feb", "2027-02-10", 300_000), // Q4 FY2026-27
        ],
        expenses: [
          makeExpense("payroll", "2027-01-05", 200_000, "Payroll"), // ITC ineligible
          makeExpense("rent", "2027-01-06", 100_000, "Rent"), // ITC ineligible
          makeExpense("sw", "2027-02-01", 100_000, "Software"), // ITC eligible (18%)
        ],
      });

      const q4Date = new Date(2027, 1, 15, 12, 0, 0); // 2027-02-15
      const tax = taxAgent(snap, q4Date);

      expect(tax.quarterLabel).toBe("Q4 FY2026-27");
      // Quarter income = 200k + 300k = 500k -> 18% = 90k
      expect(tax.gstCollected).toBe(90_000);
      // Only Software (100k) is ITC-eligible -> 18% = 18k (Payroll & Rent excluded)
      expect(tax.gstCredit).toBe(18_000);
      expect(tax.gstPayable).toBe(72_000);
      expect(tax.nextFilingDate).toBe("2027-02-20");
      expect(tax.daysToFiling).toBe(5);
    });

    it("resolves Indian Apr-Mar FY quarters Q1 through Q4 correctly", () => {
      const biz = makeBusiness({ fiscal_year_start: 4 });
      expect(taxAgent(makeSnapshot({ business: biz }), new Date(2026, 3, 15)).quarterLabel).toBe(
        "Q1 FY2026-27",
      );
      expect(taxAgent(makeSnapshot({ business: biz }), new Date(2026, 6, 15)).quarterLabel).toBe(
        "Q2 FY2026-27",
      );
      expect(taxAgent(makeSnapshot({ business: biz }), new Date(2026, 9, 15)).quarterLabel).toBe(
        "Q3 FY2026-27",
      );
      expect(taxAgent(makeSnapshot({ business: biz }), new Date(2027, 2, 15)).quarterLabel).toBe(
        "Q4 FY2026-27",
      );
    });

    it("respects January calendar fiscal_year_start = 1", () => {
      const snap = makeSnapshot({
        business: makeBusiness({ fiscal_year_start: 1 }),
        incomes: [makeIncome("jan", "2027-01-15", 100_000)],
      });
      const tax = taxAgent(snap, new Date(2027, 1, 15, 12, 0, 0));
      expect(tax.quarterLabel).toBe("Q1 2027");
    });
  });

  describe("opening_cash_balance and paid invoice anti-double-counting", () => {
    it("includes opening_cash_balance in cashBalance and forecast history/projections", () => {
      const snap = makeSnapshot({
        business: makeBusiness({ opening_cash_balance: 500_000 }),
        incomes: [makeIncome("i1", "2026-11-10", 100_000)],
        expenses: [makeExpense("e1", "2026-11-12", 40_000)],
      });

      expect(cashBalance(snap)).toBe(560_000);
      const forecast = cashFlowAgent(snap, 3, NOW);
      // History backfill before Nov 2026 net (+60k) equals opening balance (500k)
      expect(forecast.history[forecast.history.length - 1]?.cash).toBe(560_000);
      expect(forecast.history[forecast.history.length - 3]?.cash).toBe(500_000);

      // Opening cash balance also feeds healthAgent liquidity score
      const noCashSnap = makeSnapshot({
        business: makeBusiness({ opening_cash_balance: 0 }),
        incomes: [makeIncome("i1", "2026-11-10", 40_000)],
        expenses: [makeExpense("e1", "2026-11-12", 600_000)],
      });
      const fundedSnap = makeSnapshot({
        business: makeBusiness({ opening_cash_balance: 2_000_000 }),
        incomes: [makeIncome("i1", "2026-11-10", 40_000)],
        expenses: [makeExpense("e1", "2026-11-12", 600_000)],
      });
      const noCashLiq = healthAgent(noCashSnap, NOW).components.find((c) => c.key === "liquidity");
      const fundedLiq = healthAgent(fundedSnap, NOW).components.find((c) => c.key === "liquidity");
      expect(fundedLiq!.score).toBeGreaterThan(noCashLiq!.score);
    });

    it("marks an invoice paid idempotently without double-counting revenue", () => {
      const openInvoice = makeInvoice("inv-101", {
        amount: 120_000,
        tax_amount: 21_600,
        status: "sent",
        due_date: "2026-12-20",
      });
      const initial = makeSnapshot({
        business: makeBusiness({ opening_cash_balance: 100_000 }),
        invoices: [openInvoice],
      });

      expect(cashBalance(initial)).toBe(100_000);
      expect(invoiceAgent(initial, NOW).outstanding).toBe(141_600);

      const paidOnce = markInvoicePaid(initial, "inv-101", "2026-12-08", NOW);
      expect(cashBalance(paidOnce)).toBe(220_000);
      expect(invoiceAgent(paidOnce, NOW).outstanding).toBe(0);
      expect(paidOnce.incomes).toHaveLength(1);

      // Re-marking an already paid invoice must not double-count
      const paidTwice = markInvoicePaid(paidOnce, "inv-101", "2026-12-08", NOW);
      expect(cashBalance(paidTwice)).toBe(220_000);
      expect(paidTwice.incomes).toHaveLength(1);

      // Even if a snapshot contains duplicate income rows referencing the same invoice_id, cashBalance deduplicates
      const duplicatedSnapshot: Snapshot = {
        ...paidOnce,
        incomes: [...paidOnce.incomes, { ...paidOnce.incomes[0]!, id: "dup-row" }],
      };
      expect(cashBalance(duplicatedSnapshot)).toBe(220_000);
    });
  });

  describe("USD vs INR formatting", () => {
    it("formats currency cleanly in formatCurrency and advisorAgent for USD and INR", () => {
      expect(formatCurrency(150_000, "INR")).toBe("₹1,50,000");
      expect(formatCurrency(150_000, "USD")).toBe("$150,000");

      const commonData = {
        incomes: [makeIncome("i1", "2026-10-10", 200_000), makeIncome("i2", "2026-11-10", 250_000)],
        expenses: [makeExpense("e1", "2026-11-12", 100_000)],
        invoices: [
          makeInvoice("late-1", {
            due_date: "2026-11-01",
            status: "overdue",
            amount: 50_000,
            tax_amount: 0,
          }),
        ],
      };

      const usdRecs = advisorAgent(
        makeSnapshot({ ...commonData, business: makeBusiness({ currency: "USD" }) }),
        NOW,
      );
      const usdText = usdRecs.map((r) => `${r.title} ${r.detail}`).join(" ");
      expect(usdText).toContain("$");
      expect(usdText).not.toContain("₹");
      expect(usdText).not.toContain("1,50,000");

      const inrRecs = advisorAgent(
        makeSnapshot({ ...commonData, business: makeBusiness({ currency: "INR" }) }),
        NOW,
      );
      const inrText = inrRecs.map((r) => `${r.title} ${r.detail}`).join(" ");
      expect(inrText).toContain("₹");
      expect(inrText).not.toContain("$");
    });
  });

  describe("simulateScenario", () => {
    function makeBurningSnapshot(startingCash: number, extra: Partial<Snapshot> = {}): Snapshot {
      // Completed months: 100k revenue, 200k expenses => -100k/mo burn.
      // Total net across 3 completed months = -300k, so set opening_cash_balance = startingCash + 300k
      return makeSnapshot({
        business: makeBusiness({ opening_cash_balance: startingCash + 300_000 }),
        incomes: [
          makeIncome("i-sep", "2026-09-10", 100_000),
          makeIncome("i-oct", "2026-10-10", 100_000),
          makeIncome("i-nov", "2026-11-10", 100_000),
        ],
        expenses: [
          makeExpense("e-sep", "2026-09-12", 200_000, "Payroll"),
          makeExpense("e-oct", "2026-10-12", 200_000, "Payroll"),
          makeExpense("e-nov", "2026-11-12", 200_000, "Payroll"),
        ],
        ...extra,
      });
    }

    it("matches baseline identically when all deltas are zero across 6 and 12 month horizons", () => {
      const snap = makeBurningSnapshot(800_000);

      for (const horizonMonths of [6, 12] as const) {
        const sim = simulateScenario(snap, { horizonMonths }, NOW);
        expect(sim.points).toHaveLength(horizonMonths);
        expect(sim.endingCashDelta).toBe(0);
        expect(sim.monthlyBurnDelta).toBe(0);
        expect(sim.runwayMonthsDelta).toBe(0);
        expect(sim.baselineRunwayMonths).toBe(8);
        expect(sim.simulatedRunwayMonths).toBe(8);
        for (const pt of sim.points) {
          expect(pt.simulatedCash).toBe(pt.baselineCash);
        }
      }
    });

    it("handles zero runway and flags immediate 1-month burn buffer breach", () => {
      const zeroCashSnap = makeBurningSnapshot(0);
      expect(cashBalance(zeroCashSnap)).toBe(0);

      const sim = simulateScenario(zeroCashSnap, { horizonMonths: 6 }, NOW);

      expect(sim.startingCash).toBe(0);
      expect(sim.baselineRunwayMonths).toBe(0);
      expect(sim.simulatedRunwayMonths).toBe(0);
      expect(sim.runwayMonthsDelta).toBe(0);
      expect(sim.criticalBufferCash).toBe(100_000);
      expect(sim.bufferBreachMonth).toBe(sim.points[0]?.label);
      expect(sim.points[0]?.simulatedCash).toBe(-100_000);
      expect(sim.points[5]?.simulatedCash).toBe(-600_000);
      expect(sim.lowestCashPoint.cash).toBe(-600_000);
      expect(sim.lowestCashPoint.monthIndex).toBe(6);
    });

    it("extends zero runway and defers or eliminates buffer breach on positive funding injection", () => {
      const zeroCashSnap = makeBurningSnapshot(0);

      // +600k bridge funding gives 6.0 months runway from 0 baseline
      const bridgeSim = simulateScenario(
        zeroCashSnap,
        { oneTimeCapexOrFunding: 600_000, horizonMonths: 6 },
        NOW,
      );
      expect(bridgeSim.baselineRunwayMonths).toBe(0);
      expect(bridgeSim.simulatedRunwayMonths).toBe(6);
      expect(bridgeSim.runwayMonthsDelta).toBe(6);
      expect(bridgeSim.endingCashDelta).toBe(600_000);
      expect(bridgeSim.points[0]?.simulatedCash).toBe(500_000);
      expect(bridgeSim.points[5]?.simulatedCash).toBe(0);
      // Months 1..5 stay >= 100k (1-month burn); Month 6 hits 0 < 100k
      expect(bridgeSim.bufferBreachMonth).toBe(bridgeSim.points[5]?.label);

      // +900k funding keeps cash >= 300k across all 6 months (no buffer breach)
      const safeSim = simulateScenario(
        zeroCashSnap,
        { oneTimeCapexOrFunding: 900_000, horizonMonths: 6 },
        NOW,
      );
      expect(safeSim.simulatedRunwayMonths).toBe(9);
      expect(safeSim.runwayMonthsDelta).toBe(9);
      expect(safeSim.lowestCashPoint.cash).toBe(300_000);
      expect(safeSim.bufferBreachMonth).toBeNull();
    });

    it("shifts open receivables and exposes cash troughs and runway loss under receivable delays", () => {
      const arSnap = makeBurningSnapshot(150_000, {
        customers: [
          {
            id: "cust-1",
            name: "Anchor Client",
            email: null,
            phone: null,
            company: null,
            gstin: null,
            payment_terms_days: 30,
          },
        ],
        invoices: [
          makeInvoice("open-m1", {
            customer_id: "cust-1",
            issue_date: "2026-12-01",
            due_date: "2026-12-20",
            status: "sent",
            amount: 300_000,
            tax_amount: 0,
          }),
        ],
      });

      // Baseline collects 300k AR in Month 1 -> 150k - 100k + 300k = 350k, crossing 0 at 4.5 mo
      // 45-day delay splits AR across Month 2 (150k) and Month 3 (150k), starving Month 1
      const delay45 = simulateScenario(arSnap, { receivableDelayDays: 45, horizonMonths: 6 }, NOW);
      expect(delay45.points[0]?.baselineReceivables).toBe(300_000);
      expect(delay45.points[0]?.simulatedReceivables).toBe(0);
      expect(delay45.points[1]?.simulatedReceivables).toBe(150_000);
      expect(delay45.points[2]?.simulatedReceivables).toBe(150_000);
      expect(delay45.points[0]?.simulatedCash).toBe(50_000);
      expect(delay45.points[0]?.baselineCash).toBe(350_000);
      expect(delay45.bufferBreachMonth).toBe(delay45.points[0]?.label);
      expect(delay45.lowestCashPoint.cash).toBeLessThan(delay45.points[0]!.baselineCash);

      // 90-day delay pushes AR to Month 4, causing cash to hit 0 mid-Month 2 (1.5 mo vs 4.5 mo baseline)
      const delay90 = simulateScenario(arSnap, { receivableDelayDays: 90, horizonMonths: 6 }, NOW);
      expect(delay90.baselineRunwayMonths).toBe(4.5);
      expect(delay90.simulatedRunwayMonths).toBe(1.5);
      expect(delay90.runwayMonthsDelta).toBe(-3);
      expect(delay90.points[3]?.simulatedReceivables).toBe(300_000);
    });

    it("combines hiring costs, revenue changes, OpEx cuts, and one-time capex accurately", () => {
      const snap = makeBurningSnapshot(1_000_000);
      // Baseline: rev 100k, exp 200k, net -100k.
      // Scenario: +50% rev (150k), 20% OpEx trim (160k) + 2 hires * 50k (100k) = 260k exp => net -110k.
      // One-time capex: -200k in Month 1.
      const sim = simulateScenario(
        snap,
        {
          newHiresCount: 2,
          costPerHireMonthly: 50_000,
          revenueDeltaPercent: 50,
          opexCutPercent: 20,
          oneTimeCapexOrFunding: -200_000,
          horizonMonths: 6,
        },
        NOW,
      );

      expect(sim.points[0]?.simulatedRevenue).toBe(150_000);
      expect(sim.points[0]?.simulatedExpenses).toBe(260_000);
      expect(sim.points[0]?.simulatedMonthlyNet).toBe(-110_000);
      expect(sim.monthlyBurnDelta).toBe(10_000);
      // Month 1 cash: 1,000,000 - 200,000 capex - 110,000 net = 690,000
      expect(sim.points[0]?.simulatedCash).toBe(690_000);
      // Month 6 cash: 1,000,000 - 200,000 - 6*110,000 = 140,000 vs baseline 400,000 => -260,000
      expect(sim.endingCashDelta).toBe(-260_000);
    });
  });

  describe("FP&A period bounds, accounting basis, cash bridge waterfall, and anomaly pins", () => {
    it("resolves MTD, QTD, FYTD, and 12M bounds accurately for Apr-Mar and Jan-Dec FYs", () => {
      // NOW = 2026-12-08
      const mtd = getPeriodBounds("MTD", 4, NOW);
      expect(mtd.startISO).toBe("2026-12-01");
      expect(mtd.endISO).toBe("2026-12-08");
      expect(mtd.priorStartISO).toBe("2026-11-01");
      expect(mtd.priorEndISO).toBe("2026-11-08");

      const qtd = getPeriodBounds("QTD", 4, NOW);
      expect(qtd.startISO).toBe("2026-10-01");
      expect(qtd.endISO).toBe("2026-12-08");
      expect(qtd.priorStartISO).toBe("2026-07-01");
      expect(qtd.priorEndISO).toBe("2026-09-07");

      const fytdIn = getPeriodBounds("FYTD", 4, NOW);
      expect(fytdIn.startISO).toBe("2026-04-01");
      expect(fytdIn.endISO).toBe("2026-12-08");

      const fytdCal = getPeriodBounds("FYTD", 1, NOW);
      expect(fytdCal.startISO).toBe("2026-01-01");

      const rolling12 = getPeriodBounds("12M", 4, NOW);
      expect(rolling12.startISO).toBe("2026-01-01");
      expect(rolling12.endISO).toBe("2026-12-08");
    });

    it("re-dates invoice-linked receipts and includes open billed invoices in accrual basis without double-counting", () => {
      const snap = makeSnapshot({
        incomes: [
          makeIncome("inc-linked", "2026-12-05", 200_000, { invoice_id: "inv-paid" }),
          makeIncome("inc-cash", "2026-12-02", 50_000),
        ],
        invoices: [
          makeInvoice("inv-paid", {
            issue_date: "2026-11-20",
            due_date: "2026-12-05",
            paid_date: "2026-12-05",
            status: "paid",
            amount: 200_000,
            tax_amount: 36_000,
          }),
          makeInvoice("inv-open", {
            issue_date: "2026-12-04",
            due_date: "2026-12-24",
            status: "sent",
            amount: 150_000,
            tax_amount: 27_000,
          }),
          makeInvoice("inv-draft", {
            issue_date: "2026-12-06",
            status: "draft",
            amount: 99_000,
            tax_amount: 0,
          }),
        ],
      });

      const cashTel = buildDashboardTelemetry(snap, "MTD", "cash", NOW);
      expect(cashTel.periodRevenue).toBe(250_000); // Dec 2 + Dec 5 cash receipts

      const accrualTel = buildDashboardTelemetry(snap, "MTD", "accrual", NOW);
      // Linked invoice shifts to Nov 20; Dec accrual includes Dec 2 cash (50k) + Dec 4 sent invoice (150k), excluding draft
      expect(accrualTel.periodRevenue).toBe(200_000);

      const accrualQtd = buildDashboardTelemetry(snap, "QTD", "accrual", NOW);
      // QTD (Oct-Dec) captures Nov 20 linked invoice (200k) + Dec 2 cash (50k) + Dec 4 open invoice (150k) = 400k (no double count!)
      expect(accrualQtd.periodRevenue).toBe(400_000);
      expect(applyAccountingBasis(snap, "accrual").incomes).toHaveLength(3);
    });

    it("computes the 6-step Cash Bridge waterfall deterministically and maintains exact algebraic identity", () => {
      const snap = makeSnapshot({
        business: makeBusiness({ opening_cash_balance: 500_000 }),
        incomes: [
          makeIncome("i-nov", "2026-11-10", 300_000),
          makeIncome("i-dec", "2026-12-04", 400_000),
        ],
        expenses: [
          makeExpense("e-nov", "2026-11-15", 100_000, "Payroll", "Staff"),
          makeExpense("e-dec-pay", "2026-12-01", 150_000, "Payroll", "Staff"),
          makeExpense("e-dec-rent", "2026-12-02", 50_000, "Rent", "Landlord"), // ITC ineligible
          makeExpense("e-dec-cloud", "2026-12-05", 100_000, "Cloud & Infrastructure", "AWS"), // ITC eligible
        ],
      });

      const bridge = computeCashBridge(snap, { period: "MTD", basis: "cash" }, NOW);
      // Opening = 500k + 300k - 100k = 700k
      expect(bridge.openingCash).toBe(700_000);
      expect(bridge.inflows).toBe(400_000);
      expect(bridge.payroll).toBe(150_000);
      expect(bridge.operatingSpend).toBe(150_000);
      // Est. GST = 18% of 400k (72k) - 18% of 100k AWS (18k) = 54k
      expect(bridge.estimatedGst).toBe(54_000);
      expect(bridge.ledgerClosingCash).toBe(800_000);
      expect(bridge.closingCash).toBe(746_000);
      expect(bridge.steps).toHaveLength(6);
      expect(bridge.steps[5]?.end).toBe(bridge.closingCash);
      expect(
        bridge.openingCash +
          bridge.inflows -
          bridge.payroll -
          bridge.operatingSpend -
          bridge.estimatedGst,
      ).toBe(bridge.closingCash);

      // Single-month waterfall bridge for 2026-11
      const novBridge = computeCashBridge(snap, { monthKey: "2026-11", basis: "cash" }, NOW);
      expect(novBridge.openingCash).toBe(500_000);
      expect(novBridge.inflows).toBe(300_000);
      expect(novBridge.payroll).toBe(100_000);
      expect(novBridge.operatingSpend).toBe(0);
    });

    it("handles empty snapshots safely in buildDashboardTelemetry and maps anomalies/duplicates onto months", () => {
      const emptyTel = buildDashboardTelemetry(
        makeSnapshot({ business: null }),
        "12M",
        "cash",
        NOW,
      );
      expect(emptyTel.bankCashBalance).toBe(0);
      expect(emptyTel.periodRevenue).toBe(0);
      expect(emptyTel.periodExpenses).toBe(0);
      expect(emptyTel.cashBridge.closingCash).toBe(0);
      expect(emptyTel.sparklines.cash.length).toBeGreaterThanOrEqual(2);
      expect(emptyTel.sparklines.revenue.every(Number.isFinite)).toBe(true);
      expect(emptyTel.anomalyPins).toEqual([]);

      const expenses: Expense[] = [
        makeExpense("s1", "2026-05-10", 20_000, "Equipment Maintenance", "Trimble"),
        makeExpense("s2", "2026-06-10", 21_000, "Equipment Maintenance", "Trimble"),
        makeExpense("s3", "2026-07-10", 19_500, "Equipment Maintenance", "Trimble"),
        makeExpense("s4", "2026-08-10", 20_500, "Equipment Maintenance", "Trimble"),
        makeExpense("anom", "2026-09-18", 250_000, "Equipment Maintenance", "Trimble"),
        makeExpense("dup1", "2026-11-10", 145_000, "Satellite Imagery", "Planet Labs"),
        makeExpense("dup2", "2026-11-13", 145_000, "Satellite Imagery", "Planet Labs"),
      ];

      const pinMap = monthlyAnomalyMap(expenses, NOW);
      expect(pinMap.get("2026-09")?.items[0]?.kind).toBe("anomaly");
      expect(pinMap.get("2026-09")?.items[0]?.vendor).toBe("Trimble");
      expect(pinMap.get("2026-11")?.items[0]?.kind).toBe("duplicate");
      expect(pinMap.get("2026-11")?.items[0]?.vendor).toBe("Planet Labs");
    });

    it("attaches actionable navigation targets including duplicate review and overdue invoices to advisorAgent", () => {
      const snap = makeSnapshot({
        incomes: [makeIncome("i1", "2026-11-10", 300_000)],
        expenses: [
          makeExpense("d1", "2026-11-10", 145_000, "Software", "Planet Labs"),
          makeExpense("d2", "2026-11-12", 145_000, "Software", "Planet Labs"),
        ],
        invoices: [
          makeInvoice("ov1", {
            due_date: "2026-11-01",
            status: "overdue",
            amount: 100_000,
            tax_amount: 18_000,
          }),
        ],
      });

      const recs = advisorAgent(snap, NOW);
      const collect = recs.find((r) => r.id === "collect");
      expect(collect?.to).toBe("/invoices");
      expect(collect?.search).toEqual({ status: "overdue" });
      expect(collect?.ctaLabel).toBe("Inspect overdue invoices");

      const dup = recs.find((r) => r.id === "duplicate");
      expect(dup?.to).toBe("/expenses");
      expect(dup?.search).toEqual({ q: "Planet Labs" });
      expect(dup?.ctaLabel).toBe("Review duplicate");
    });
  });
});
