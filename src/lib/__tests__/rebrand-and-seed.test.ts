import { afterEach, describe, expect, it, vi } from "vitest";
import {
  advisorAgent,
  cashBalance,
  cashFlowAgent,
  expenseAgent,
  healthAgent,
  invoiceAgent,
  monthlySeries,
  taxAgent,
} from "../agents";
import { formatPdfCurrency, sanitizePdfText } from "../format";
import { buildRows, parseCsv } from "../import";
import { localDb } from "../local-db";
import { buildFinancialBriefingPdf, buildProfitAndLossCsv } from "../report-export";
import { seedDemoData } from "../seed";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  getExpenseCategories,
  getIncomeCategories,
} from "../types";
import type { Snapshot } from "../types";

function installMockWindowStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
  vi.stubGlobal("window", { localStorage: storage });
  return map;
}

describe("industry category presets", () => {
  it("keeps industry-specific categories out of global defaults", () => {
    expect(EXPENSE_CATEGORIES).not.toContain("Drone Operations & Fuel");
    expect(EXPENSE_CATEGORIES).not.toContain("Satellite Imagery & Maps");
    expect(EXPENSE_CATEGORIES).not.toContain("Sensor Hardware & Spares");
    expect(INCOME_CATEGORIES).not.toContain("Drone Surveying & LiDAR");
    expect(INCOME_CATEGORIES).not.toContain("GIS Analytics Platform");
    expect(INCOME_CATEGORIES).not.toContain("Geotechnical Monitoring");
    expect(INCOME_CATEGORIES).not.toContain("Satellite Data Processing");
  });

  it("exposes industry-specific categories when business_profiles.industry matches", () => {
    const geoExpenses = getExpenseCategories("Geospatial & Surveying");
    const geoIncome = getIncomeCategories("Geospatial & Surveying");
    expect(geoExpenses).toContain("Drone Operations & Fuel");
    expect(geoExpenses).toContain("Satellite Imagery & Maps");
    expect(geoIncome).toContain("Drone Surveying & LiDAR");
    expect(geoIncome).toContain("GIS Analytics Platform");

    const retailExpenses = getExpenseCategories("Retail");
    expect(retailExpenses).toEqual(EXPENSE_CATEGORIES);
  });

  it("maps imported rows using industry-specific category presets when present", () => {
    const csv = parseCsv(
      "Date,Amount,Category\n2026-10-01,50000,Drone Operations & Fuel",
      "test.csv",
    );
    const genericRes = buildRows(
      csv,
      "expenses",
      { date: "Date", amount: "Amount", category: "Category" },
      "Retail",
    );
    expect(genericRes.valid[0]?.["category"]).toBe("Miscellaneous");

    const geoRes = buildRows(
      csv,
      "expenses",
      { date: "Date", amount: "Amount", category: "Category" },
      "Geospatial & Surveying",
    );
    expect(geoRes.valid[0]?.["category"]).toBe("Drone Operations & Fuel");
  });
});

