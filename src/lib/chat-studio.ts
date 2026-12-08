import { z } from "zod";
import { buildAgentBriefing, type ScenarioParams } from "./agents";
import type { SimulateScenarioResult } from "./cfo-tools";
import { formatCurrency } from "./format";
import type { Snapshot } from "./types";

export type ContextCanvasView = "overview" | "runway" | "invoices" | "expenses";

export type SpecialistAgentId = "cash_flow" | "expense" | "invoice" | "tax" | "advisor" | "health";

export type RoutingAgentTone = "nominal" | "attention" | "critical";

export type RoutingAgentSignal = {
  id: SpecialistAgentId;
  name: string;
  role: string;
  signal: string;
  tone: RoutingAgentTone;
  status: "supplying" | "active" | "done";
};

export type AgentToolStep = {
  id: string;
  tool: "query_transactions" | "simulate_cashflow_scenario";
  agentId: SpecialistAgentId;
  label: string;
  status: "running" | "done";
  summary?: string | undefined;
};

export type AgentTraceState = {
  contextView: ContextCanvasView;
  phase: "orchestrating" | "streaming" | "complete";
  agents: RoutingAgentSignal[];
  tools: AgentToolStep[];
  simulation?: SimulateScenarioResult | undefined;
};

export type CfoStreamMeta =
  | {
      type: "routing";
      phase: "orchestrating";
      contextView: ContextCanvasView;
      agents: RoutingAgentSignal[];
    }
  | {
      type: "tool_call";
      tool: "query_transactions" | "simulate_cashflow_scenario";
      agentId: SpecialistAgentId;
      label: string;
      args?: Record<string, unknown> | undefined;
    }
  | {
      type: "tool_result";
      tool: "query_transactions" | "simulate_cashflow_scenario";
      agentId: SpecialistAgentId;
      summary: string;
      contextView?: ContextCanvasView | undefined;
      simulation?: SimulateScenarioResult | undefined;
    }
  | {
      type: "complete";
      contextView: ContextCanvasView;
      agents: RoutingAgentSignal[];
    };

export const CfoMetricPillSchema = z.object({
  label: z.string().trim().min(1).max(40),
  value: z.string().trim().min(1).max(40),
  tone: z.enum(["neutral", "positive", "negative", "warning"]).optional(),
});

export const CfoScenarioParamsSchema = z.object({
  newHiresCount: z.number().min(0).max(100).optional(),
  costPerHireMonthly: z.number().min(0).max(100_000_000).optional(),
  revenueDeltaPercent: z.number().min(-95).max(500).optional(),
  opexCutPercent: z.number().min(-100).max(95).optional(),
  receivableDelayDays: z.number().min(0).max(365).optional(),
  oneTimeCapexOrFunding: z.number().min(-1_000_000_000).max(1_000_000_000).optional(),
  horizonMonths: z.union([z.literal(6), z.literal(12)]).optional(),
});

export const CfoStructuredCardSchema = z.object({
  contextView: z.enum(["overview", "runway", "invoices", "expenses"]).optional(),
  agents: z.array(z.string().trim().min(1).max(40)).max(6).optional(),
  metrics: z.array(CfoMetricPillSchema).max(6).optional(),
  citedInvoices: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  citedVendors: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  citedCustomers: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  citedCategories: z.array(z.string().trim().min(1).max(60)).max(6).optional(),
  scenarioParams: CfoScenarioParamsSchema.optional(),
});

export type CfoStructuredCard = z.infer<typeof CfoStructuredCardSchema>;
export type MetricPill = {
  label: string;
  value: string;
  tone: "neutral" | "positive" | "negative" | "warning";
};

export type EntityDeepLink = {
  id: string;
  kind: "invoice" | "customer" | "vendor" | "category";
  label: string;
  detail?: string | undefined;
  to: "/invoices" | "/expenses";
  search: Record<string, string>;
};

export type ScenarioLinkSearch = {
  hires?: number | undefined;
  hireCost?: number | undefined;
  revPct?: number | undefined;
  opexCutPct?: number | undefined;
  delayDays?: number | undefined;
  oneTime?: number | undefined;
  horizon?: 6 | 12 | undefined;
};

