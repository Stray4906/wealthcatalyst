import { ArrowDownRight, ArrowUpRight, ChevronRight, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type KpiTone = "neutral" | "positive" | "negative" | "warning";

const SPARKLINE_STROKE: Record<KpiTone, string> = {
  neutral: "var(--color-primary)",
  positive: "var(--color-success)",
  negative: "var(--color-destructive)",
  warning: "var(--color-warning)",
};

function useAnimatedNumber(target: number | undefined, durationMs = 340): number | undefined {
  const [display, setDisplay] = useState<number | undefined>(target);
  const currentRef = useRef<number | undefined>(target);

  useEffect(() => {
    if (target === undefined || !Number.isFinite(target)) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const from = currentRef.current;
    if (
      from === undefined ||
      !Number.isFinite(from) ||
      from === target ||
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextValue = from + (target - from) * eased;
      currentRef.current = nextValue;
      setDisplay(nextValue);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [target, durationMs]);

  return display;
}

function buildSparklinePaths(
  values: number[],
  width: number,
  height: number,
  padY = 3,
): { linePath: string; areaPath: string } | null {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) return null;

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min;
  const usableHeight = height - padY * 2;
  const n = clean.length;

  const pts = clean.map((v, i) => {
    const x = (i / (n - 1)) * width;
    const y = span === 0 ? height / 2 : padY + (1 - (v - min) / span) * usableHeight;
    return { x, y };
  });

  // Fritsch-Carlson monotone cubic spline to stay crisp without overshooting extrema
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = pts[i + 1]!.x - pts[i]!.x || 1;
    slopes.push((pts[i + 1]!.y - pts[i]!.y) / dx);
  }

  const tangents: number[] = [slopes[0] ?? 0];
  for (let i = 1; i < n - 1; i += 1) {
    const prev = slopes[i - 1]!;
    const curr = slopes[i]!;
    if (prev * curr <= 0) {
      tangents.push(0);
    } else {
      tangents.push((prev + curr) / 2);
    }
  }
  tangents.push(slopes[slopes.length - 1] ?? 0);

  let linePath = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const dx = (p1.x - p0.x) / 3;
    const cp1x = p0.x + dx;
    const cp1y = Math.max(padY, Math.min(height - padY, p0.y + tangents[i]! * dx));
    const cp2x = p1.x - dx;
    const cp2y = Math.max(padY, Math.min(height - padY, p1.y - tangents[i + 1]! * dx));
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }

  const areaPath = `${linePath} L ${width.toFixed(2)} ${height.toFixed(2)} L 0 ${height.toFixed(2)} Z`;
  return { linePath, areaPath };
}

function KpiSparkline({ values, tone }: { values: number[]; tone: KpiTone }) {
  const rawId = useId();
  const gradId = `kpi-spark-${rawId.replace(/:/g, "")}`;
  const paths = useMemo(() => buildSparklinePaths(values, 140, 32, 3), [values]);
  if (!paths) return null;

  const stroke = SPARKLINE_STROKE[tone];
  return (
    <div className="mt-2.5 h-8 w-full overflow-hidden" aria-hidden="true">
      <svg viewBox="0 0 140 32" preserveAspectRatio="none" className="h-full w-full">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={0.26} />
            <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <path d={paths.areaPath} fill={`url(#${gradId})`} />
        <path
          d={paths.linePath}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

export function KpiCard({
  label,
  value,
  numericValue,
  formatValue,
  delta,
  icon: Icon,
  tone = "neutral",
  footer,
  sparkline,
  badge,
  onClick,
}: {
  label: string;
  value: string;
  numericValue?: number | undefined;
  formatValue?: ((value: number) => string) | undefined;
  delta?: number | undefined;
  icon: LucideIcon;
  tone?: KpiTone | undefined;
  footer?: ReactNode | undefined;
  sparkline?: number[] | undefined;
  badge?: string | undefined;
  onClick?: (() => void) | undefined;
}) {
  const animated = useAnimatedNumber(numericValue);
  const displayValue =
    numericValue !== undefined &&
    formatValue &&
    animated !== undefined &&
    Number.isFinite(animated) &&
    animated !== numericValue
      ? formatValue(animated)
      : value;

  const toneClass = {
    neutral: "text-primary bg-primary/10 border border-primary/20",
    positive: "text-success bg-success/10 border border-success/20",
    negative: "text-destructive bg-destructive/10 border border-destructive/20",
    warning: "text-warning bg-warning/15 border border-warning/25",
  }[tone];

  const cardClassName = cn(
    "surface group relative w-full p-5 text-left transition-all duration-200 animate-rise",
    onClick &&
      "cursor-pointer hover:border-primary/40 hover:shadow-[var(--shadow-lift)] hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  );

  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-[13px] font-medium text-muted-foreground group-hover:text-foreground/90 transition-colors">
              {label}
            </p>
            {badge && (
              <span className="rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.2 text-[10px] font-semibold text-primary">
                {badge}
              </span>
            )}
          </div>
        </div>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", toneClass)}>
          <Icon className="size-4.5" />
        </span>
      </div>

      <p className="num mt-2.5 text-[26px] font-bold tracking-tight text-foreground">
        {displayValue}
      </p>

      {sparkline && sparkline.length >= 2 && <KpiSparkline values={sparkline} tone={tone} />}

      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {typeof delta === "number" && Number.isFinite(delta) && (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-semibold",
                delta >= 0 ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive",
              )}
            >
              {delta >= 0 ? (
                <ArrowUpRight className="size-3" />
              ) : (
                <ArrowDownRight className="size-3" />
              )}
              {Math.abs(delta).toFixed(1)}%
            </span>
          )}
          {footer && <span className="truncate text-muted-foreground">{footer}</span>}
        </div>
        {onClick && (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cardClassName}>
        {content}
      </button>
    );
  }

  return <div className={cardClassName}>{content}</div>;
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
    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
      <span className="size-1.5 rounded-full bg-primary" />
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
