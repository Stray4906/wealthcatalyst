import {
  ChevronDown,
  History,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ChatThread, ContextCanvasView } from "@/lib/chat-studio";
import { cn } from "@/lib/utils";

const VIEW_LABELS: Record<ContextCanvasView, string> = {
  overview: "Briefing",
  runway: "Runway",
  invoices: "Receivables",
  expenses: "Expenses",
};

function formatThreadTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Just now";
  return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

export function ThreadSelectorHeader({
  threads,
  activeThread,
  sidebarOpen,
  streaming,
  onToggleSidebar,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
}: {
  threads: ChatThread[];
  activeThread: ChatThread;
  sidebarOpen: boolean;
  streaming: boolean;
  onToggleSidebar: () => void;
  onSelectThread: (threadId: string) => void;
  onCreateThread: () => void;
  onDeleteThread: (threadId: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-card/60 px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hidden size-8 shrink-0 text-muted-foreground hover:text-foreground sm:inline-flex"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "Hide thread history sidebar" : "Show thread history sidebar"}
          title={sidebarOpen ? "Hide thread history" : "Show thread history"}
        >
          {sidebarOpen ? (
            <PanelLeftClose className="size-4" />
          ) : (
            <PanelLeftOpen className="size-4" />
          )}
        </Button>

        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Switch conversation thread"
              className="flex min-w-0 items-center gap-2 rounded-lg border border-border/80 bg-background/80 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/40 hover:bg-muted/40 cursor-pointer"
            >
              <History className="size-3.5 shrink-0 text-primary" />
              <span className="truncate font-semibold text-foreground">{activeThread.title}</span>
              <Badge
                variant="outline"
                className="hidden h-4.5 shrink-0 px-1.5 text-[10px] font-medium sm:inline-flex"
              >
                {VIEW_LABELS[activeThread.contextView]}
              </Badge>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 border-border bg-popover p-2">
            <div className="mb-2 flex items-center justify-between border-b border-border/70 px-2 pb-2">
              <div>
                <p className="text-xs font-semibold text-foreground">CFO Session History</p>
                <p className="text-[11px] text-muted-foreground">
                  {threads.length} {threads.length === 1 ? "thread" : "threads"} saved locally
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-[11px]"
                disabled={streaming}
                onClick={() => {
                  onCreateThread();
                  setOpen(false);
                }}
              >
                <Plus className="size-3" /> New
              </Button>
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {threads.map((thread) => {
                const isActive = thread.id === activeThread.id;
                return (
                  <div
                    key={thread.id}
                    className={cn(
                      "group flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors",
                      isActive
                        ? "bg-primary/10 border border-primary/25"
                        : "hover:bg-muted/70 border border-transparent",
                    )}
                  >
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() => {
                        onSelectThread(thread.id);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left cursor-pointer disabled:opacity-60"
                    >
                      <MessageSquare
                        className={cn(
                          "mt-0.5 size-3.5 shrink-0",
                          isActive ? "text-primary" : "text-muted-foreground",
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-foreground">
                          {thread.title}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {thread.messages.length} msgs · {VIEW_LABELS[thread.contextView]} ·{" "}
                          {formatThreadTime(thread.updatedAt)}
                        </p>
                      </div>
                    </button>
                    {threads.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={streaming}
                        aria-label={`Delete thread ${thread.title}`}
                        className="size-6 shrink-0 text-muted-foreground opacity-70 hover:text-destructive group-hover:opacity-100"
                        onClick={() => onDeleteThread(thread.id)}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={streaming}
        onClick={onCreateThread}
        className="h-8 shrink-0 gap-1.5 px-2.5 text-xs font-medium"
      >
        <Plus className="size-3.5" />
        <span className="hidden sm:inline">New thread</span>
        <span className="sm:hidden">New</span>
      </Button>
    </div>
  );
}

export function ThreadHistoryRail({
  threads,
  activeThreadId,
  streaming,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
}: {
  threads: ChatThread[];
  activeThreadId: string;
  streaming: boolean;
  onSelectThread: (threadId: string) => void;
  onCreateThread: () => void;
  onDeleteThread: (threadId: string) => void;
}) {
  return (
    <aside
      aria-label="Conversation history"
      className="hidden w-52 shrink-0 flex-col border-r border-border/80 bg-muted/25 sm:flex"
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Threads ({threads.length})
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={streaming}
          className="size-6"
          onClick={onCreateThread}
          aria-label="Create new thread"
        >
          <Plus className="size-3.5" />
        </Button>
      </div>
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {threads.map((thread) => {
          const active = thread.id === activeThreadId;
          return (
            <div
              key={thread.id}
              className={cn(
                "group flex items-center gap-1 rounded-lg border px-2 py-2 transition-colors",
                active ? "border-primary/30 bg-primary/10" : "border-transparent hover:bg-muted/60",
              )}
            >
              <button
                type="button"
                disabled={streaming}
                onClick={() => onSelectThread(thread.id)}
                className="min-w-0 flex-1 text-left cursor-pointer disabled:opacity-60"
              >
                <p
                  className={cn(
                    "truncate text-xs font-medium",
                    active ? "text-foreground font-semibold" : "text-foreground/85",
                  )}
                >
                  {thread.title}
                </p>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span>{VIEW_LABELS[thread.contextView]}</span>
                  <span>·</span>
                  <span>{thread.messages.length} msgs</span>
                </div>
              </button>
              {threads.length > 1 && (
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => onDeleteThread(thread.id)}
                  aria-label={`Remove ${thread.title}`}
                  className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                >
                  <Trash2 className="size-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