export type StudioMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  trace?: AgentTraceState | undefined;
  contextView?: ContextCanvasView | undefined;
};

export type ChatThread = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  contextView: ContextCanvasView;
  messages: StudioMessage[];
};

export type AgentBriefing = ReturnType<typeof buildAgentBriefing>;

const AGENT_META: Record<SpecialistAgentId, { name: string; role: string }> = {
  cash_flow: { name: "Cash Flow Agent", role: "Runway & liquidity forecasting" },
  expense: { name: "Expense Agent", role: "Outlier & duplicate surveillance" },
  invoice: { name: "Invoice Agent", role: "Receivables & delay risk" },
  tax: { name: "Tax Agent", role: "GST liability & filing readiness" },
  advisor: { name: "Advisor Agent", role: "Executive capital allocation" },
  health: { name: "Health Agent", role: "Composite 5-factor score" },
};

function buildAgentSignal(
  id: SpecialistAgentId,
  briefing: AgentBriefing | null | undefined,
  status: "supplying" | "active" | "done" = "supplying",
): RoutingAgentSignal {
  const meta = AGENT_META[id];
  if (!briefing) {
    return {
      id,
      name: meta.name,
      role: meta.role,
      signal: "Standby telemetry",
      tone: "nominal",
      status,
    };
  }

  const currency = briefing.currency || "INR";

  switch (id) {
    case "cash_flow": {
      const runway =
        briefing.forecast.runwayMonths === null
          ? "Cash+ trajectory"
          : `${briefing.forecast.runwayMonths}m runway`;
      return {
        id,
        name: meta.name,
        role: meta.role,
        signal: `${runway} · ${briefing.forecast.confidence}% conf.`,
        tone:
          briefing.forecast.runwayMonths !== null && briefing.forecast.runwayMonths < 4
            ? "critical"
            : "nominal",
        status,
      };
    }
    case "expense": {
      const flagged = briefing.expenses.anomalies.length + briefing.expenses.duplicates.length;
      const drift = Math.round(briefing.expenses.monthOverMonth);
      return {
        id,
        name: meta.name,
        role: meta.role,
        signal:
          flagged > 0
            ? `${flagged} flagged · ${drift >= 0 ? "+" : ""}${drift}% MTD`
            : `${drift >= 0 ? "+" : ""}${drift}% MTD drift`,
        tone: briefing.expenses.anomalies.some((a) => a.severity === "high")
          ? "critical"
          : flagged > 0 || drift > 15
            ? "attention"
            : "nominal",
        status,
      };
    }
    case "invoice": {
      const highRisk = briefing.invoices.risks.filter((r) => r.riskLabel === "high").length;
      return {
        id,
        name: meta.name,
        role: meta.role,
        signal:
          highRisk > 0
            ? `${highRisk} high-risk · ${formatCurrency(briefing.invoices.overdue, currency, true)} overdue`
            : `${briefing.invoices.risks.length} open · ${briefing.invoices.averageDelay}d avg delay`,
        tone: highRisk > 0 ? "critical" : briefing.invoices.overdue > 0 ? "attention" : "nominal",
        status,
      };
    }
    case "tax": {
      return {
        id,
        name: meta.name,
        role: meta.role,
        signal: `${formatCurrency(briefing.tax.gstPayable, currency, true)} GST · ${Math.abs(briefing.tax.daysToFiling)}d`,
        tone: briefing.tax.daysToFiling <= 20 ? "attention" : "nominal",
        status,
      };
    }
    case "health": {
      return {
        id,
        name: meta.name,
        role: meta.role,
        signal: `Grade ${briefing.health.grade} (${briefing.health.score}/100)`,
        tone:
          briefing.health.score >= 70
            ? "nominal"
            : briefing.health.score >= 55
              ? "attention"
              : "critical",
        status,
      };
    }
    case "advisor": {
      const highCount = briefing.recommendations.filter((r) => r.impact === "high").length;
      return {
        id,
        name: meta.name,
        role: meta.role,
        signal: `${briefing.recommendations.length} moves (${highCount} high)`,
        tone: highCount > 0 ? "attention" : "nominal",
        status,
      };
    }
  }
}

