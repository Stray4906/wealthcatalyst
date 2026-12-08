import { describe, expect, it } from "vitest";
import { buildAgentBriefing } from "../agents";
import { classifyCfoQuery, enrichReplyWithSnapshot, splitCfoCardFromContent } from "../chat-studio";
import type { Snapshot } from "../types";

const SAMPLE_SNAPSHOT: Snapshot = {
  business: {
    id: "biz-1",
    name: "Geosense Technologies Ltd",
    industry: "Geospatial & Surveying",
    gstin: "29AABCG7824K1Z2",
    currency: "INR",
    fiscal_year_start: 4,
    opening_cash_balance: 1_500_000,
    address: "Bengaluru",
  },
  customers: [
    {
      id: "cust-nhai",
      name: "NHAI (National Highways)",
      email: "billing@nhai.gov.in",
      phone: null,
      company: "NHAI",
      gstin: null,
      payment_terms_days: 60,
    },
  ],
  suppliers: [
    {
      id: "sup-aws",
      name: "Amazon Web Services (AWS)",
      email: null,
      phone: null,
      category: "Cloud & Infrastructure",
    },
  ],
  incomes: [
    {
      id: "inc-1",
      date: "2026-10-12",
      amount: 900_000,
      source: "Highway LiDAR Survey",
      category: "Service Revenue",
      customer_id: "cust-nhai",
      notes: null,
    },
    {
      id: "inc-2",
      date: "2026-11-14",
      amount: 1_100_000,
      source: "GIS Platform License",
      category: "Subscriptions",
      customer_id: "cust-nhai",
      notes: null,
    },
  ],
  expenses: [
    {
      id: "exp-1",
      date: "2026-10-15",
      amount: 120_000,
      vendor: "Amazon Web Services (AWS)",
      category: "Cloud & Infrastructure",
      payment_method: "Credit Card",
      supplier_id: "sup-aws",
      notes: null,
    },
    {
      id: "exp-2",
      date: "2026-11-18",
      amount: 145_000,
      vendor: "Amazon Web Services (AWS)",
      category: "Cloud & Infrastructure",
      payment_method: "Credit Card",
      supplier_id: "sup-aws",
      notes: null,
    },
  ],
  invoices: [
    {
      id: "inv-1",
      invoice_number: "GEO-104",
      customer_id: "cust-nhai",
      issue_date: "2026-09-20",
      due_date: "2026-11-01",
      amount: 400_000,
      tax_amount: 72_000,
      status: "overdue",
      paid_date: null,
    },
  ],
  inventory: [],
};

describe("chat-studio orchestration & enrichment", () => {
  const now = new Date(2026, 11, 8);
  const briefing = buildAgentBriefing(SAMPLE_SNAPSHOT, now);

  it("classifies queries across all 4 context views and specialist agents", () => {
    const runway = classifyCfoQuery("How is my cash flow and hiring runway looking?", briefing);
    expect(runway.contextView).toBe("runway");
    expect(runway.agents[0]?.name).toBe("Cash Flow Agent");

    const invoices = classifyCfoQuery("Which customers are likely to pay late?", briefing);
    expect(invoices.contextView).toBe("invoices");
    expect(invoices.agents.some((a) => a.name === "Invoice Agent")).toBe(true);

    const expenses = classifyCfoQuery("Where am I overspending this month?", briefing);
    expect(expenses.contextView).toBe("expenses");
    expect(expenses.agents.some((a) => a.name === "Expense Agent")).toBe(true);

    const overview = classifyCfoQuery(
      "What should I fix first to improve my health score?",
      briefing,
    );
    expect(overview.contextView).toBe("overview");
    expect(overview.agents.map((a) => a.name)).toContain("Tax Agent");
    expect(overview.agents.map((a) => a.name)).toContain("Advisor Agent");
  });

  it("strips streaming and completed cfo-card blocks safely without breaking plain markdown", () => {
    const partial = 'Cash flow looks strong.\n\n```cfo-card\n{"contextView":"runway';
    const splitPartial = splitCfoCardFromContent(partial);
    expect(splitPartial.markdown).toBe("Cash flow looks strong.");
    expect(splitPartial.isBuildingCard).toBe(true);
    expect(splitPartial.parsedCard).toBeNull();

    const invalidJson = "Plain markdown answer.\n\n```cfo-card\n{not-valid-json}\n```";
    const splitInvalid = splitCfoCardFromContent(invalidJson);
    expect(splitInvalid.markdown).toBe("Plain markdown answer.");
    expect(splitInvalid.isBuildingCard).toBe(false);
    expect(splitInvalid.parsedCard).toBeNull();

    const valid =
      'Summary ready.\n\n```cfo-card\n{"contextView":"invoices","citedInvoices":["GEO-104"],"metrics":[{"label":"Overdue","value":"₹4.7L","tone":"warning"}]}\n```';
    const splitValid = splitCfoCardFromContent(valid);
    expect(splitValid.markdown).toBe("Summary ready.");
    expect(splitValid.parsedCard?.contextView).toBe("invoices");
    expect(splitValid.parsedCard?.citedInvoices).toEqual(["GEO-104"]);
  });

  it("enriches plain markdown replies deterministically with grounded metrics and verified deep-links", () => {
    const enriched = enrichReplyWithSnapshot({
      rawContent:
        "Follow up on invoice GEO-104 from NHAI and audit Cloud & Infrastructure spend with Amazon Web Services.",
      userPrompt: "Which customers are likely to pay late?",
      snapshot: SAMPLE_SNAPSHOT,
      now,
    });

    expect(enriched.contextView).toBe("invoices");
    expect(enriched.metrics.length).toBe(4);
    expect(enriched.entityLinks.some((l) => l.kind === "invoice" && l.label === "GEO-104")).toBe(
      true,
    );
    expect(enriched.entityLinks.some((l) => l.kind === "vendor" && l.to === "/expenses")).toBe(
      true,
    );
    expect(enriched.entityLinks.some((l) => l.label.includes("FakeVendor"))).toBe(false);
  });
});
