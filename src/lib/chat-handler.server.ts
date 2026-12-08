import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  AuthHttpError,
  authenticateSupabaseRequest,
  type AuthenticatedRequestContext,
} from "@/integrations/supabase/server-auth.server";
import type { Database } from "@/integrations/supabase/types";
import { buildAgentBriefing } from "./agents";
import {
  GEMINI_CFO_FUNCTION_DECLARATIONS,
  executeCfoTool,
  type SimulateScenarioResult,
} from "./cfo-tools";
import {
  classifyCfoQuery,
  type AgentBriefing,
  type CfoStreamMeta,
  type ContextCanvasView,
  type RoutingAgentSignal,
  type SpecialistAgentId,
} from "./chat-studio";
import { defaultChatRateLimiter, type SlidingRateLimiter } from "./rate-limit";
import type {
  BusinessProfile,
  Customer,
  Expense,
  Income,
  InventoryItem,
  Invoice,
  Snapshot,
  Supplier,
} from "./types";

const SYSTEM_PROMPT = `You are Wealth Catalyst — an autonomous AI Chief Financial Officer and enterprise financial intelligence system.

You orchestrate six specialist agents (Cash Flow, Expense Intelligence, Invoice & Receivables, Business Health, Tax & Compliance, and Strategic Advisor) and have live tools to inspect transactions and simulate scenarios:
- Use \`query_transactions\` whenever the user asks about specific vendors, customers, categories, invoices, date windows, or granular ledger items not fully enumerated in the summary.
- Use \`simulate_cashflow_scenario\` whenever the user asks a "what-if" question (hiring, cost reductions, pricing/revenue shifts, capital raises, capex outlays, or accelerating overdue collections).

Rules:
- Ground every figure in the supplied briefing or tool outputs. Never invent numbers.
- Format currency using the business profile's currency (default INR / ₹ unless stated otherwise).
- Lead with a clear executive answer, support it with concise bullet points citing the relevant agent(s) or tool outputs, and finish with concrete recommended next step(s).
- If data is missing or empty, state that plainly and suggest what to record.
- Optional structured telemetry suffix: after finishing your markdown response, you may append a single fenced JSON block tagged \`\`\`cfo-card containing ONLY figures and entity names verified in the briefing or tool outputs:
  {"contextView":"runway"|"invoices"|"expenses"|"overview","agents":["Cash Flow Agent"],"metrics":[{"label":"Runway","value":"...","tone":"positive"|"warning"|"negative"|"neutral"}],"citedInvoices":["..."],"citedVendors":["..."],"citedCustomers":["..."],"citedCategories":["..."],"scenarioParams":{"newHiresCount":0,"costPerHireMonthly":0,"revenueDeltaPercent":0,"opexCutPercent":0,"receivableDelayDays":0,"oneTimeCapexOrFunding":0,"horizonMonths":6}}
  Omit any fields that do not apply. Plain markdown without \`\`\`cfo-card is always acceptable.`;

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000),
});

const SandboxSnapshotSchema = z
  .object({
    incomes: z.array(z.record(z.unknown())).max(1500).default([]),
    expenses: z.array(z.record(z.unknown())).max(1500).default([]),
    invoices: z.array(z.record(z.unknown())).max(1500).default([]),
    customers: z.array(z.record(z.unknown())).max(500).default([]),
    suppliers: z.array(z.record(z.unknown())).max(500).default([]),
    inventory: z.array(z.record(z.unknown())).max(500).default([]),
    business: z.record(z.unknown()).nullable().optional().default(null),
  })
  .strict();

const ChatRequestSchema = z.object({
  messages: z.array(MessageSchema).min(1).max(20),
  organizationId: z.string().uuid().optional().nullable(),
  mode: z.enum(["authenticated", "sandbox"]).optional(),
  snapshot: SandboxSnapshotSchema.optional(),
});

const AUTH_RATE_LIMIT = { limit: 20, windowMs: 60_000 };
const SANDBOX_RATE_LIMIT = { limit: 5, windowMs: 60_000 };
const MAX_TOOL_ROUNDS = 4;

type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
};

type GeminiContent = {
  role: "user" | "model";
  parts: GeminiPart[];
};