export function classifyCfoQuery(
  query: string,
  briefing?: AgentBriefing | null,
  status: "supplying" | "active" | "done" = "supplying",
): {
  contextView: ContextCanvasView;
  agents: RoutingAgentSignal[];
} {
  const q = query.toLowerCase();

  const matchesRunway =
    /\b(cash|cashflow|cash flow|runway|burn|hire|hiring|headcount|salary|payroll|what[- ]?if|scenario|fund|funding|raise|bridge|capex|liquidity|forecast|next\s+\d+\s+months?)\b/.test(
      q,
    );
  const matchesInvoices =
    /\b(invoice|invoices|customer|customers|client|clients|late|overdue|receivable|receivables|ar|collect|collection|collections|aging|delay|unpaid|default)\b/.test(
      q,
    );
  const matchesExpenses =
    /\b(expense|expenses|overspend|overspending|spend|spending|vendor|vendors|supplier|anomal|outlier|duplicate|duplicates|category|categories|cost|costs|drift|aws|cloud)\b/.test(
      q,
    );
  const matchesTax = /\b(tax|gst|itc|filing|compliance|advance tax|quarter)\b/.test(q);
  const matchesHealth =
    /\b(health|score|fix first|overview|briefing|summary|status|standing|priority|recommend)\b/.test(
      q,
    );

  // Determine primary Context Canvas view deterministically
  let contextView: ContextCanvasView = "overview";
  if (matchesInvoices && !matchesRunway) {
    contextView = "invoices";
  } else if (matchesExpenses && !matchesRunway && !matchesInvoices) {
    contextView = "expenses";
  } else if (matchesRunway) {
    // Disambiguate "What if customer delays payment" vs "Which customers pay late"
    if (
      matchesInvoices &&
      !/\b(hire|hiring|runway|burn|cash|what[- ]?if|raise|bridge|capex|opex)\b/.test(q)
    ) {
      contextView = "invoices";
    } else {
      contextView = "runway";
    }
  } else if (matchesExpenses) {
    contextView = "expenses";
  } else if (matchesInvoices) {
    contextView = "invoices";
  } else if (matchesHealth || matchesTax) {
    contextView = "overview";
  }

  const orderedIds: SpecialistAgentId[] = [];
  const push = (id: SpecialistAgentId) => {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  };

  if (contextView === "runway") {
    push("cash_flow");
    if (matchesExpenses || /\b(opex|cost|payroll|hire)\b/.test(q)) push("expense");
    if (matchesInvoices || /\b(receivable|collection|delay)\b/.test(q)) push("invoice");
    if (matchesTax) push("tax");
    push("advisor");
  } else if (contextView === "invoices") {
    push("invoice");
    push("cash_flow");
    push("advisor");
    if (matchesTax) push("tax");
  } else if (contextView === "expenses") {
    push("expense");
    push("cash_flow");
    push("tax");
    push("advisor");
  } else {
    push("cash_flow");
    push("expense");
    push("invoice");
    push("tax");
    push("advisor");
  }

  return {
    contextView,
    agents: orderedIds.map((id) => buildAgentSignal(id, briefing, status)),
  };
}

export function classifyCfoQueryFromSnapshot(
  query: string,
  snapshot: Snapshot | null | undefined,
  now: Date = new Date(),
  status: "supplying" | "active" | "done" = "supplying",
) {
  const briefing = snapshot ? buildAgentBriefing(snapshot, now) : null;
  return classifyCfoQuery(query, briefing, status);
}

