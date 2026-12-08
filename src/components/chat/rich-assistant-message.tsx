import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Check,
  Copy,
  FileText,
  PanelRight,
  ReceiptText,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TrendingDown,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import {
  enrichReplyWithSnapshot,
  type AgentTraceState,
  type ContextCanvasView,
  type EntityDeepLink,
} from "@/lib/chat-studio";
import type { Snapshot } from "@/lib/types";
import { cn } from "@/lib/utils";

const ENTITY_ICON: Record<EntityDeepLink["kind"], typeof ReceiptText> = {
  invoice: ReceiptText,
  customer: Users,
  vendor: TrendingDown,
  category: Tag,
};

const VIEW_CHIP_LABELS: Record<ContextCanvasView, string> = {
  overview: "Agent Briefing",
  runway: "Runway View",
  invoices: "Receivables View",
  expenses: "Expense View",
};

export function RichAssistantMessage({
  content,
  userPrompt,
  snapshot,
  trace,
  isStreaming,
  activeCanvasView,
  onSyncCanvas,
  onExportBriefing,
}: {
  content: string;
  userPrompt: string;
  snapshot: Snapshot | null | undefined;
  trace?: AgentTraceState | undefined;
  isStreaming: boolean;
  activeCanvasView: ContextCanvasView;
  onSyncCanvas: (view: ContextCanvasView) => void;
  onExportBriefing: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const enriched = useMemo(
    () =>
      enrichReplyWithSnapshot({
        rawContent: content,
        userPrompt,
        snapshot,
        trace,
      }),
    [content, userPrompt, snapshot, trace],
  );

  async function handleCopy() {
    if (!enriched.markdown) return;
    try {
      await navigator.clipboard.writeText(enriched.markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <div className="space-y-3">
      {enriched.markdown ? (
        <div className="prose-cfo">
          <ReactMarkdown>{enriched.markdown}</ReactMarkdown>
        </div>
      ) : isStreaming ? (
        <span className="flex gap-1.5 py-1">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-1.5 animate-bounce rounded-full bg-primary"
              style={{ animationDelay: `${i * 120}ms` }}
            />
          ))}
        </span>
      ) : null}

      {isStreaming && enriched.isBuildingCard && (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary-soft/60 px-2.5 py-1 text-[11px] font-medium text-primary">
          <Sparkles className="size-3 animate-pulse" />
          Attaching structured ledger metrics…
        </div>
      )}

      {/* Grounded Inline Metric Pills */}
      {!isStreaming && enriched.metrics.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
          {enriched.metrics.map((metric) => {
            const toneStyle =
              metric.tone === "positive"
                ? "border-success/25 bg-success/10 text-success"
                : metric.tone === "negative"
                  ? "border-destructive/25 bg-destructive/10 text-destructive"
                  : metric.tone === "warning"
                    ? "border-warning/30 bg-warning/10 text-warning"
                    : "border-border bg-muted/60 text-foreground";
            return (
              <div
                key={`${metric.label}-${metric.value}`}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]",
                  toneStyle,
                )}
              >
                <span className="text-muted-foreground">{metric.label}:</span>
                <span className="num font-semibold">{metric.value}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Verified Clickable Ledger Entity Links */}
      {!isStreaming && enriched.entityLinks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Ledger links:
          </span>
          {enriched.entityLinks.map((entity) => {
            const Icon = ENTITY_ICON[entity.kind];
            return (
              <Link
                key={entity.id}
                to={entity.to}
                search={entity.search}
                className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
              >
                <Icon className="size-3 text-primary" />
                <span>{entity.label}</span>
                {entity.detail && (
                  <span className="text-[10px] text-muted-foreground">· {entity.detail}</span>
                )}
                <ArrowUpRight className="size-3 text-muted-foreground" />
              </Link>
            );
          })}
        </div>
      )}

      {/* Quick-Action Bar */}
      {!isStreaming && enriched.markdown.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
          <Button asChild size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-[11px]">
            <Link to="/scenarios" search={enriched.scenarioSearch}>
              <SlidersHorizontal className="size-3 text-primary" />
              Open in Scenario Lab
            </Link>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onExportBriefing}
            className="h-7 gap-1.5 px-2.5 text-[11px]"
          >
            <FileText className="size-3 text-primary" />
            Export Briefing
          </Button>
          {activeCanvasView !== enriched.contextView && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onSyncCanvas(enriched.contextView)}
              className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <PanelRight className="size-3" />
              Show {VIEW_CHIP_LABELS[enriched.contextView]}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void handleCopy()}
            className="ml-auto h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      )}
    </div>
  );
}