describe("deterministic seedDemoData and localDb key", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes to wealthcatalyst-local-db and generates identical financial numbers across reloads", async () => {
    const storageMap = installMockWindowStorage();

    await seedDemoData({ mode: "sandbox", organizationId: null, userId: null });
    expect(Array.from(storageMap.keys())).toEqual(["wealthcatalyst-local-db"]);

    const run1Incomes = (
      (await localDb.from("incomes").select("*")).data as Record<string, unknown>[]
    ).map((r) => ({ date: r["date"], amount: r["amount"], category: r["category"] }));
    const run1Expenses = (
      (await localDb.from("expenses").select("*")).data as Record<string, unknown>[]
    ).map((r) => ({ date: r["date"], amount: r["amount"], category: r["category"] }));
    const run1Invoices = (
      (await localDb.from("invoices").select("*")).data as Record<string, unknown>[]
    ).map((r) => ({
      invoice_number: r["invoice_number"],
      issue_date: r["issue_date"],
      due_date: r["due_date"],
      amount: r["amount"],
      paid_date: r["paid_date"],
    }));
    const run1Profile = (await localDb.from("business_profiles").select("*").maybeSingle())
      .data as Record<string, unknown> | null;

    expect(run1Profile?.["industry"]).toBe("Geospatial & Surveying");

    // Seed a second time cleanly and assert byte-for-byte identical amounts & dates
    await seedDemoData({ mode: "sandbox", organizationId: null, userId: null });

    const run2Incomes = (
      (await localDb.from("incomes").select("*")).data as Record<string, unknown>[]
    ).map((r) => ({ date: r["date"], amount: r["amount"], category: r["category"] }));
    const run2Expenses = (
      (await localDb.from("expenses").select("*")).data as Record<string, unknown>[]
    ).map((r) => ({ date: r["date"], amount: r["amount"], category: r["category"] }));
    const run2Invoices = (
      (await localDb.from("invoices").select("*")).data as Record<string, unknown>[]
    ).map((r) => ({
      invoice_number: r["invoice_number"],
      issue_date: r["issue_date"],
      due_date: r["due_date"],
      amount: r["amount"],
      paid_date: r["paid_date"],
    }));

    expect(run2Incomes).toEqual(run1Incomes);
    expect(run2Expenses).toEqual(run1Expenses);
    expect(run2Invoices).toEqual(run1Invoices);
  });
});