export type ChatHandlerDeps = {
  authenticateFn?: (request: Request) => Promise<AuthenticatedRequestContext>;
  loadSnapshotFn?: (
    supabase: SupabaseClient<Database>,
    userId: string,
    requestedOrgId: string | null,
  ) => Promise<Snapshot>;
  fetchFn?: typeof fetch;
  rateLimiter?: SlidingRateLimiter;
  env?: Record<string, string | undefined>;
  now?: () => Date;
};

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown-ip";
}

function getEnv(deps?: ChatHandlerDeps): Record<string, string | undefined> {
  if (deps?.env) return deps.env;
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  return {
    GEMINI_API_KEY: process.env["GEMINI_API_KEY"] || metaEnv?.["GEMINI_API_KEY"],
    OPENROUTER_API_KEY: process.env["OPENROUTER_API_KEY"] || metaEnv?.["OPENROUTER_API_KEY"],
    OPENAI_API_KEY: process.env["OPENAI_API_KEY"] || metaEnv?.["OPENAI_API_KEY"],
    LOVABLE_API_KEY: process.env["LOVABLE_API_KEY"] || metaEnv?.["LOVABLE_API_KEY"],
    AI_MODEL: process.env["AI_MODEL"] || metaEnv?.["AI_MODEL"],
  };
}

export async function loadOrganizationSnapshotServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  requestedOrgId: string | null,
): Promise<Snapshot> {
  const { data: memberships, error: memErr } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (memErr) {
    throw new AuthHttpError(500, "Could not verify workspace membership.");
  }

  const rows = memberships ?? [];
  if (requestedOrgId) {
    const isMember = rows.some((m) => m.organization_id === requestedOrgId);
    if (!isMember) {
      throw new AuthHttpError(403, "Forbidden: You do not have access to this workspace.");
    }
  }

  const targetOrgId = requestedOrgId ?? rows[0]?.organization_id ?? null;
  if (!targetOrgId) {
    return {
      incomes: [],
      expenses: [],
      invoices: [],
      customers: [],
      suppliers: [],
      inventory: [],
      business: null,
    };
  }

  const [incomes, expenses, invoices, customers, suppliers, inventory, business] =
    await Promise.all([
      supabase
        .from("incomes")
        .select("*")
        .eq("organization_id", targetOrgId)
        .order("date", { ascending: false }),
      supabase
        .from("expenses")
        .select("*")
        .eq("organization_id", targetOrgId)
        .order("date", { ascending: false }),
      supabase
        .from("invoices")
        .select("*")
        .eq("organization_id", targetOrgId)
        .order("due_date", { ascending: true }),
      supabase.from("customers").select("*").eq("organization_id", targetOrgId).order("name"),
      supabase.from("suppliers").select("*").eq("organization_id", targetOrgId).order("name"),
      supabase.from("inventory_items").select("*").eq("organization_id", targetOrgId).order("name"),
      supabase
        .from("business_profiles")
        .select("*")
        .eq("organization_id", targetOrgId)
        .maybeSingle(),
    ]);

  const errors = [incomes, expenses, invoices, customers, suppliers, inventory, business]
    .map((r) => r.error)
    .filter((e): e is NonNullable<typeof e> => Boolean(e));

  if (errors.length > 0) {
    console.error("[chat] Failed loading server snapshot:", errors[0]?.message);
    throw new AuthHttpError(500, "Failed to load workspace financial records.");
  }

  return {
    incomes: (incomes.data ?? []) as unknown as Income[],
    expenses: (expenses.data ?? []) as unknown as Expense[],
    invoices: (invoices.data ?? []) as unknown as Invoice[],
    customers: (customers.data ?? []) as unknown as Customer[],
    suppliers: (suppliers.data ?? []) as unknown as Supplier[],
    inventory: (inventory.data ?? []) as unknown as InventoryItem[],
    business: (business.data ?? null) as unknown as BusinessProfile | null,
  };
}

function buildCompactExecutiveContext(snapshot: Snapshot, now: Date) {
  const briefing = buildAgentBriefing(snapshot, now);
  return {
    asOfDate: now.toISOString().slice(0, 10),
    recordCounts: {
      incomes: snapshot.incomes.length,
      expenses: snapshot.expenses.length,
      invoices: snapshot.invoices.length,
      customers: snapshot.customers.length,
      suppliers: snapshot.suppliers.length,
      inventoryItems: snapshot.inventory.length,
    },
    briefing,
  };
}

