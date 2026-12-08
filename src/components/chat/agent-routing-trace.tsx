import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileBarChart,
  Lightbulb,
  Loader2,
  ReceiptText,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { AgentTraceState, SpecialistAgentId } from "@/lib/chat-studio";
import { cn } from "@/lib/utils";

const AGENT_ICONS: Record<SpecialistAgentId, LucideIcon> = {
  cash_flow: Wallet,
  expense: AlertTriangle,
  invoice: ReceiptText,
  tax: FileBarChart,
  advisor: Lightbulb,
  health: Activity,
};

export function AgentRoutingTrace({
  trace,
  isStreaming,
}: {
  trace: AgentTraceState;
  isStreaming: boolean;
}) {
  const [expanded, setExpanded] = useState(isStreaming);

  // Automatically expand while streaming and collapse cleanly once complete
  useEffect(() => {
    setExpanded(isStreaming);
  }, [isStreaming]);

  const agentCount = trace.agents.length;
  const toolCount = trace.tools.length;
  const completedAll = !isStreaming && trace.phase === "complete";

  return (
    <div
      data-testid="agent-routing-trace"
      className={cn(
        "mb-2 rounded-xl border text-xs transition-all",
        isStreaming
          ? "border-primary/35 bg-primary-soft/50 shadow-2xs"
          : "border-border/80 bg-muted/35",
      )}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-2">
          {isStreaming ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
          ) : (
            <Cpu className="size-3.5 shrink-0 text-primary" />
          )}
          <span className="truncate font-semibold text-foreground">
            {isStreaming
              ? "Orchestrating specialist agents…"
              : `Consulted ${agentCount} specialist ${agentCount === 1 ? "agent" : "agents"}`}
          </span>
          {!expanded && (
            <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
              · {trace.agents.map((a) => a.name).join(" · ")}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {toolCount > 0 && (
            <Badge variant="outline" className="h-5 gap-1 px-1.5 text-[10px] font-mono">
              <Wrench className="size-2.5 text-primary" />
              {toolCount} {toolCount === 1 ? "tool" : "tools"}
            </Badge>
          )}
          {completedAll && (
            <CheckCircle2 className="size-3.5 text-success" aria-label="Orchestration complete" />
          )}
          {expanded ? (
            <ChevronDown className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-border/60 px-3 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            {trace.agents.map((agent) => {
              const Icon = AGENT_ICONS[agent.id];
              const toneClass =
                agent.tone === "critical"
                  ? "border-destructive/30 bg-destructive/10 text-destructive"
                  : agent.tone === "attention"
                    ? "border-warning/30 bg-warning/10 text-warning"
                    : "border-border bg-card text-foreground";
              return (
                <div
                  key={agent.id}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]",
                    toneClass,
                  )}
                >
                  <Icon className="size-3 shrink-0" />
                  <span className="font-semibold">{agent.name}</span>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-muted-foreground">{agent.signal}</span>
                  {isStreaming && agent.status !== "done" ? (
                    <span className="ml-0.5 size-1.5 animate-pulse rounded-full bg-primary" />
                  ) : (
                    <CheckCircle2 className="ml-0.5 size-3 text-success" />
                  )}
                </div>
              );
            })}
          </div>

          {trace.tools.length > 0 && (
            <div className="space-y-1 border-t border-border/50 pt-1.5">
              {trace.tools.map((step) => (
                <div
                  key={step.id}
                  className="flex items-center justify-between gap-2 rounded-md bg-background/70 px-2 py-1 text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {step.status === "running" ? (
                      <Loader2 className="size-3 shrink-0 animate-spin text-primary" />
                    ) : (
                      <Wrench className="size-3 shrink-0 text-primary" />
                    )}
                    <span className="truncate font-medium text-foreground">{step.label}</span>
                    <code className="hidden rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
                      {step.tool}
                    </code>
                  </div>
                  {step.summary && (
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      {step.summary}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
