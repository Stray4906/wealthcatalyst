import { describe, expect, it } from "vitest";
import { queryTransactions, simulateCashflowScenario } from "../cfo-tools";
import type { BusinessProfile, Expense, Income, Invoice, Snapshot } from "../types";

function makeBusiness(overrides: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    id: "biz-1",
    name: "Test Corp",
    industry: "SaaS / Technology",
    gstin: "29AABCG7824K1Z2",
    currency: "INR",
    fiscal_year_start: 4,
    opening_cash_balance: 500_000,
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
    source: "Client Retainer",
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
  vendor: string | null = "AWS",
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
    issue_date: "2026-10-01",
    due_date: "2026-11-01",
    amount: 100_000,
    tax_amount: 18_000,
    status: "sent",
    paid_date: null,
    ...overrides,
  };
}

describe("queryTransactions tool", () => {
  const snap = makeSnapshot({
    customers: [
      {
        id: "cust-1",
        name: "NHAI",
        email: null,
        phone: null,
        company: "NHAI",
        gstin: null,
        payment_terms_days: 60,
      },
    ],
    incomes: [
      makeIncome("inc-1", "2026-11-10", 300_000, { customer_id: "cust-1", source: "Milestone 1" }),
      makeIncome("inc-2", "2026-10-15", 150_000, { category: "Consulting", source: "Advisory" }),
    ],
    expenses: [
      makeExpense("exp-1", "2026-11-12", 120_000, "Cloud & Infrastructure", "Amazon Web Services"),
      makeExpense("exp-2", "2026-10-05", 45_000, "Payroll", "Company Payroll"),
    ],
    invoices: [
      makeInvoice("inv-1", {
        invoice_number: "GEO-101",
        status: "overdue",
        amount: 200_000,
        tax_amount: 36_000,
      }),
      makeInvoice("inv-2", {
        invoice_number: "GEO-102",
        status: "paid",
        amount: 100_000,
        tax_amount: 18_000,
        paid_date: "2026-11-02",
      }),
    ],
  });

  it("filters by recordType, date range, counterparty, and status", () => {
    const awsExpenses = queryTransactions(snap, {
      recordType: "expenses",
      counterparty: "amazon",
      startDate: "2026-11-01",
    });
    expect(awsExpenses.totalMatchingCount).toBe(1);
    expect(awsExpenses.totalsByType.expenses).toBe(120_000);
    expect(awsExpenses.rows[0]?.id).toBe("exp-1");

    const overdue = queryTransactions(snap, {
      recordType: "invoices",
      status: "overdue",
    });
    expect(overdue.totalMatchingCount).toBe(1);
    expect(overdue.totalsByType.invoices).toBe(236_000);
    expect(overdue.rows[0]?.counterparty).toContain("NHAI");
  });

  it("matches customer name across incomes and enforces amount bounds", () => {
    const res = queryTransactions(snap, {
      counterparty: "nhai",
      minAmount: 250_000,
    });
    expect(res.totalMatchingCount).toBe(1);
    expect(res.rows[0]?.id).toBe("inc-1");
  });
});

describe("simulateCashflowScenario tool", () => {
  const NOW = new Date(2026, 11, 8, 12, 0, 0); // 2026-12-08

  const steadySnap = makeSnapshot({
    business: makeBusiness({ opening_cash_balance: 1_000_000 }),
    incomes: [
      makeIncome("i-aug", "2026-08-10", 300_000),
      makeIncome("i-sep", "2026-09-10", 300_000),
      makeIncome("i-oct", "2026-10-10", 300_000),
      makeIncome("i-nov", "2026-11-10", 300_000),
    ],
    expenses: [
      makeExpense("e-aug", "2026-08-12", 250_000, "Payroll"),
      makeExpense("e-sep", "2026-09-12", 250_000, "Payroll"),
      makeExpense("e-oct", "2026-10-12", 250_000, "Payroll"),
      makeExpense("e-nov", "2026-11-12", 250_000, "Payroll"),
    ],
  });

  it("matches baseline identically when scenario deltas are zero", () => {
    const sim = simulateCashflowScenario(steadySnap, { horizonMonths: 3 }, NOW);
    expect(sim.delta.endingCashDelta).toBe(0);
    expect(sim.delta.monthlyNetDelta).toBe(0);
    expect(sim.baseline.runwayMonths).toBeNull();
    expect(sim.scenario.runwayMonths).toBeNull();
    expect(sim.months).toHaveLength(3);
  });

  it("computes runway impact when adding recurring hiring costs", () => {
    // Baseline net = +50k/mo; adding +250k/mo expense flips net to -200k/mo
    const sim = simulateCashflowScenario(
      steadySnap,
      { horizonMonths: 3, monthlyDeltaExpense: 250_000 },
      NOW,
    );
    expect(sim.baseline.averageMonthlyNet).toBe(50_000);
    expect(sim.scenario.averageMonthlyNet).toBe(-200_000);
    expect(sim.delta.monthlyNetDelta).toBe(-250_000);
    expect(sim.delta.endingCashDelta).toBe(-750_000);
    // Starting cash = 1,000,000 + (4 * 50,000) = 1,200,000 -> at 200k/mo burn = 6.0 months runway
    expect(sim.scenario.runwayMonths).toBe(6);
  });

  it("applies revenue percentage lift and one-time capital injection", () => {
    const sim = simulateCashflowScenario(
      steadySnap,
      {
        horizonMonths: 6,
        monthlyRevenueChangePct: 20,
        oneTimeCashDelta: 500_000,
      },
      NOW,
    );
    expect(sim.months).toHaveLength(6);
    // +60k/mo for 6 months (+360k) + 500k one-time = +860k ending cash delta
    expect(sim.delta.endingCashDelta).toBe(860_000);
    expect(sim.scenario.startingCashWithOneTime).toBe(1_700_000);
  });

  it("accelerates overdue receivables into Month 1 without double-counting", () => {
    const arSnap = makeSnapshot({
      business: makeBusiness({ opening_cash_balance: 500_000 }),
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
        // Historical paid invoice: paid 45 days after due date so baseline pushes open overdue AR into Jan/Feb
        makeInvoice("paid-hist", {
          customer_id: "cust-slow",
          issue_date: "2026-08-01",
          due_date: "2026-09-01",
          paid_date: "2026-10-16",
          status: "paid",
          amount: 100_000,
          tax_amount: 0,
        }),
        // Overdue invoice (due 2026-11-20, 18 days overdue on 2026-12-08)
        makeInvoice("overdue-1", {
          customer_id: "cust-slow",
          issue_date: "2026-10-20",
          due_date: "2026-11-20",
          status: "overdue",
          amount: 200_000,
          tax_amount: 0,
        }),
      ],
    });

    const sim = simulateCashflowScenario(arSnap, { horizonMonths: 3, collectOverduePct: 100 }, NOW);

    const totalScenarioReceivables = sim.months.reduce((s, m) => s + m.expectedReceivables, 0);
    expect(sim.months[0]?.expectedReceivables).toBe(200_000);
    expect(totalScenarioReceivables).toBe(200_000);
    expect(sim.scenario.endingCash).toBe(700_000);
    expect(sim.delta.endingCashDelta).toBe(0);
  });
});
