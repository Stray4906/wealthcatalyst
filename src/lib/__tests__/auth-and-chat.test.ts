import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  AuthHttpError,
  authenticateSupabaseRequest,
} from "@/integrations/supabase/server-auth.server";
import type { Database } from "@/integrations/supabase/types";
import { handleChatPost } from "../chat-handler.server";
import { SlidingRateLimiter } from "../rate-limit";
import type { Snapshot } from "../types";
import { canManageWorkspace, canWriteLedger, sanitizeRedirectPath } from "../workspace-mode";

function makeFakeJwt(sub = "user-123") {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub })).toString("base64url");
  return `${header}.${payload}.sig`;
}

function sseResponse(events: unknown[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

describe("workspace-mode helpers", () => {
  it("enforces role permissions and safe redirect sanitization", () => {
    expect(canWriteLedger("authenticated", "owner")).toBe(true);
    expect(canWriteLedger("authenticated", "accountant")).toBe(true);
    expect(canWriteLedger("authenticated", "ca")).toBe(false);
    expect(canWriteLedger("authenticated", null)).toBe(false);
    expect(canWriteLedger("sandbox", null)).toBe(true);

    expect(canManageWorkspace("authenticated", "owner")).toBe(true);
    expect(canManageWorkspace("authenticated", "accountant")).toBe(false);
    expect(canManageWorkspace("authenticated", "ca")).toBe(false);

    expect(sanitizeRedirectPath("/invoices")).toBe("/invoices");
    expect(sanitizeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath(undefined)).toBe("/dashboard");
  });
});

describe("authenticateSupabaseRequest guard", () => {
  const config = { url: "https://example.supabase.co", publishableKey: "sb_publishable_test" };

  it("rejects missing, non-Bearer, and malformed tokens with 401", async () => {
    await expect(
      authenticateSupabaseRequest(new Request("http://localhost/api/chat", { method: "POST" }), {
        config,
      }),
    ).rejects.toMatchObject({ status: 401 });

    await expect(
      authenticateSupabaseRequest(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { Authorization: "Basic abc" },
        }),
        { config },
      ),
    ).rejects.toMatchObject({ status: 401 });

    await expect(
      authenticateSupabaseRequest(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { Authorization: "Bearer not-a-jwt" },
        }),
        { config },
      ),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("rejects when getClaims fails or lacks sub, and accepts valid claims", async () => {
    const invalidClient = () =>
      ({
        auth: {
          getClaims: async () => ({ data: null, error: new Error("JWT expired") }),
        },
      }) as unknown as SupabaseClient<Database>;

    await expect(
      authenticateSupabaseRequest(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { Authorization: `Bearer ${makeFakeJwt()}` },
        }),
        { config, createClientFn: invalidClient as never },
      ),
    ).rejects.toMatchObject({ status: 401 });

    const validClient = () =>
      ({
        auth: {
          getClaims: async () => ({ data: { claims: { sub: "user-abc" } }, error: null }),
        },
      }) as unknown as SupabaseClient<Database>;

    const ctx = await authenticateSupabaseRequest(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { Authorization: `Bearer ${makeFakeJwt("user-abc")}` },
      }),
      { config, createClientFn: validClient as never },
    );
    expect(ctx.userId).toBe("user-abc");
  });

  it("returns 500 without leaking env var names when Supabase config is absent", async () => {
    await expect(
      authenticateSupabaseRequest(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { Authorization: `Bearer ${makeFakeJwt()}` },
        }),
        { config: null },
      ),
    ).rejects.toMatchObject({ status: 500 });
  });
});