function sanitizeUpstreamError(status: number): Response {
  if (status === 429) {
    return new Response("Too many requests right now. Please try again in a moment.", {
      status: 429,
    });
  }
  if (status === 402) {
    return new Response("AI credits are exhausted. Add credits to continue.", { status: 402 });
  }
  return new Response("The AI CFO could not respond right now.", {
    status: status >= 500 ? 502 : 500,
  });
}

async function readGeminiSseRound(
  upstreamBody: ReadableStream<Uint8Array>,
  onTextDelta: (text: string) => void,
): Promise<{
  modelParts: GeminiPart[];
  functionCalls: Array<{ name: string; args?: Record<string, unknown> }>;
}> {
  const reader = upstreamBody.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const modelParts: GeminiPart[] = [];
  const functionCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];

  const processLine = (line: string) => {
    if (!line.startsWith("data: ")) return;
    const jsonStr = line.slice(6).trim();
    if (!jsonStr || jsonStr === "[DONE]") return;

    let parsed: {
      candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
    };
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      return;
    }

    const parts = parsed?.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      modelParts.push(part);
      if (part.functionCall?.name) {
        functionCalls.push(part.functionCall);
      } else if (!part.thought && typeof part.text === "string" && part.text.length > 0) {
        onTextDelta(part.text);
      }
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        processLine(line);
      }
    }
    if (buffer.trim()) {
      processLine(buffer);
    }
  } finally {
    reader.releaseLock();
  }

  return { modelParts, functionCalls };
}

function encodeSseEvent(payload: unknown, encoder: TextEncoder): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

function getLatestUserPrompt(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role === "user") return msg.content;
  }
  return "";
}

function resolveToolMeta(
  toolName: string,
  args: Record<string, unknown> | undefined,
  fallbackView: ContextCanvasView,
): { agentId: SpecialistAgentId; label: string; nextView?: ContextCanvasView } {
  if (toolName === "simulate_cashflow_scenario") {
    return {
      agentId: "cash_flow",
      label: "Simulating cash flow & runway stress",
      nextView: "runway",
    };
  }
  const recordType = String(args?.["recordType"] ?? "all").toLowerCase();
  if (recordType === "invoices") {
    return {
      agentId: "invoice",
      label: "Querying receivables & invoice ledger",
      nextView: "invoices",
    };
  }
  if (recordType === "expenses") {
    return {
      agentId: "expense",
      label: "Querying expense & vendor transactions",
      nextView: "expenses",
    };
  }
  if (recordType === "incomes") {
    return {
      agentId: "cash_flow",
      label: "Querying income ledger entries",
      nextView: "runway",
    };
  }
  return {
    agentId:
      fallbackView === "invoices"
        ? "invoice"
        : fallbackView === "expenses"
          ? "expense"
          : "cash_flow",
    label: "Querying financial ledger records",
  };
}

function summarizeToolResult(toolName: string, output: Record<string, unknown>): string {
  if (toolName === "simulate_cashflow_scenario") {
    const sim = output as unknown as SimulateScenarioResult;
    const runway =
      sim.scenario?.runwayMonths === null
        ? "Cash+"
        : `${sim.scenario?.runwayMonths ?? "n/a"}m runway`;
    return `${sim.assumptions?.horizonMonths ?? 3}m simulation · ${runway}`;
  }
  const count = Number(output["totalMatchingCount"] ?? 0);
  return `Matched ${count} ledger ${count === 1 ? "entry" : "entries"}`;
}

function mergeAgentsForCompletion(
  initialAgents: RoutingAgentSignal[],
  briefing: AgentBriefing,
  extraIds: Set<SpecialistAgentId>,
): RoutingAgentSignal[] {
  const seen = new Set<SpecialistAgentId>();
  const merged: RoutingAgentSignal[] = [];
  for (const agent of initialAgents) {
    seen.add(agent.id);
    merged.push({ ...agent, status: "done" });
  }
  if (extraIds.size > 0) {
    const fullSignals = classifyCfoQuery(
      "overview cash expense invoice tax advisor",
      briefing,
      "done",
    ).agents;
    for (const candidate of fullSignals) {
      if (extraIds.has(candidate.id) && !seen.has(candidate.id)) {
        seen.add(candidate.id);
        merged.push(candidate);
      }
    }
  }
  return merged;
}

