import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  delta,
  icon: Icon,
  tone = "neutral",
  footer,
  onClick,
}: {
  label: string;
  value: string;
  delta?: number | undefined;
  icon: LucideIcon;
  tone?: "neutral" | "positive" | "negative" | "warning" | undefined;
  footer?: ReactNode | undefined;
  onClick?: (() => void) | undefined;
}) {
  const toneClass = {
    neutral: "text-amber-400 bg-amber-400/10 border border-amber-400/20",
    positive: "text-emerald-400 bg-emerald-500/10 border border-emerald-500/20",
    negative: "text-rose-400 bg-rose-500/10 border border-rose-500/20",
    warning: "text-amber-300 bg-amber-500/15 border border-amber-400/25",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "surface group relative w-full p-5 text-left transition-all duration-300 animate-rise hover:border-primary/40 hover:shadow-[0_4px_24px_-4px_rgba(212,175,55,0.15)]",
        onClick && "hover:-translate-y-0.5",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted-foreground group-hover:text-foreground/90 transition-colors">{label}</p>
        <span className={cn("grid size-9 place-items-center rounded-xl", toneClass)}>
          <Icon className="size-4.5" />
        </span>
      </div>
      <p className="num mt-3 text-[26px] font-bold tracking-tight text-foreground">{value}</p>
      <div className="mt-3 flex items-center gap-2 text-xs">
        {typeof delta === "number" && Number.isFinite(delta) && (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold",
              delta >= 0 ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400",
            )}
          >
            {delta >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(delta).toFixed(1)}%
          </span>
        )}
        {footer && <span className="text-muted-foreground/80">{footer}</span>}
      </div>
    </button>
  );
}

export function GlassPanel({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("surface p-5 animate-rise", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function AgentBadge({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 text-[11px] font-semibold text-primary shadow-[0_0_12px_rgba(212,175,55,0.15)]">
      <span className="size-1.5 rounded-full bg-primary animate-pulse" />
      {name}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface flex flex-col items-center gap-3 px-6 py-14 text-center">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      {action}
    </div>
  );
}