const COMPLETE_CARD_REGEX = /```(?:cfo-card|cfo_card|json:cfo)\s*([\s\S]*?)```/gi;
const PARTIAL_CARD_REGEX = /```(?:cfo-card|cfo_card|json:cfo)\b[\s\S]*$/i;

export function splitCfoCardFromContent(rawContent: string): {
  markdown: string;
  isBuildingCard: boolean;
  parsedCard: CfoStructuredCard | null;
} {
  if (!rawContent) {
    return { markdown: "", isBuildingCard: false, parsedCard: null };
  }

  let parsedCard: CfoStructuredCard | null = null;
  const matches = [...rawContent.matchAll(COMPLETE_CARD_REGEX)];
  for (const match of matches) {
    const candidate = match[1]?.trim();
    if (!candidate) continue;
    try {
      const json: unknown = JSON.parse(candidate);
      const validated = CfoStructuredCardSchema.safeParse(json);
      if (validated.success) {
        parsedCard = validated.data;
      }
    } catch {
      // Ignore malformed JSON so markdown fallback remains intact
    }
  }

  let markdown = rawContent.replace(COMPLETE_CARD_REGEX, "");
  const hasPartialFence = PARTIAL_CARD_REGEX.test(markdown);
  if (hasPartialFence) {
    markdown = markdown.replace(PARTIAL_CARD_REGEX, "");
  }

  return {
    markdown: markdown.trim(),
    isBuildingCard: hasPartialFence,
    parsedCard,
  };
}

export function buildGroundedMetrics(
  contextView: ContextCanvasView,
  briefing: AgentBriefing,
  simulation?: SimulateScenarioResult,
): MetricPill[] {
  const currency = briefing.currency || "INR";

  if (simulation) {
    const runwayVal =
      simulation.scenario.runwayMonths === null
        ? "Cash+"
        : `${simulation.scenario.runwayMonths} mo`;
    const deltaSign = simulation.delta.endingCashDelta >= 0 ? "+" : "-";
    return [
      {
        label: "Simulated Cash",
        value: formatCurrency(simulation.scenario.endingCash, currency, true),
        tone: simulation.delta.endingCashDelta >= 0 ? "positive" : "warning",
      },
      {
        label: "Ending Delta",
        value: `${deltaSign}${formatCurrency(Math.abs(simulation.delta.endingCashDelta), currency, true)}`,
        tone: simulation.delta.endingCashDelta >= 0 ? "positive" : "negative",
      },
      {
        label: "Scenario Runway",
        value: runwayVal,
        tone:
          simulation.scenario.runwayMonths !== null && simulation.scenario.runwayMonths < 4
            ? "negative"
            : "positive",
      },
      {
        label: "Horizon",
        value: `${simulation.assumptions.horizonMonths} mo`,
        tone: "neutral",
      },
    ];
  }

  switch (contextView) {
    case "runway":
      return [
        {
          label: "Cash Balance",
          value: formatCurrency(briefing.cashBalance, currency, true),
          tone: briefing.cashBalance >= 0 ? "positive" : "negative",
        },
        {
          label: "Runway",
          value:
            briefing.forecast.runwayMonths === null
              ? "Cash+"
              : `${briefing.forecast.runwayMonths} mo`,
          tone:
            briefing.forecast.runwayMonths !== null && briefing.forecast.runwayMonths < 4
              ? "negative"
              : "positive",
        },
        {
          label: "Avg Monthly Net",
          value: `${briefing.forecast.averageMonthlyNet >= 0 ? "+" : ""}${formatCurrency(briefing.forecast.averageMonthlyNet, currency, true)}`,
          tone: briefing.forecast.averageMonthlyNet >= 0 ? "positive" : "warning",
        },
        {
          label: "Confidence",
          value: `${briefing.forecast.confidence}%`,
          tone: "neutral",
        },
      ];
    case "invoices": {
      const highRiskCount = briefing.invoices.risks.filter((r) => r.riskLabel === "high").length;
      return [
        {
          label: "Outstanding AR",
          value: formatCurrency(briefing.invoices.outstanding, currency, true),
          tone: "neutral",
        },
        {
          label: "Overdue AR",
          value: formatCurrency(briefing.invoices.overdue, currency, true),
          tone: briefing.invoices.overdue > 0 ? "warning" : "positive",
        },
        {
          label: "Avg Delay",
          value: `${briefing.invoices.averageDelay} days`,
          tone: briefing.invoices.averageDelay > 15 ? "warning" : "neutral",
        },
        {
          label: "High-Risk Inv.",
          value: String(highRiskCount),
          tone: highRiskCount > 0 ? "negative" : "positive",
        },
      ];
    }
    case "expenses": {
      const drift = briefing.expenses.monthOverMonth;
      return [
        {
          label: "MTD Spend",
          value: formatCurrency(briefing.expenses.mtdSpend, currency, true),
          tone: "neutral",
        },
        {
          label: "MTD Drift",
          value: `${drift >= 0 ? "+" : ""}${drift.toFixed(1)}%`,
          tone: drift > 15 ? "warning" : "positive",
        },
        {
          label: "Anomalies",
          value: String(briefing.expenses.anomalies.length),
          tone: briefing.expenses.anomalies.length > 0 ? "warning" : "positive",
        },
        {
          label: "Duplicates",
          value: String(briefing.expenses.duplicates.length),
          tone: briefing.expenses.duplicates.length > 0 ? "negative" : "positive",
        },
      ];
    }
    case "overview":
      return [
        {
          label: "Health Score",
          value: `${briefing.health.score}/100 (${briefing.health.grade})`,
          tone:
            briefing.health.score >= 70
              ? "positive"
              : briefing.health.score >= 55
                ? "warning"
                : "negative",
        },
        {
          label: "Cash Balance",
          value: formatCurrency(briefing.cashBalance, currency, true),
          tone: briefing.cashBalance >= 0 ? "positive" : "negative",
        },
        {
          label: "GST Payable",
          value: formatCurrency(briefing.tax.gstPayable, currency, true),
          tone: briefing.tax.daysToFiling <= 15 ? "warning" : "neutral",
        },
        {
          label: "Priority Moves",
          value: String(briefing.recommendations.length),
          tone: "neutral",
        },
      ];
  }
}

export function simulationToScenarioSearch(
  sim: SimulateScenarioResult | undefined,
  cardParams?: CfoStructuredCard["scenarioParams"],
  snapshot?: Snapshot | null,
): ScenarioLinkSearch {
  if (sim) {
    const isInr = (sim.currency || "INR") === "INR";
    const defaultHireCost = isInr ? 150_000 : 10_000;
    const out: ScenarioLinkSearch = {
      horizon: sim.assumptions.horizonMonths >= 9 ? 12 : 6,
    };
    if (sim.assumptions.monthlyRevenueChangePct !== 0) {
      out.revPct = Math.round(sim.assumptions.monthlyRevenueChangePct);
    }
    if (sim.assumptions.monthlyExpenseChangePct < 0) {
      out.opexCutPct = Math.round(Math.abs(sim.assumptions.monthlyExpenseChangePct));
    }
    if (sim.assumptions.monthlyDeltaExpense > 0) {
      const hires = Math.max(1, Math.round(sim.assumptions.monthlyDeltaExpense / defaultHireCost));
      out.hires = hires;
      out.hireCost = Math.round(sim.assumptions.monthlyDeltaExpense / hires);
    }
    if (sim.assumptions.oneTimeCashDelta !== 0) {
      out.oneTime = Math.round(sim.assumptions.oneTimeCashDelta);
    }
    return out;
  }

  if (cardParams) {
    const out: ScenarioLinkSearch = {};
    if (cardParams.newHiresCount !== undefined) out.hires = Math.round(cardParams.newHiresCount);
    if (cardParams.costPerHireMonthly !== undefined) {
      out.hireCost = Math.round(cardParams.costPerHireMonthly);
    }
    if (cardParams.revenueDeltaPercent !== undefined) {
      out.revPct = Math.round(cardParams.revenueDeltaPercent);
    }
    if (cardParams.opexCutPercent !== undefined) {
      out.opexCutPct = Math.round(cardParams.opexCutPercent);
    }
    if (cardParams.receivableDelayDays !== undefined) {
      out.delayDays = Math.round(cardParams.receivableDelayDays);
    }
    if (cardParams.oneTimeCapexOrFunding !== undefined) {
      out.oneTime = Math.round(cardParams.oneTimeCapexOrFunding);
    }
    if (cardParams.horizonMonths !== undefined) out.horizon = cardParams.horizonMonths;
    return out;
  }

  // Fallback default for Scenario Lab deep link
  const isInr = (snapshot?.business?.currency ?? "INR") === "INR";
  return { hireCost: isInr ? 150_000 : 10_000, horizon: 6 };
}

export function enrichReplyWithSnapshot(args: {
  rawContent: string;
  userPrompt: string;
  snapshot: Snapshot | null | undefined;
  trace?: AgentTraceState | undefined;
  now?: Date | undefined;
}): {
  markdown: string;
  isBuildingCard: boolean;
  contextView: ContextCanvasView;
  metrics: MetricPill[];
  entityLinks: EntityDeepLink[];
  scenarioSearch: ScenarioLinkSearch;
} {
  const { rawContent, userPrompt, snapshot, trace, now = new Date() } = args;
  const { markdown, isBuildingCard, parsedCard } = splitCfoCardFromContent(rawContent);
  const briefing = snapshot ? buildAgentBriefing(snapshot, now) : null;

  const fallbackClass = classifyCfoQuery(userPrompt, briefing, "done");
  const contextView: ContextCanvasView =
    parsedCard?.contextView ?? trace?.contextView ?? fallbackClass.contextView;

  const metrics: MetricPill[] =
    parsedCard?.metrics && parsedCard.metrics.length > 0
      ? parsedCard.metrics.slice(0, 4).map((m) => ({
          label: m.label,
          value: m.value,
          tone: m.tone ?? "neutral",
        }))
      : briefing
        ? buildGroundedMetrics(contextView, briefing, trace?.simulation)
        : [];

  const entityLinks: EntityDeepLink[] = [];
  const seenKeys = new Set<string>();
  const addLink = (link: EntityDeepLink) => {
    const key = `${link.kind}:${link.label.toLowerCase()}`;
    if (seenKeys.has(key) || entityLinks.length >= 6) return;
    seenKeys.add(key);
    entityLinks.push(link);
  };

  if (snapshot) {
    const textLower = `${markdown}\n${userPrompt}`.toLowerCase();
    const customerMap = new Map(snapshot.customers.map((c) => [c.id, c.name]));
    const citedInvoiceSet = new Set((parsedCard?.citedInvoices ?? []).map((s) => s.toLowerCase()));
    const citedCustomerSet = new Set(
      (parsedCard?.citedCustomers ?? []).map((s) => s.toLowerCase()),
    );
    const citedVendorSet = new Set((parsedCard?.citedVendors ?? []).map((s) => s.toLowerCase()));
    const citedCategorySet = new Set(
      (parsedCard?.citedCategories ?? []).map((s) => s.toLowerCase()),
    );

    // 1. Match real invoices
    for (const inv of snapshot.invoices) {
      const num = inv.invoice_number.trim();
      if (num.length < 3) continue;
      const numLower = num.toLowerCase();
      if (citedInvoiceSet.has(numLower) || textLower.includes(numLower)) {
        const cust = inv.customer_id ? customerMap.get(inv.customer_id) : undefined;
        addLink({
          id: `inv-${inv.id}`,
          kind: "invoice",
          label: num,
          detail: cust,
          to: "/invoices",
          search: { q: num },
        });
      }
    }

    // 2. Match real customers
    for (const cust of snapshot.customers) {
      const name = cust.name.trim();
      if (name.length < 3) continue;
      const nameLower = name.toLowerCase();
      const shortToken = name.split("(")[0]?.trim() ?? name;
      const matched =
        citedCustomerSet.has(nameLower) ||
        textLower.includes(nameLower) ||
        (shortToken.length >= 4 && textLower.includes(shortToken.toLowerCase()));
      if (matched) {
        addLink({
          id: `cust-${cust.id}`,
          kind: "customer",
          label: shortToken,
          detail: "Receivables",
          to: "/invoices",
          search: { q: shortToken },
        });
      }
    }

    // 3. Match real vendors & suppliers
    const uniqueVendors = Array.from(
      new Set([
        ...snapshot.expenses.map((e) => e.vendor?.trim() ?? "").filter((v) => v.length >= 3),
        ...snapshot.suppliers.map((s) => s.name.trim()).filter((v) => v.length >= 3),
      ]),
    );
    for (const vendor of uniqueVendors) {
      const vLower = vendor.toLowerCase();
      const shortVendor = vendor.split("(")[0]?.trim() ?? vendor;
      const matched =
        citedVendorSet.has(vLower) ||
        textLower.includes(vLower) ||
        (shortVendor.length >= 4 && textLower.includes(shortVendor.toLowerCase()));
      if (matched) {
        addLink({
          id: `vendor-${vendor}`,
          kind: "vendor",
          label: shortVendor,
          detail: "Expenses",
          to: "/expenses",
          search: { q: shortVendor },
        });
      }
    }

    // 4. Match expense categories when expenses context is active or explicitly cited
    if (briefing && (contextView === "expenses" || citedCategorySet.size > 0)) {
      for (const cat of briefing.expenses.byCategory) {
        const cLower = cat.category.toLowerCase();
        if (citedCategorySet.has(cLower) || textLower.includes(cLower)) {
          addLink({
            id: `cat-${cat.category}`,
            kind: "category",
            label: cat.category,
            detail: `${Math.round(cat.share)}% of spend`,
            to: "/expenses",
            search: { category: cat.category },
          });
        }
      }
    }
  }

  const scenarioSearch = simulationToScenarioSearch(
    trace?.simulation,
    parsedCard?.scenarioParams,
    snapshot,
  );

  return {
    markdown,
    isBuildingCard,
    contextView,
    metrics,
    entityLinks,
    scenarioSearch,
  };
}

// ─── Multi-Thread Persistence & Migration ────────────────────────────────────

export function getThreadStorageKey(
  mode: "authenticated" | "sandbox",
  organizationId: string | null,
) {
  return mode === "sandbox"
    ? "wealthcatalyst-chat-threads.v1.sandbox"
    : `wealthcatalyst-chat-threads.v1.org.${organizationId ?? "none"}`;
}

export function getLegacyStorageKey(
  mode: "authenticated" | "sandbox",
  organizationId: string | null,
) {
  return mode === "sandbox"
    ? "wealthcatalyst-conversation.v1.sandbox"
    : `wealthcatalyst-conversation.v1.org.${organizationId ?? "none"}`;
}

export function deriveThreadTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "New CFO Session";
  return clean.length > 48 ? `${clean.slice(0, 45).trimEnd()}…` : clean;
}

export function createChatThread(initialView: ContextCanvasView = "overview"): ChatThread {
  const nowIso = new Date().toISOString();
  return {
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `thread-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: "New CFO Session",
    createdAt: nowIso,
    updatedAt: nowIso,
    contextView: initialView,
    messages: [],
  };
}

