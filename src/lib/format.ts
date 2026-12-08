export function formatCurrency(value: number, currency = "INR", compact = false): string {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: compact ? 1 : 0,
    notation: compact ? "compact" : "standard",
  }).format(Number.isFinite(value) ? value : 0);
}

/**
 * Formats currency using explicit ISO codes (e.g. "INR 6,50,000") so standard PDF
 * fonts like Helvetica render cleanly without broken Unicode currency glyphs.
 */
export function formatPdfCurrency(value: number, currency = "INR"): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const code = (currency || "INR").trim().toUpperCase() || "INR";
  const locale = code === "INR" ? "en-IN" : "en-US";
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(Math.abs(safe));
  return safe < 0 ? `-${code} ${formatted}` : `${code} ${formatted}`;
}

/** Normalizes non-WinAnsi currency glyphs and spaces for standard jsPDF Helvetica fonts. */
export function sanitizePdfText(text: string): string {
  return text.replace(/₹\s*/g, "INR ").replace(/[\u00A0\u202F]/g, " ");
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(Math.round(value));
}

export function formatPercent(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe > 0 ? "+" : ""}${safe.toFixed(digits)}%`;
}

export function parseCalendarDate(value: string | Date): Date {
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(trimmed);
}

export function formatISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDate(value: string | Date): string {
  const date = parseCalendarDate(value);
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function monthKey(value: string | Date): string {
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value.trim());
    if (match) return `${match[1]}-${match[2]}`;
  }
  const date = parseCalendarDate(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string): string {
  const [year, month] = key.split("-");
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
}

function toCalendarUtcMs(value: string | Date): number {
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (match) {
      return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }
  const date = typeof value === "string" ? new Date(value) : value;
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function daysBetween(a: string | Date, b: string | Date): number {
  return Math.round((toCalendarUtcMs(a) - toCalendarUtcMs(b)) / 86_400_000);
}

export function todayISO(): string {
  return formatISODate(new Date());
}