describe("SlidingRateLimiter", () => {
  it("enforces quota per key and resets after the window", () => {
    const limiter = new SlidingRateLimiter();
    expect(limiter.check("u1", 2, 10_000, 1000).allowed).toBe(true);
    expect(limiter.check("u1", 2, 10_000, 2000).allowed).toBe(true);
    const blocked = limiter.check("u1", 2, 10_000, 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(8);

    // Different key is unaffected
    expect(limiter.check("u2", 2, 10_000, 3000).allowed).toBe(true);
    // Original key resets after window
    expect(limiter.check("u1", 2, 10_000, 11_001).allowed).toBe(true);
  });
});

describe("POST /api/chat handler hardening & Gemini function calling", () => {
  const serverSnapshot: Snapshot = {
    incomes: [
      {
        id: "srv-inc-1",
        date: "2026-11-10",
        amount: 450_000,
        source: "Server Verified Revenue",
        category: "Service Revenue",
        customer_id: null,
        notes: null,
      },
    ],
    expenses: [
      {
        id: "srv-exp-1",
        date: "2026-11-15",
        amount: 120_000,
        vendor: "Server Verified Vendor",
        category: "Cloud & Infrastructure",
        payment_method: "Bank Transfer",
        supplier_id: null,
        notes: null,
      },
    ],
    invoices: [],
    customers: [],
    suppliers: [],
    inventory: [],
    business: {
      id: "biz-srv",
      name: "Authoritative Org Ltd",
      industry: "SaaS",
      gstin: null,
      currency: "INR",
      fiscal_year_start: 4,
      opening_cash_balance: 800_000,
      address: null,
    },
  };

  const forgedClientSnapshot: Snapshot = {
    incomes: [
      {
        id: "fake-inc",
        date: "2026-11-10",
        amount: 99_999_999,
        source: "Forged Revenue",
        category: "Service Revenue",
        customer_id: null,
        notes: null,
      },
    ],
    expenses: [],
    invoices: [],
    customers: [],
    suppliers: [],
    inventory: [],
    business: {
      id: "biz-fake",
      name: "Forged Corp",
      industry: null,
      gstin: null,
      currency: "USD",
      fiscal_year_start: 1,
      opening_cash_balance: 99_999_999,
      address: null,
    },
  };

  it("returns 401 when unauthenticated and not in sandbox mode", async () => {
    const res = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: "What is my cash balance?" }],
        }),
      }),
      { env: { GEMINI_API_KEY: "test-key" } },
    );
    expect(res.status).toBe(401);
  });

  it("never downgrades an invalid Authorization header to sandbox mode", async () => {
    const res = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer bad-token",
        },
        body: JSON.stringify({
          mode: "sandbox",
          messages: [{ role: "user", content: "Hello" }],
        }),
      }),
      {
        authenticateFn: async () => {
          throw new AuthHttpError(401, "Unauthorized: Invalid or expired token.");
        },
        env: { GEMINI_API_KEY: "test-key" },
      },
    );
    expect(res.status).toBe(401);
  });

  it("returns 403 when authenticated user lacks membership in requested organizationId", async () => {
    const res = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeFakeJwt()}`,
        },
        body: JSON.stringify({
          organizationId: "11111111-1111-4111-8111-111111111111",
          messages: [{ role: "user", content: "Cash position?" }],
        }),
      }),
      {
        authenticateFn: async () => ({
          supabase: {} as SupabaseClient<Database>,
          userId: "user-1",
          claims: { sub: "user-1" },
          token: "tok",
        }),
        loadSnapshotFn: async () => {
          throw new AuthHttpError(403, "Forbidden: You do not have access to this workspace.");
        },
        rateLimiter: new SlidingRateLimiter(),
        env: { GEMINI_API_KEY: "test-key" },
      },
    );
    expect(res.status).toBe(403);
  });

  it("does not leak env key names on 500 when AI provider keys are missing", async () => {
    const res = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeFakeJwt()}`,
        },
        body: JSON.stringify({
          messages: [{ role: "user", content: "Hello" }],
        }),
      }),
      {
        authenticateFn: async () => ({
          supabase: {} as SupabaseClient<Database>,
          userId: "user-1",
          claims: { sub: "user-1" },
          token: "tok",
        }),
        loadSnapshotFn: async () => serverSnapshot,
        rateLimiter: new SlidingRateLimiter(),
        env: {},
      },
    );
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("GEMINI_API_KEY");
    expect(text).not.toContain("Available env keys");
  });

  it("ignores client snapshot for authenticated users and executes Gemini function calling loop", async () => {
    const capturedPayloads: Array<Record<string, unknown>> = [];
    let callCount = 0;

    const mockFetch: typeof fetch = async (_input, init) => {
      callCount += 1;
      capturedPayloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);

      if (callCount === 1) {
        return sseResponse([
          {
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: "Internal thinking should not leak." },
                    {
                      functionCall: {
                        name: "simulate_cashflow_scenario",
                        args: { horizonMonths: 3, monthlyDeltaExpense: 100_000 },
                      },
                    },
                  ],
                },
              },
            ],
          },
        ]);
      }

      return sseResponse([
        {
          candidates: [
            {
              content: {
                parts: [{ text: "Cash projection updated from server ledger." }],
              },
            },
          ],
        },
      ]);
    };

    const res = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeFakeJwt()}`,
        },
        body: JSON.stringify({
          messages: [{ role: "user", content: "What if I hire someone for 1L/mo?" }],
          snapshot: forgedClientSnapshot,
        }),
      }),
      {
        authenticateFn: async () => ({
          supabase: {} as SupabaseClient<Database>,
          userId: "user-1",
          claims: { sub: "user-1" },
          token: "tok",
        }),
        loadSnapshotFn: async () => serverSnapshot,
        fetchFn: mockFetch,
        rateLimiter: new SlidingRateLimiter(),
        env: { GEMINI_API_KEY: "secret-key", AI_MODEL: "gemini-2.5-flash" },
        now: () => new Date(2026, 11, 8, 12, 0, 0),
      },
    );

    expect(res.status).toBe(200);
    const bodyText = await res.text();
    expect(bodyText).toContain("Cash projection updated from server ledger.");
    expect(bodyText).not.toContain("Internal thinking should not leak.");
    expect(callCount).toBe(2);

    // Ensure forged snapshot was ignored and authoritative server snapshot was used
    const firstSysText = JSON.stringify(capturedPayloads[0]?.["systemInstruction"]);
    expect(firstSysText).toContain("Authoritative Org Ltd");
    expect(firstSysText).not.toContain("Forged Corp");
    expect(firstSysText).not.toContain("99999999");

    // Ensure tool declaration was sent and functionResponse used server cash balance (800k + 450k - 120k = 1,130,000)
    const tools = capturedPayloads[0]?.["tools"] as Array<{ functionDeclarations: unknown[] }>;
    expect(tools[0]?.functionDeclarations).toHaveLength(2);

    const secondContents = capturedPayloads[1]?.["contents"] as Array<{
      parts: Array<{
        functionResponse?: { name: string; response: { baseline: { startingCash: number } } };
      }>;
    }>;
    const fnResp = secondContents[2]?.parts[0]?.functionResponse;
    expect(fnResp?.name).toBe("simulate_cashflow_scenario");
    expect(fnResp?.response.baseline.startingCash).toBe(1_130_000);

    // Ensure orchestration cfo_meta events were emitted around tool execution
    expect(bodyText).toContain('"type":"routing"');
    expect(bodyText).toContain('"type":"tool_call"');
    expect(bodyText).toContain('"type":"tool_result"');
    expect(bodyText).toContain('"contextView":"runway"');
    expect(bodyText).toContain('"type":"complete"');
  });

  it("wraps OpenRouter SSE stream with cfo_meta routing events without breaking plain markdown chunks", async () => {
    const mockFetch: typeof fetch = async () =>
      sseResponse([
        { choices: [{ delta: { content: "NHAI invoice " } }] },
        { choices: [{ delta: { content: "is overdue." } }] },
      ]);

    const res = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.4" },
        body: JSON.stringify({
          mode: "sandbox",
          messages: [{ role: "user", content: "Which customers are likely to pay late?" }],
        }),
      }),
      {
        fetchFn: mockFetch,
        rateLimiter: new SlidingRateLimiter(),
        env: { OPENROUTER_API_KEY: "or-key" },
      },
    );

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("NHAI invoice ");
    expect(text).toContain("is overdue.");
    expect(text).toContain('"type":"routing"');
    expect(text).toContain('"contextView":"invoices"');
    expect(text).toContain('"type":"complete"');
    expect(text.match(/data: \[DONE\]/g)).toHaveLength(1);
  });

  it("enforces strict rate limits in explicit sandbox mode", async () => {
    const rateLimiter = new SlidingRateLimiter();
    const mockFetch: typeof fetch = async () =>
      sseResponse([{ candidates: [{ content: { parts: [{ text: "Sandbox ok" }] } }] }]);

    for (let i = 0; i < 5; i += 1) {
      const okRes = await handleChatPost(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.9" },
          body: JSON.stringify({
            mode: "sandbox",
            messages: [{ role: "user", content: "Hi" }],
          }),
        }),
        {
          fetchFn: mockFetch,
          rateLimiter,
          env: { GEMINI_API_KEY: "test-key" },
        },
      );
      expect(okRes.status).toBe(200);
    }

    const throttled = await handleChatPost(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.9" },
        body: JSON.stringify({
          mode: "sandbox",
          messages: [{ role: "user", content: "Hi again" }],
        }),
      }),
      {
        fetchFn: mockFetch,
        rateLimiter,
        env: { GEMINI_API_KEY: "test-key" },
      },
    );
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });
});
