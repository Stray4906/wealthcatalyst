import { createFileRoute, useSearch } from "@tanstack/react-router";
import { FileText, MessageSquare, PanelRight, RotateCcw, Send, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { AgentRoutingTrace } from "@/components/chat/agent-routing-trace";
import { LiveContextCanvas } from "@/components/chat/context-canvas";
import { RichAssistantMessage } from "@/components/chat/rich-assistant-message";
import { ThreadHistoryRail, ThreadSelectorHeader } from "@/components/chat/thread-sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";
import {
  advisorAgent,
  cashBalance,
  cashFlowAgent,
  healthAgent,
  invoiceAgent,
  monthlySeries,
  taxAgent,
} from "@/lib/agents";
import {
  classifyCfoQueryFromSnapshot,
  createChatThread,
  deriveThreadTitle,
  loadChatThreads,
  saveChatThreads,
  splitCfoCardFromContent,
  type AgentTraceState,
  type CfoStreamMeta,
  type ChatThread,
  type ContextCanvasView,
  type StudioMessage,
} from "@/lib/chat-studio";
import { useSnapshot } from "@/lib/queries";
import { buildFinancialBriefingPdf } from "@/lib/report-export";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace-context";

const ChatSearchSchema = z.object({
  prompt: z.string().optional(),
});

export const Route = createFileRoute("/_authenticated/chat")({
  validateSearch: (search: Record<string, unknown>) => {
    const parsed = ChatSearchSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  head: () => ({
    meta: [
      { title: "AI CFO Studio — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Split-pane AI CFO studio with live multi-agent routing, grounded telemetry, and dynamic financial context canvases.",
      },
      { property: "og:title", content: "AI CFO Studio — Wealth Catalyst" },
      {
        property: "og:description",
        content: "Conversational institutional financial analysis grounded in your live ledger.",
      },
    ],
  }),
  component: ChatPage,
});

const PROMPTS = [
  "How is my cash flow looking for the next 3 months?",
  "Where am I overspending this month?",
  "Which customers are likely to pay late?",
  "What should I fix first to improve my health score?",
];

const CANVAS_SHORT_LABELS: Record<ContextCanvasView, string> = {
  overview: "Briefing",
  runway: "Runway",
  invoices: "Receivables",
  expenses: "Expenses",
};

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function ChatPage() {
  const { data: snapshot } = useSnapshot();
  const { mode, organizationId } = useWorkspace();
  const search = useSearch({ from: "/_authenticated/chat" });
  const isMobile = useIsMobile();

  const [threads, setThreads] = useState<ChatThread[]>(() => [createChatThread()]);
  const [activeThreadId, setActiveThreadId] = useState<string>("");
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [input, setInput] = useState(() => search.prompt ?? "");
  const [streaming, setStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);

  const [manualCanvasView, setManualCanvasView] = useState<ContextCanvasView | null>(null);
  const [mobileTab, setMobileTab] = useState<"chat" | "context">("chat");
  const [contextUpdatedBadge, setContextUpdatedBadge] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const appliedPromptRef = useRef<string | undefined>(search.prompt);

  const workspaceScopeKey = `${mode}:${organizationId ?? "none"}`;

  // Hydrate workspace threads
  useEffect(() => {
    const loaded = loadChatThreads(mode, organizationId);
    setThreads(loaded);
    setActiveThreadId(loaded[0]?.id ?? "");
    setManualCanvasView(null);
    setHydratedKey(workspaceScopeKey);
    inputRef.current?.focus();
  }, [mode, organizationId, workspaceScopeKey]);

  // Persist workspace threads
  useEffect(() => {
    if (hydratedKey === workspaceScopeKey && threads.length > 0) {
      saveChatThreads(mode, organizationId, threads);
    }
  }, [threads, hydratedKey, workspaceScopeKey, mode, organizationId]);

  useEffect(() => {
    if (search.prompt && search.prompt !== appliedPromptRef.current) {
      appliedPromptRef.current = search.prompt;
      setInput(search.prompt);
      inputRef.current?.focus();
    }
  }, [search.prompt]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0] ?? createChatThread(),
    [threads, activeThreadId],
  );

  const activeCanvasView: ContextCanvasView = manualCanvasView ?? activeThread.contextView;
  const isAutoSynced = manualCanvasView === null;

  const activeSimulation = useMemo(() => {
    for (let i = activeThread.messages.length - 1; i >= 0; i -= 1) {
      const msg = activeThread.messages[i];
      if (msg?.role === "assistant" && msg.trace?.simulation) {
        return msg.trace.simulation;
      }
    }
    return undefined;
  }, [activeThread.messages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [activeThread.id, activeThread.messages]);

  function handleCreateThread() {
    if (streaming) return;
    const fresh = createChatThread("overview");
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setManualCanvasView(null);
    setContextUpdatedBadge(false);
    setMobileTab("chat");
    inputRef.current?.focus();
  }

  function handleSelectThread(threadId: string) {
    if (streaming) return;
    setActiveThreadId(threadId);
    setManualCanvasView(null);
    setContextUpdatedBadge(false);
    inputRef.current?.focus();
  }

  function handleDeleteThread(threadId: string) {
    if (streaming) return;
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== threadId);
      const next = remaining.length > 0 ? remaining : [createChatThread()];
      if (activeThreadId === threadId) {
        setActiveThreadId(next[0]?.id ?? "");
        setManualCanvasView(null);
      }
      return next;
    });
  }

  function handleExportBriefing() {
    if (!snapshot) {
      toast.error("Financial ledger is still loading.");
      return;
    }
    const series = monthlySeries(snapshot.incomes, snapshot.expenses, 12);
    const report = {
      series,
      revenue: series.reduce((s, m) => s + m.revenue, 0),
      expenses: series.reduce((s, m) => s + m.expenses, 0),
      health: healthAgent(snapshot),
      cash: cashFlowAgent(snapshot),
      invoices: invoiceAgent(snapshot),
      tax: taxAgent(snapshot),
      recs: advisorAgent(snapshot),
      balance: cashBalance(snapshot),
    };
    const currency = snapshot.business?.currency ?? "INR";
    const doc = buildFinancialBriefingPdf({
      report,
      businessName: snapshot.business?.name ?? "Your business",
      currency,
    });
    doc.save("wealthcatalyst-financial-briefing.pdf");
    toast.success("Executive financial briefing PDF downloaded");
  }

  function updateThreadById(threadId: string, updater: (thread: ChatThread) => ChatThread) {
    setThreads((prev) => prev.map((t) => (t.id === threadId ? updater(t) : t)));
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    const targetThreadId = activeThread.id;
    const nowIso = new Date().toISOString();
    const initialClassification = classifyCfoQueryFromSnapshot(trimmed, snapshot);

    const userMsg: StudioMessage = {
      id: makeMessageId("user"),
      role: "user",
      content: trimmed,
      createdAt: nowIso,
    };

    const assistantMsgId = makeMessageId("asst");
    const initialTrace: AgentTraceState = {
      contextView: initialClassification.contextView,
      phase: "orchestrating",
      agents: initialClassification.agents,
      tools: [],
    };

    const placeholderAssistant: StudioMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: nowIso,
      trace: initialTrace,
      contextView: initialClassification.contextView,
    };

    const priorApiMessages = activeThread.messages
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 4000),
      }));
    const apiMessages = [...priorApiMessages, { role: "user" as const, content: trimmed }];

    setThreads((prev) => {
      const exists = prev.some((t) => t.id === targetThreadId);
      const baseList = exists ? prev : [activeThread, ...prev];
      return baseList.map((t) => {
        if (t.id !== targetThreadId) return t;
        const isFirstPrompt = t.messages.length === 0;
        return {
          ...t,
          title: isFirstPrompt ? deriveThreadTitle(trimmed) : t.title,
          updatedAt: nowIso,
          contextView: initialClassification.contextView,
          messages: [...t.messages, userMsg, placeholderAssistant],
        };
      });
    });

    // Auto-sync canvas onto the new topic when auto-sync is enabled
    setManualCanvasView(null);
    if (isMobile) {
      setContextUpdatedBadge(true);
    }

    setInput("");
    setStreaming(true);
    setStreamingMessageId(assistantMsgId);

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      let payloadBody: Record<string, unknown>;

      if (mode === "sandbox") {
        payloadBody = { messages: apiMessages, mode: "sandbox", snapshot };
      } else {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) {
          throw new Error("Your session has expired. Please sign in again.");
        }
        headers["Authorization"] = `Bearer ${token}`;
        payloadBody = { messages: apiMessages, organizationId };
      }

      const response = await fetch("/api/chat", {
        method: "POST",
        headers,
        body: JSON.stringify(payloadBody),
      });
      if (!response.ok || !response.body) {
        throw new Error(await response.text());
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let answer = "";
      let liveTrace: AgentTraceState = initialTrace;

      const applyAssistantUpdate = (
        nextContent: string,
        nextTrace: AgentTraceState,
        nextView?: ContextCanvasView,
      ) => {
        updateThreadById(targetThreadId, (t) => ({
          ...t,
          updatedAt: new Date().toISOString(),
          contextView: nextView ?? nextTrace.contextView ?? t.contextView,
          messages: t.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: nextContent,
                  trace: nextTrace,
                  contextView: nextView ?? nextTrace.contextView,
                }
              : m,
          ),
        }));
      };

      const applyCfoMeta = (meta: CfoStreamMeta) => {
        if (meta.type === "routing") {
          liveTrace = {
            ...liveTrace,
            phase: meta.phase,
            contextView: meta.contextView,
            agents: meta.agents,
          };
        } else if (meta.type === "tool_call") {
          const stepId = `${meta.tool}-${liveTrace.tools.length + 1}`;
          liveTrace = {
            ...liveTrace,
            phase: "orchestrating",
            agents: liveTrace.agents.map((a) =>
              a.id === meta.agentId ? { ...a, status: "active" } : a,
            ),
            tools: [
              ...liveTrace.tools,
              {
                id: stepId,
                tool: meta.tool,
                agentId: meta.agentId,
                label: meta.label,
                status: "running",
              },
            ],
          };
        } else if (meta.type === "tool_result") {
          let updatedLast = false;
          const nextTools = [...liveTrace.tools];
          for (let i = nextTools.length - 1; i >= 0; i -= 1) {
            const toolStep = nextTools[i];
            if (toolStep && toolStep.tool === meta.tool && toolStep.status === "running") {
              nextTools[i] = { ...toolStep, status: "done", summary: meta.summary };
              updatedLast = true;
              break;
            }
          }
          if (!updatedLast) {
            nextTools.push({
              id: `${meta.tool}-${nextTools.length + 1}`,
              tool: meta.tool,
              agentId: meta.agentId,
              label: meta.tool,
              status: "done",
              summary: meta.summary,
            });
          }
          liveTrace = {
            ...liveTrace,
            contextView: meta.contextView ?? liveTrace.contextView,
            agents: liveTrace.agents.map((a) =>
              a.id === meta.agentId ? { ...a, status: "done" } : a,
            ),
            tools: nextTools,
            simulation: meta.simulation ?? liveTrace.simulation,
          };
        } else if (meta.type === "complete") {
          liveTrace = {
            ...liveTrace,
            phase: "complete",
            contextView: meta.contextView,
            agents: meta.agents,
            tools: liveTrace.tools.map((t) => ({ ...t, status: "done" })),
          };
        }

        applyAssistantUpdate(answer, liveTrace, liveTrace.contextView);
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const json = JSON.parse(payload) as {
              cfo_meta?: CfoStreamMeta;
              choices?: { delta?: { content?: string } }[];
            };
            if (json.cfo_meta) {
              applyCfoMeta(json.cfo_meta);
            }
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) {
              answer += delta;
              if (liveTrace.phase === "orchestrating") {
                liveTrace = { ...liveTrace, phase: "streaming" };
              }
              applyAssistantUpdate(answer, liveTrace, liveTrace.contextView);
            }
          } catch {
            /* partial chunk */
          }
        }
      }

      const finalAnswer = answer || "I couldn't produce an answer. Please try again.";
      const parsedCardView = splitCfoCardFromContent(finalAnswer).parsedCard?.contextView;
      const finalView = parsedCardView ?? liveTrace.contextView;

      liveTrace = {
        ...liveTrace,
        phase: "complete",
        contextView: finalView,
        agents: liveTrace.agents.map((a) => ({ ...a, status: "done" })),
        tools: liveTrace.tools.map((t) => ({ ...t, status: "done" })),
      };
      applyAssistantUpdate(finalAnswer, liveTrace, finalView);
    } catch (error) {
      updateThreadById(targetThreadId, (t) => ({
        ...t,
        messages: t.messages.filter((m) => m.id !== assistantMsgId),
      }));
      toast.error(error instanceof Error ? error.message : "The AI CFO is unavailable right now.");
    } finally {
      setStreaming(false);
      setStreamingMessageId(null);
      inputRef.current?.focus();
    }
  }

  const chatPaneContent = (
    <div
      data-testid="chat-studio-pane"
      className="surface flex h-full min-h-0 flex-col overflow-hidden"
    >
      <ThreadSelectorHeader
        threads={threads}
        activeThread={activeThread}
        sidebarOpen={sidebarOpen}
        streaming={streaming}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        onSelectThread={handleSelectThread}
        onCreateThread={handleCreateThread}
        onDeleteThread={handleDeleteThread}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <ThreadHistoryRail
            threads={threads}
            activeThreadId={activeThread.id}
            streaming={streaming}
            onSelectThread={handleSelectThread}
            onCreateThread={handleCreateThread}
            onDeleteThread={handleDeleteThread}
          />
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {activeThread.messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-5 py-6 text-center">
                <div className="relative grid size-12 place-items-center rounded-2xl border border-primary/30 bg-primary/10">
                  <Sparkles className="size-5 text-primary" />
                </div>
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-foreground">
                    Wealth Catalyst AI CFO Studio
                  </h2>
                  <p className="mt-1 max-w-md text-sm text-muted-foreground">
                    Ask about liquidity runways, overspending anomalies, overdue receivables, or
                    what-if scenarios. The right-hand Context Canvas updates automatically.
                  </p>
                </div>
                <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
                  {PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void send(prompt)}
                      className="rounded-xl border border-border/80 bg-card/60 p-3 text-left text-xs font-medium transition-all hover:border-primary/50 hover:bg-primary/5 hover:text-foreground cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeThread.messages.map((message, index) => {
              const isMsgStreaming = streaming && message.id === streamingMessageId;
              const prevUserPrompt =
                message.role === "assistant"
                  ? (() => {
                      for (let j = index - 1; j >= 0; j -= 1) {
                        const candidate = activeThread.messages[j];
                        if (candidate?.role === "user") return candidate.content;
                      }
                      return "";
                    })()
                  : "";

              return (
                <div
                  key={message.id}
                  className={cn(
                    "flex gap-3",
                    message.role === "user" ? "justify-end" : "justify-start",
                  )}
                >
                  {message.role === "assistant" && (
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                      <Sparkles className="size-4" />
                    </span>
                  )}
                  <div
                    className={cn(
                      "min-w-0 transition-colors",
                      message.role === "user"
                        ? "max-w-[85%] rounded-2xl border border-primary bg-primary px-4 py-3 text-sm font-medium leading-relaxed text-primary-foreground shadow-xs"
                        : "flex-1 max-w-[92%] space-y-1.5",
                    )}
                  >
                    {message.role === "assistant" ? (
                      <>
                        {message.trace && (
                          <AgentRoutingTrace trace={message.trace} isStreaming={isMsgStreaming} />
                        )}
                        <div className="rounded-2xl border border-border/80 bg-card px-4 py-3 text-sm leading-relaxed text-foreground shadow-xs">
                          <RichAssistantMessage
                            content={message.content}
                            userPrompt={prevUserPrompt}
                            snapshot={snapshot}
                            trace={message.trace}
                            isStreaming={isMsgStreaming}
                            activeCanvasView={activeCanvasView}
                            onSyncCanvas={(view) => setManualCanvasView(view)}
                            onExportBriefing={handleExportBriefing}
                          />
                        </div>
                      </>
                    ) : (
                      message.content
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            className="border-t border-border/80 bg-card/50 p-3 flex items-end gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <Textarea
              ref={inputRef}
              rows={Math.min(5, Math.max(2, input.split("\n").length))}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder="Ask on runway stress, hiring plans, expense drift, late invoices, GST…"
              className="min-h-[48px] max-h-40 flex-1 resize-none border-border/80 bg-background/80 text-sm focus-visible:ring-primary"
            />
            <Button
              type="submit"
              size="lg"
              className="h-11 shrink-0 gap-2 px-4 font-semibold"
              disabled={streaming || !input.trim()}
            >
              <Send className="size-4" />
              <span className="hidden sm:inline">Consult AI</span>
              <span className="sm:hidden">Send</span>
            </Button>
          </form>
        </div>
      </div>
    </div>
  );

  const contextPaneContent = (
    <LiveContextCanvas
      snapshot={snapshot}
      activeView={activeCanvasView}
      isAutoSynced={isAutoSynced}
      activeSimulation={activeSimulation}
      onSelectView={(view) => {
        setManualCanvasView(view);
        setContextUpdatedBadge(false);
      }}
      onResetAutoSync={() => setManualCanvasView(null)}
      onConsultPrompt={(prompt) => {
        setMobileTab("chat");
        void send(prompt);
      }}
    />
  );

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-[540px] flex-col lg:h-[calc(100dvh-8rem)]">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 animate-rise">
        <div>
          <h1 className="text-2xl font-bold sm:text-[28px]">AI CFO Studio</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Multi-agent conversational intelligence synced with a live financial context canvas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={handleExportBriefing}
            disabled={!snapshot}
          >
            <FileText className="size-3.5" />
            <span className="hidden sm:inline">Export Briefing</span>
            <span className="sm:hidden">Briefing</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={streaming}
            onClick={handleCreateThread}
          >
            <RotateCcw className="size-3.5" />
            <span className="hidden sm:inline">New session</span>
            <span className="sm:hidden">New</span>
          </Button>
        </div>
      </div>

      {isMobile ? (
        <Tabs
          value={mobileTab}
          onValueChange={(v) => {
            const next = v === "context" ? "context" : "chat";
            setMobileTab(next);
            if (next === "context") setContextUpdatedBadge(false);
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mb-3 grid w-full grid-cols-2">
            <TabsTrigger value="chat" className="gap-1.5 text-xs">
              <MessageSquare className="size-3.5" />
              CFO Chat
            </TabsTrigger>
            <TabsTrigger value="context" className="gap-1.5 text-xs">
              <PanelRight className="size-3.5" />
              <span>Context Canvas</span>
              <Badge variant="outline" className="h-4.5 px-1.5 text-[10px]">
                {CANVAS_SHORT_LABELS[activeCanvasView]}
              </Badge>
              {contextUpdatedBadge && (
                <span className="size-2 animate-pulse rounded-full bg-primary" />
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="chat" className="mt-0 min-h-0 flex-1">
            {chatPaneContent}
          </TabsContent>
          <TabsContent value="context" className="mt-0 min-h-0 flex-1">
            {contextPaneContent}
          </TabsContent>
        </Tabs>
      ) : (
        <div className="min-h-0 flex-1">
          <ResizablePanelGroup
            id="cfo-studio-split"
            orientation="horizontal"
            className="h-full w-full gap-2"
          >
            <ResizablePanel
              id="cfo-chat-panel"
              defaultSize="55%"
              minSize="36%"
              maxSize="74%"
              className="min-w-0"
            >
              {chatPaneContent}
            </ResizablePanel>

            <ResizableHandle withHandle aria-label="Resize chat and context panes" />

            <ResizablePanel
              id="cfo-context-panel"
              defaultSize="45%"
              minSize="26%"
              maxSize="64%"
              className="min-w-0"
            >
              {contextPaneContent}
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      )}
    </div>
  );
}