function wrapOpenAiStreamWithMeta(args: {
  upstreamBody: ReadableStream<Uint8Array>;
  initialMeta: Extract<CfoStreamMeta, { type: "routing" }>;
  completeMeta: Extract<CfoStreamMeta, { type: "complete" }>;
}): ReadableStream<Uint8Array> {
  const { upstreamBody, initialMeta, completeMeta } = args;
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamBody.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let emittedComplete = false;
      let emittedDone = false;

      const emitCompleteOnce = () => {
        if (emittedComplete) return;
        emittedComplete = true;
        controller.enqueue(encodeSseEvent({ cfo_meta: completeMeta }, encoder));
      };

      try {
        controller.enqueue(encodeSseEvent({ cfo_meta: initialMeta }, encoder));

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (line.trim() === "data: [DONE]") {
              emitCompleteOnce();
              emittedDone = true;
            }
            controller.enqueue(encoder.encode(`${line}\n`));
          }
        }

        const tail = buffer + decoder.decode();
        if (tail.length > 0) {
          if (tail.trim() === "data: [DONE]") {
            emitCompleteOnce();
            emittedDone = true;
          }
          controller.enqueue(encoder.encode(`${tail}\n`));
        }

        emitCompleteOnce();
        if (!emittedDone) {
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        }
      } catch (err) {
        console.error("[chat] OpenAI stream pass-through error:", err);
        controller.error(err);
      } finally {
        reader.releaseLock();
        controller.close();
      }
    },
  });
}