describe("reports CSV and PDF generation", () => {
  it("formats PDF currency with ISO codes and sanitizes rupee symbols", () => {
    expect(formatPdfCurrency(650_000, "INR")).toBe("INR 6,50,000");
    expect(formatPdfCurrency(-125_000, "INR")).toBe("-INR 1,25,000");
    expect(formatPdfCurrency(150_000, "USD")).toBe("USD 150,000");
    expect(sanitizePdfText("Chase ₹6,50,000 overdue")).toBe("Chase INR 6,50,000 overdue");
  });

  it("builds valid CSV and Wealth Catalyst obsidian/gold PDF without broken ₹ glyphs", () => {
    const snap: Snapshot = {
      business: {
        id: "b1",
        name: "Acme Robotics Pvt Ltd",
        industry: "Manufacturing",
        gstin: "29AABCA1234K1Z2",
        currency: "INR",
        fiscal_year_start: 4,
        opening_cash_balance: 500_000,
        address: "Bengaluru",
      },
      customers: [
        {
          id: "c1",
          name: "Global Infra",
          email: null,
          phone: null,
          company: "Global Infra Ltd",
          gstin: null,
          payment_terms_days: 30,
        },
      ],
      suppliers: [],
      inventory: [],
      incomes: [
        {
          id: "i1",
          date: "2026-10-10",
          amount: 950_000,
          source: "Contract A",
          category: "Service Revenue",
          customer_id: "c1",
          notes: null,
        },
        {
          id: "i2",
          date: "2026-11-10",
          amount: 1_100_000,
          source: "Contract B",
          category: "Product Sales",
          customer_id: "c1",
          notes: null,
        },
      ],
      expenses: [
        {
          id: "e1",
          date: "2026-10-15",
          amount: 300_000,
          vendor: "Staff",
          category: "Payroll",
          payment_method: "Bank Transfer",
          supplier_id: null,
          notes: null,
        },
        {
          id: "e2",
          date: "2026-11-15",
          amount: 450_000,
          vendor: "Vendor",
          category: "Software",
          payment_method: "Bank Transfer",
          supplier_id: null,
          notes: null,
        },
      ],
      invoices: [
        {
          id: "inv-1",
          invoice_number: "INV-1001",
          customer_id: "c1",
          issue_date: "2026-10-01",
          due_date: "2026-11-01",
          amount: 650_000,
          tax_amount: 117_000,
          status: "overdue",
          paid_date: null,
        },
      ],
    };

    const now = new Date(2026, 11, 8, 12, 0, 0);
    const series = monthlySeries(snap.incomes, snap.expenses, 12, now);
    const report = {
      series,
      revenue: series.reduce((s, m) => s + m.revenue, 0),
      expenses: series.reduce((s, m) => s + m.expenses, 0),
      health: healthAgent(snap, now),
      cash: cashFlowAgent(snap, 3, now),
      invoices: invoiceAgent(snap, now),
      expense: expenseAgent(snap.expenses, now),
      tax: taxAgent(snap, now),
      recs: advisorAgent(snap, now),
      balance: cashBalance(snap),
    };

    const csv = buildProfitAndLossCsv(report.series);
    expect(csv).toContain("Month,Revenue,Expenses,Profit");
    expect(csv.split("\n").length).toBe(13);

    const doc = buildFinancialBriefingPdf({
      report,
      businessName: snap.business!.name,
      currency: "INR",
      generatedAt: now,
    });
    const pdfRaw = doc.output("datauristring");
    expect(pdfRaw.startsWith("data:application/pdf")).toBe(true);

    // Inspect uncompressed PDF stream bytes
    const pdfText = doc.output();
    expect(pdfText).toContain("Wealth Catalyst");
    expect(pdfText).toContain("INR ");
    expect(pdfText).not.toContain("₹");
    // Ensure old emerald header RGB (16/255=0.063, 94/255=0.369, 74/255=0.290) is not present
    expect(pdfText).not.toContain("0.062745 0.368627 0.290196");
    // Ensure obsidian/gold RGB values appear
    expect(pdfText).toContain("0.831"); // 212/255 gold accent
  });

  it("generates CSV and PDF cleanly from the full deterministic seeded dataset", async () => {
    installMockWindowStorage();
    await seedDemoData({ mode: "sandbox", organizationId: null, userId: null });

    const [incomesRes, expensesRes, invoicesRes, customersRes, suppliersRes, inventoryRes, bizRes] =
      await Promise.all([
        localDb.from("incomes").select("*"),
        localDb.from("expenses").select("*"),
        localDb.from("invoices").select("*"),
        localDb.from("customers").select("*"),
        localDb.from("suppliers").select("*"),
        localDb.from("inventory_items").select("*"),
        localDb.from("business_profiles").select("*").maybeSingle(),
      ]);

    const seededSnap = {
      incomes: incomesRes.data ?? [],
      expenses: expensesRes.data ?? [],
      invoices: invoicesRes.data ?? [],
      customers: customersRes.data ?? [],
      suppliers: suppliersRes.data ?? [],
      inventory: inventoryRes.data ?? [],
      business: bizRes.data ?? null,
    } as unknown as Snapshot;

    const series = monthlySeries(seededSnap.incomes, seededSnap.expenses, 12);
    const report = {
      series,
      revenue: series.reduce((s, m) => s + m.revenue, 0),
      expenses: series.reduce((s, m) => s + m.expenses, 0),
      health: healthAgent(seededSnap),
      cash: cashFlowAgent(seededSnap),
      invoices: invoiceAgent(seededSnap),
      expense: expenseAgent(seededSnap.expenses),
      tax: taxAgent(seededSnap),
      recs: advisorAgent(seededSnap),
      balance: cashBalance(seededSnap),
    };

    const csv = buildProfitAndLossCsv(report.series);
    expect(csv.startsWith("Month,Revenue,Expenses,Profit\n")).toBe(true);
    expect(csv.split("\n")).toHaveLength(13);

    const doc = buildFinancialBriefingPdf({
      report,
      businessName: seededSnap.business?.name ?? "Your business",
      currency: seededSnap.business?.currency ?? "INR",
    });
    const pdfText = doc.output();
    expect(pdfText).toContain("Wealth Catalyst");
    expect(pdfText).toContain("INR ");
    expect(pdfText).not.toContain("₹");
    expect(pdfText).not.toContain("0.062745 0.368627 0.290196");
  });
});