export function loadChatThreads(
  mode: "authenticated" | "sandbox",
  organizationId: string | null,
): ChatThread[] {
  if (typeof window === "undefined") return [createChatThread()];

  const storageKey = getThreadStorageKey(mode, organizationId);
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as ChatThread[];
      }
    }
  } catch {
    // Fall through to legacy migration or fresh thread
  }

  // Seamless one-time migration from legacy single-thread conversation storage
  const legacyKey = getLegacyStorageKey(mode, organizationId);
  try {
    const legacyRaw = window.localStorage.getItem(legacyKey);
    if (legacyRaw) {
      const legacyMessages = JSON.parse(legacyRaw) as Array<{ role?: string; content?: string }>;
      if (Array.isArray(legacyMessages) && legacyMessages.length > 0) {
        const nowIso = new Date().toISOString();
        const messages: StudioMessage[] = legacyMessages
          .filter(
            (m): m is { role: "user" | "assistant"; content: string } =>
              (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
          )
          .map((m, idx) => ({
            id: `legacy-${idx}-${Date.now()}`,
            role: m.role,
            content: m.content,
            createdAt: nowIso,
          }));

        if (messages.length > 0) {
          const firstUser = messages.find((m) => m.role === "user");
          const migrated: ChatThread = {
            id: `migrated-${Date.now()}`,
            title: firstUser ? deriveThreadTitle(firstUser.content) : "Previous CFO Session",
            createdAt: nowIso,
            updatedAt: nowIso,
            contextView: firstUser ? classifyCfoQuery(firstUser.content).contextView : "overview",
            messages,
          };
          return [migrated];
        }
      }
    }
  } catch {
    // Ignore corrupt legacy JSON
  }

  return [createChatThread()];
}

export function saveChatThreads(
  mode: "authenticated" | "sandbox",
  organizationId: string | null,
  threads: ChatThread[],
): void {
  if (typeof window === "undefined") return;
  try {
    const key = getThreadStorageKey(mode, organizationId);
    window.localStorage.setItem(key, JSON.stringify(threads.slice(0, 25)));
  } catch {
    // Ignore storage quota errors
  }
}

export type { ScenarioParams };