async function handleGeminiWithTools(args: {
  geminiKey: string;
  model: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  snapshot: Snapshot;
  now: Date;
  fetchFn: typeof fetch;
}): Promise<Response> {
  const { geminiKey, model, messages, snapshot, now, fetchFn } = args;
  const executiveContext = buildCompactExecutiveContext(snapshot, now);
  const initialRouting = classifyCfoQuery(
    getLatestUserPrompt(messages),
    executiveContext.briefing,
    "supplying",
  );
  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(geminiKey)}`;

  const contents: GeminiContent[] = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const callGeminiRound = async (allowTools: boolean) => {
    const payload = {
      systemInstruction: {
        parts: [
          { text: SYSTEM_PROMPT },
          { text: `LIVE EXECUTIVE CONTEXT (JSON):\n${JSON.stringify(executiveContext)}` },
        ],
      },
      contents,
      tools: [{ functionDeclarations: GEMINI_CFO_FUNCTION_DECLARATIONS }],
      toolConfig: {
        functionCallingConfig: {
          mode: allowTools ? "AUTO" : "NONE",
        },
      },
    };

    return fetchFn(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  };

  // Run the first round before returning the Response so upstream HTTP errors map cleanly
  const firstUpstream = await callGeminiRound(true);
  if (!firstUpstream.ok || !firstUpstream.body) {
    const detail = await firstUpstream.text().catch(() => "");
    console.error(`[chat] Gemini API error [${firstUpstream.status}]: ${detail.slice(0, 500)}`);
    return sanitizeUpstreamError(firstUpstream.status);
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emitDelta = (text: string) => {
        controller.enqueue(encodeSseEvent({ choices: [{ delta: { content: text } }] }, encoder));
      };
      const emitMeta = (meta: CfoStreamMeta) => {
        controller.enqueue(encodeSseEvent({ cfo_meta: meta }, encoder));
      };

      let resolvedContextView: ContextCanvasView = initialRouting.contextView;
      const usedAgentIds = new Set<SpecialistAgentId>();

      try {
        emitMeta({
          type: "routing",
          phase: "orchestrating",
          contextView: initialRouting.contextView,
          agents: initialRouting.agents,
        });

        let currentUpstream = firstUpstream;
        for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
          if (!currentUpstream.body) break;
          const { modelParts, functionCalls } = await readGeminiSseRound(
            currentUpstream.body,
            emitDelta,
          );

          if (functionCalls.length === 0 || round === MAX_TOOL_ROUNDS) {
            break;
          }

          contents.push({
            role: "model",
            parts: modelParts,
          });

          const responseParts: GeminiPart[] = functionCalls.map((fc) => {
            const toolMeta = resolveToolMeta(fc.name, fc.args, resolvedContextView);
            usedAgentIds.add(toolMeta.agentId);
            if (toolMeta.nextView) {
              resolvedContextView = toolMeta.nextView;
            }

            emitMeta({
              type: "tool_call",
              tool:
                fc.name === "simulate_cashflow_scenario"
                  ? "simulate_cashflow_scenario"
                  : "query_transactions",
              agentId: toolMeta.agentId,
              label: toolMeta.label,
              args: fc.args,
            });

            const toolResult = executeCfoTool(fc.name, fc.args, snapshot, now);
            emitMeta({
              type: "tool_result",
              tool:
                fc.name === "simulate_cashflow_scenario"
                  ? "simulate_cashflow_scenario"
                  : "query_transactions",
              agentId: toolMeta.agentId,
              summary: summarizeToolResult(fc.name, toolResult),
              contextView: toolMeta.nextView,
              simulation:
                fc.name === "simulate_cashflow_scenario"
                  ? (toolResult as unknown as SimulateScenarioResult)
                  : undefined,
            });

            return {
              functionResponse: {
                name: fc.name,
                response: toolResult,
              },
            };
          });
          contents.push({
            role: "user",
            parts: responseParts,
          });

          const nextUpstream = await callGeminiRound(round + 1 < MAX_TOOL_ROUNDS);
          if (!nextUpstream.ok || !nextUpstream.body) {
            const detail = await nextUpstream.text().catch(() => "");
            console.error(
              `[chat] Gemini follow-up error [${nextUpstream.status}]: ${detail.slice(0, 500)}`,
            );
            emitDelta("\n\n_Unable to complete tool follow-up right now._");
            break;
          }
          currentUpstream = nextUpstream;
        }

        emitMeta({
          type: "complete",
          contextView: resolvedContextView,
          agents: mergeAgentsForCompletion(
            initialRouting.agents,
            executiveContext.briefing,
            usedAgentIds,
          ),
        });
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (err) {
        console.error("[chat] Stream failure:", err);
        controller.error(err);
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

export async function handleChatPost(request: Request, deps?: ChatHandlerDeps): Promise<Response> {
  const now = deps?.now ? deps.now() : new Date();
  const fetchFn = deps?.fetchFn ?? fetch;
  const rateLimiter = deps?.rateLimiter ?? defaultChatRateLimiter;
  const env = getEnv(deps);

  // 1. Parse and validate body first? Wait: check Auth header BEFORE accepting unauthenticated requests,
  // except we also need to inspect `mode === "sandbox"` when no Authorization header is supplied.
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return new Response("Invalid JSON request body.", { status: 400 });
  }

  const parsed = ChatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return new Response("Invalid chat request payload.", { status: 400 });
  }

  const { messages, organizationId, mode } = parsed.data;
  const hasAuthHeader = request.headers.has("authorization");
  const isExplicitSandbox = !hasAuthHeader && mode === "sandbox";

  let snapshot: Snapshot;

  if (isExplicitSandbox) {
    const ip = getClientIp(request);
    const rl = rateLimiter.check(
      `sandbox:${ip}`,
      SANDBOX_RATE_LIMIT.limit,
      SANDBOX_RATE_LIMIT.windowMs,
      now.getTime(),
    );
    if (!rl.allowed) {
      return new Response("Sandbox AI rate limit exceeded. Sign in for higher limits.", {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      });
    }
    snapshot = (parsed.data.snapshot ?? {
      incomes: [],
      expenses: [],
      invoices: [],
      customers: [],
      suppliers: [],
      inventory: [],
      business: null,
    }) as unknown as Snapshot;
  } else {
    let authCtx: AuthenticatedRequestContext;
    try {
      const authenticate = deps?.authenticateFn ?? authenticateSupabaseRequest;
      authCtx = await authenticate(request);
    } catch (err) {
      if (err instanceof AuthHttpError) {
        return new Response(err.message, { status: err.status });
      }
      return new Response("Unauthorized.", { status: 401 });
    }

    const rl = rateLimiter.check(
      `user:${authCtx.userId}`,
      AUTH_RATE_LIMIT.limit,
      AUTH_RATE_LIMIT.windowMs,
      now.getTime(),
    );
    if (!rl.allowed) {
      return new Response("Rate limit exceeded. Please wait before sending more messages.", {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      });
    }

    // Never trust client-supplied snapshot for authenticated users
    try {
      const loadSnapshot = deps?.loadSnapshotFn ?? loadOrganizationSnapshotServer;
      snapshot = await loadSnapshot(authCtx.supabase, authCtx.userId, organizationId ?? null);
    } catch (err) {
      if (err instanceof AuthHttpError) {
        return new Response(err.message, { status: err.status });
      }
      console.error("[chat] Failed loading tenant data:", err);
      return new Response("Unable to load organization financial data.", { status: 500 });
    }
  }

  const geminiKey = env["GEMINI_API_KEY"];
  const openrouterKey = env["OPENROUTER_API_KEY"];
  const openaiKey = env["OPENAI_API_KEY"];
  const lovableKey = env["LOVABLE_API_KEY"];

  if (!geminiKey && !openrouterKey && !openaiKey && !lovableKey) {
    console.error("[chat] No AI provider API key is configured on the server.");
    return new Response("AI service is not configured.", { status: 500 });
  }

  const recentMessages = messages.slice(-14);

  if (geminiKey) {
    const geminiModel = env["AI_MODEL"] || "gemini-3.5-flash-lite";
    return handleGeminiWithTools({
      geminiKey,
      model: geminiModel,
      messages: recentMessages,
      snapshot,
      now,
      fetchFn,
    });
  }

  // Fallback OpenAI-compatible path (OpenRouter / OpenAI / Lovable)
  const executiveContext = buildCompactExecutiveContext(snapshot, now);
  const fullMessages = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "system",
      content: `LIVE EXECUTIVE CONTEXT (JSON):\n${JSON.stringify(executiveContext)}`,
    },
    ...recentMessages,
  ];

  let endpoint = "https://openrouter.ai/api/v1/chat/completions";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  let model = "google/gemma-4-31b-it:free";

  if (openrouterKey) {
    endpoint = "https://openrouter.ai/api/v1/chat/completions";
    headers["Authorization"] = `Bearer ${openrouterKey}`;
    headers["HTTP-Referer"] = "https://wealthcatalyst.ai";
    headers["X-Title"] = "Wealth Catalyst";
    model = env["AI_MODEL"] || "google/gemma-4-31b-it:free";
  } else if (openaiKey) {
    endpoint = "https://api.openai.com/v1/chat/completions";
    headers["Authorization"] = `Bearer ${openaiKey}`;
    model = env["AI_MODEL"] || "gpt-4o-mini";
  } else if (lovableKey) {
    endpoint = "https://ai.gateway.lovable.dev/v1/chat/completions";
    headers["Lovable-API-Key"] = lovableKey;
    headers["X-Lovable-AIG-SDK"] = "fetch";
    model = env["AI_MODEL"] || "google/gemini-2.5-flash";
  }

  const upstream = await fetchFn(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      stream: true,
      messages: fullMessages,
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    console.error(`[chat] AI gateway error [${upstream.status}]: ${detail.slice(0, 500)}`);
    return sanitizeUpstreamError(upstream.status);
  }

  const openAiRouting = classifyCfoQuery(
    getLatestUserPrompt(recentMessages),
    executiveContext.briefing,
    "supplying",
  );
  const wrappedStream = wrapOpenAiStreamWithMeta({
    upstreamBody: upstream.body,
    initialMeta: {
      type: "routing",
      phase: "orchestrating",
      contextView: openAiRouting.contextView,
      agents: openAiRouting.agents,
    },
    completeMeta: {
      type: "complete",
      contextView: openAiRouting.contextView,
      agents: openAiRouting.agents.map((a) => ({ ...a, status: "done" })),
    },
  });

  return new Response(wrappedStream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
