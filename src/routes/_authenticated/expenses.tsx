import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Flag,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PageHeader } from "@/components/app-shell";
import { AgentBadge, GlassPanel } from "@/components/kpi";
import { RecordTable, type Field } from "@/components/record-table";
import { expenseAgent, type Anomaly, type DuplicateFlag } from "@/lib/agents";
import { daysBetween, formatCurrency, formatDate, todayISO } from "@/lib/format";
import { useSnapshot, useUpsertRow } from "@/lib/queries";
import { getExpenseCategories, type Expense } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace-context";

const ExpensesSearchSchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
});

export const Route = createFileRoute("/_authenticated/expenses")({
  validateSearch: (search: Record<string, unknown>) => {
    const parsed = ExpensesSearchSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  head: () => ({
    meta: [
      { title: "Expenses — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Track spending by category and vendor so the expense intelligence agent can flag anomalies.",
      },
      { property: "og:title", content: "Expenses — Wealth Catalyst" },
      { property: "og:description", content: "Categorised spend with anomaly-ready detail." },
    ],
  }),
  component: ExpensesPage,
});

const PAYMENT_METHODS = ["Bank Transfer", "UPI", "Credit Card", "Cash", "Cheque"];

type TriageStatus = "acknowledged" | "disputed";
type TriageMap = Record<string, { status: TriageStatus; updatedAt: string }>;

const TRIAGE_TAG_REGEX = /\s*\[Triage:\s*(Acknowledged|Disputed)\]\s*/gi;

function parseTriageFromNotes(notes: string | null | undefined): TriageStatus | null {
  if (!notes) return null;
  if (/\[Triage:\s*Disputed\]/i.test(notes)) return "disputed";
  if (/\[Triage:\s*Acknowledged\]/i.test(notes)) return "acknowledged";
  return null;
}

function stripTriageTag(notes: string | null | undefined): string {
  return (notes ?? "").replace(TRIAGE_TAG_REGEX, " ").trim();
}

function withTriageTag(notes: string | null | undefined, status: TriageStatus | null): string | null {
  const clean = stripTriageTag(notes);
  if (!status) return clean || null;
  const tag = status === "acknowledged" ? "[Triage: Acknowledged]" : "[Triage: Disputed]";
  return clean ? `${clean} ${tag}` : tag;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function ExpensesPage() {
  const search = useSearch({ from: "/_authenticated/expenses" });
  const { data: snapshot, isLoading } = useSnapshot();
  const upsertExpense = useUpsertRow("expenses");
  const { mode, organizationId, canWrite } = useWorkspace();

  const [selectedExpenseId, setSelectedExpenseId] = useState<string | null>(null);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [triageStore, setTriageStore] = useState<TriageMap>({});

  const triageStorageKey = `wealthcatalyst-expense-triage:${mode}:${organizationId ?? "sandbox"}`;

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(triageStorageKey);
      setTriageStore(raw ? (JSON.parse(raw) as TriageMap) : {});
    } catch {
      setTriageStore({});
    }
  }, [triageStorageKey]);

  const expenses = (snapshot?.expenses ?? []) as (Expense & { id: string })[];
  const currency = snapshot?.business?.currency ?? "INR";
  const suppliers = snapshot?.suppliers ?? [];
  const baseCategories = getExpenseCategories(snapshot?.business?.industry);
  const categories = Array.from(
    new Set([...baseCategories, ...expenses.map((e) => e.category).filter(Boolean)]),
  );

  const agent = useMemo(() => (snapshot ? expenseAgent(snapshot.expenses) : null), [snapshot]);

  const anomalyById = useMemo(() => {
    const map = new Map<string, Anomaly>();
    if (!agent) return map;
    for (const anomaly of agent.anomalies) {
      map.set(anomaly.id, anomaly);
    }
    return map;
  }, [agent]);

  const duplicateById = useMemo(() => {
    const map = new Map<string, { flag: DuplicateFlag; peers: (Expense & { id: string })[] }>();
    if (!agent) return map;
    for (const dup of agent.duplicates) {
      const dupVendor = dup.vendor.trim().toLowerCase();
      const matchingRows = expenses.filter((e) => {
        const expVendor = (e.vendor ?? "Unknown vendor").trim().toLowerCase();
        return (
          expVendor === dupVendor &&
          Number(e.amount) === dup.amount &&
          dup.dates.includes(e.date)
        );
      });
      for (const exp of matchingRows) {
        map.set(exp.id, {
          flag: dup,
          peers: matchingRows.filter((peer) => peer.id !== exp.id),
        });
      }
    }
    return map;
  }, [agent, expenses]);

  const categoryMedians = useMemo(() => {
    const grouped = new Map<string, number[]>();
    for (const exp of expenses) {
      const list = grouped.get(exp.category) ?? [];
      list.push(Number(exp.amount));
      grouped.set(exp.category, list);
    }
    const medians = new Map<string, { median: number; count: number }>();
    grouped.forEach((vals, cat) => {
      medians.set(cat, { median: Math.round(medianOf(vals)), count: vals.length });
    });
    return medians;
  }, [expenses]);

  function getTriageStatus(expense: Expense): TriageStatus | null {
    return triageStore[expense.id]?.status ?? parseTriageFromNotes(expense.notes);
  }

  async function applyTriage(expense: Expense & { id: string }, status: TriageStatus | null) {
    const nextMap: TriageMap = { ...triageStore };
    if (status) {
      nextMap[expense.id] = { status, updatedAt: new Date().toISOString() };
    } else {
      delete nextMap[expense.id];
    }
    setTriageStore(nextMap);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(triageStorageKey, JSON.stringify(nextMap));
      } catch {
        // Ignore storage quota errors
      }
    }

    if (canWrite) {
      try {
        await upsertExpense.mutateAsync({
          id: expense.id,
          notes: withTriageTag(expense.notes, status),
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not sync triage to ledger");
        return;
      }
    }

    if (status === "acknowledged") {
      toast.success("Expense acknowledged as expected");
    } else if (status === "disputed") {
      toast.warning("Expense flagged for dispute");
    } else {
      toast.success("Expense triage cleared");
    }
  }

  const flaggedIds = useMemo(() => {
    const ids = new Set<string>();
    anomalyById.forEach((_, id) => ids.add(id));
    duplicateById.forEach((_, id) => ids.add(id));
    return ids;
  }, [anomalyById, duplicateById]);

  const flaggedRows = useMemo(
    () => expenses.filter((e) => flaggedIds.has(e.id)),
    [expenses, flaggedIds],
  );

  const visibleRows = useMemo(
    () => (flaggedOnly ? flaggedRows : expenses),
    [flaggedOnly, flaggedRows, expenses],
  );

  const selectedExpense = useMemo(
    () => expenses.find((e) => e.id === selectedExpenseId) ?? null,
    [expenses, selectedExpenseId],
  );

  const selectedAnomaly = selectedExpense ? anomalyById.get(selectedExpense.id) ?? null : null;
  const selectedDuplicate = selectedExpense ? duplicateById.get(selectedExpense.id) ?? null : null;
  const selectedTriage = selectedExpense ? getTriageStatus(selectedExpense) : null;
  const selectedCategoryBaseline = selectedExpense
    ? categoryMedians.get(selectedExpense.category) ?? null
    : null;

  const fields: Field[] = [
    { name: "date", label: "Date", type: "date", required: true },
    { name: "amount", label: "Amount", type: "number", required: true, min: 0.01 },
    { name: "vendor", label: "Vendor", type: "text" },
    {
      name: "category",
      label: "Category",
      type: "select",
      options: categories.map((c) => ({ value: c, label: c })),
    },
    {
      name: "payment_method",
      label: "Payment method",
      type: "select",
      options: PAYMENT_METHODS.map((c) => ({ value: c, label: c })),
    },
    {
      name: "supplier_id",
      label: "Supplier",
      type: "select",
      options: suppliers.map((s) => ({ value: s.id, label: s.name })),
    },
    { name: "notes", label: "Notes", type: "textarea" },
  ];

  const total = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
  const flaggedTotal = flaggedRows.reduce((sum, e) => sum + Number(e.amount), 0);
  const triagedCount = flaggedRows.filter((e) => getTriageStatus(e) !== null).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        description={`${expenses.length} entries · ${formatCurrency(total, currency, true)} total spend.`}
      />

      {agent && (
        <GlassPanel
          title="Spend audit & anomaly watch"
          subtitle="Click any flagged expense below to inspect statistical deviation and triage"
          action={<AgentBadge name="Expense Intelligence Agent" />}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Statistical anomalies</span>
                <AlertTriangle className="size-3.5 text-warning" />
              </div>
              <p className="num mt-1 text-lg font-bold text-foreground">
                {agent.anomalies.length}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  flagged ({formatCurrency(agent.anomalies.reduce((s, a) => s + a.amount, 0), currency, true)})
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Duplicate charges</span>
                <CopyCheck className="size-3.5 text-destructive" />
              </div>
              <p className="num mt-1 text-lg font-bold text-foreground">
                {agent.duplicates.length}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  pairs ({formatCurrency(agent.duplicates.reduce((s, d) => s + d.amount, 0), currency, true)})
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Audit triage progress</span>
                <ShieldCheck className="size-3.5 text-primary" />
              </div>
              <p className="num mt-1 text-lg font-bold text-foreground">
                {triagedCount} / {flaggedRows.length}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  reviewed ({formatCurrency(flaggedTotal, currency, true)})
                </span>
              </p>
            </div>
          </div>
        </GlassPanel>
      )}

      <RecordTable<Expense & { id: string }>
        table="expenses"
        fields={fields}
        rows={visibleRows}
        loading={isLoading}
        defaults={{
          date: todayISO(),
          category: baseCategories[0] ?? "Miscellaneous",
          payment_method: PAYMENT_METHODS[0],
        }}
        searchKeys={["vendor", "category"]}
        initialQuery={search.q}
        initialCategory={search.category}
        dateKey="date"
        dateLabel="Date"
        categoryKey="category"
        categoryLabel="Category"
        categoryOptions={categories}
        getRowLabel={(r) => `${r.vendor ?? r.category} (${formatDate(r.date)})`}
        addLabel="Add expense"
        emptyTitle={flaggedOnly ? "No flagged expenses" : "No expenses recorded"}
        emptyDescription={
          flaggedOnly
            ? "All expenses in the current view passed anomaly and duplicate checks."
            : "Log your costs so the expense intelligence agent can detect anomalies and duplicates."
        }
        onRowClick={(row) => setSelectedExpenseId(row.id)}
        filterExtra={
          flaggedRows.length > 0 ? (
            <button
              type="button"
              onClick={() => setFlaggedOnly((prev) => !prev)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer",
                flaggedOnly
                  ? "border-destructive bg-destructive/15 text-destructive"
                  : "border-destructive/30 bg-destructive/5 text-destructive hover:bg-destructive/10",
              )}
            >
              <AlertTriangle className="size-3" />
              <span>Flagged only</span>
              <span className="num text-[10px] opacity-80">{flaggedRows.length}</span>
            </button>
          ) : null
        }
        rowClassName={(row) => {
          const anomaly = anomalyById.get(row.id);
          const dup = duplicateById.get(row.id);
          const triage = getTriageStatus(row);
          if (triage === "disputed") {
            return "bg-destructive/10 border-l-2 border-l-destructive";
          }
          if (triage === "acknowledged") {
            return "bg-success/5 border-l-2 border-l-success/60";
          }
          if (dup || anomaly?.severity === "high") {
            return "bg-destructive/5 border-l-2 border-l-destructive";
          }
          if (anomaly) {
            return "bg-warning/8 border-l-2 border-l-warning";
          }
          return undefined;
        }}
        rowActions={(row) => {
          const isFlagged = flaggedIds.has(row.id);
          if (!isFlagged) return null;
          return (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedExpenseId(row.id)}
              className="h-8 gap-1 whitespace-nowrap px-2 text-xs text-primary hover:text-primary"
            >
              <Sparkles className="size-3.5" />
              <span>Inspect</span>
            </Button>
          );
        }}
        columns={[
          {
            key: "date",
            header: "Date",
            sortValue: (r) => r.date,
            render: (r) => formatDate(r.date),
          },
          {
            key: "vendor",
            header: "Vendor",
            sortValue: (r) => r.vendor ?? "",
            render: (r) => (
              <span className="font-medium text-foreground">{r.vendor ?? "—"}</span>
            ),
          },
          {
            key: "category",
            header: "Category",
            sortValue: (r) => r.category,
            render: (r) => r.category,
          },
          {
            key: "signal",
            header: "Audit signal",
            sortValue: (r) => {
              const triage = getTriageStatus(r);
              if (triage === "disputed") return 4;
              if (duplicateById.has(r.id)) return 3;
              const a = anomalyById.get(r.id);
              if (a?.severity === "high") return 2;
              if (a) return 1;
              return 0;
            },
            render: (r) => {
              const anomaly = anomalyById.get(r.id);
              const dup = duplicateById.get(r.id);
              const triage = getTriageStatus(r);

              if (!anomaly && !dup && !triage) {
                return <span className="text-xs text-muted-foreground">Normal</span>;
              }

              return (
                <div className="flex flex-wrap items-center gap-1">
                  {anomaly && (
                    <Badge
                      variant={anomaly.severity === "high" ? "destructive" : "outline"}
                      className={cn(
                        "gap-1 text-[10px]",
                        anomaly.severity === "medium" &&
                          "border-warning/40 bg-warning/10 text-warning",
                      )}
                    >
                      <AlertTriangle className="size-2.5" />
                      {anomaly.severity === "high" ? "Anomaly · High" : "Anomaly"}
                    </Badge>
                  )}
                  {dup && (
                    <Badge variant="destructive" className="gap-1 text-[10px]">
                      <CopyCheck className="size-2.5" />
                      Duplicate
                    </Badge>
                  )}
                  {triage === "acknowledged" && (
                    <Badge
                      variant="secondary"
                      className="gap-1 bg-success/15 text-[10px] text-success"
                    >
                      <CheckCircle2 className="size-2.5" />
                      Acknowledged
                    </Badge>
                  )}
                  {triage === "disputed" && (
                    <Badge
                      variant="outline"
                      className="gap-1 border-destructive/50 text-[10px] text-destructive"
                    >
                      <Flag className="size-2.5" />
                      Disputed
                    </Badge>
                  )}
                </div>
              );
            },
          },
          {
            key: "method",
            header: "Paid via",
            sortValue: (r) => r.payment_method,
            render: (r) => r.payment_method,
          },
          {
            key: "amount",
            header: "Amount",
            className: "text-right num font-semibold",
            sortValue: (r) => Number(r.amount),
            render: (r) => formatCurrency(Number(r.amount), currency),
          },
        ]}
      />

      <Sheet
        open={Boolean(selectedExpense)}
        onOpenChange={(open) => {
          if (!open) setSelectedExpenseId(null);
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {selectedExpense && (
            <div className="space-y-6 pb-6">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2 pr-8">
                  <AgentBadge name="Expense Intelligence Agent" />
                  {selectedAnomaly && (
                    <Badge
                      variant={selectedAnomaly.severity === "high" ? "destructive" : "outline"}
                      className={cn(
                        selectedAnomaly.severity === "medium" &&
                          "border-warning/40 bg-warning/10 text-warning",
                      )}
                    >
                      {selectedAnomaly.severity === "high" ? "High Anomaly" : "Medium Anomaly"}
                    </Badge>
                  )}
                  {selectedDuplicate && <Badge variant="destructive">Duplicate Charge</Badge>}
                  {selectedTriage === "acknowledged" && (
                    <Badge variant="secondary" className="bg-success/15 text-success">
                      Acknowledged Expected
                    </Badge>
                  )}
                  {selectedTriage === "disputed" && (
                    <Badge variant="destructive">Flagged for Dispute</Badge>
                  )}
                </div>
                <SheetTitle className="mt-1 text-xl">
                  {selectedExpense.vendor || selectedExpense.category}
                </SheetTitle>
                <SheetDescription>
                  {selectedExpense.category} · {formatDate(selectedExpense.date)} ·{" "}
                  {selectedExpense.payment_method}
                </SheetDescription>
              </SheetHeader>

              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <p className="text-xs text-muted-foreground">Recorded amount</p>
                <p className="num mt-0.5 text-2xl font-bold text-foreground">
                  {formatCurrency(Number(selectedExpense.amount), currency)}
                </p>
                {stripTriageTag(selectedExpense.notes) && (
                  <p className="mt-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                    Notes: {stripTriageTag(selectedExpense.notes)}
                  </p>
                )}
              </div>

              {/* Statistical Anomaly Explanation */}
              {selectedAnomaly ? (
                <div className="space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-warning">
                      <AlertTriangle className="size-3.5" />
                      Statistical outlier analysis
                    </span>
                    <span className="num text-xs font-bold text-foreground">
                      z = {selectedAnomaly.deviation.toFixed(2)}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-foreground/90">
                    {selectedAnomaly.reason}. This transaction is{" "}
                    <strong className="num">
                      {(selectedAnomaly.amount / Math.max(1, selectedAnomaly.expected)).toFixed(1)}×
                    </strong>{" "}
                    the typical spend in <strong>{selectedAnomaly.category}</strong>.
                  </p>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="rounded-lg border border-border/70 bg-background/80 p-3">
                      <p className="text-[11px] text-muted-foreground">Expected (Median)</p>
                      <p className="num mt-0.5 text-base font-bold text-foreground">
                        {formatCurrency(selectedAnomaly.expected, currency)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-destructive/30 bg-background/80 p-3">
                      <p className="text-[11px] text-muted-foreground">Actual Charged</p>
                      <p className="num mt-0.5 text-base font-bold text-destructive">
                        {formatCurrency(selectedAnomaly.amount, currency)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>Expected baseline vs actual</span>
                      <span className="num text-foreground">
                        +{formatCurrency(selectedAnomaly.amount - selectedAnomaly.expected, currency)} variance
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{
                          width: `${Math.min(100, (selectedAnomaly.expected / Math.max(1, selectedAnomaly.amount)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                selectedCategoryBaseline && (
                  <div className="space-y-2 rounded-xl border border-border bg-card p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Category statistical baseline
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-[11px] text-muted-foreground">Category median</p>
                        <p className="num text-sm font-bold">
                          {formatCurrency(selectedCategoryBaseline.median, currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-muted-foreground">Sample size</p>
                        <p className="num text-sm font-bold">
                          {selectedCategoryBaseline.count} entries
                        </p>
                      </div>
                    </div>
                  </div>
                )
              )}

              {/* Duplicate Detection Explanation */}
              {selectedDuplicate && (
                <div className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-destructive">
                    <AlertOctagon className="size-3.5" />
                    Duplicate charge detection
                  </div>
                  <p className="text-xs leading-relaxed text-foreground/90">
                    {selectedDuplicate.flag.reason}. Identical{" "}
                    <strong className="num">
                      {formatCurrency(selectedDuplicate.flag.amount, currency)}
                    </strong>{" "}
                    billing from <strong>{selectedDuplicate.flag.vendor}</strong> across{" "}
                    <span className="num">
                      {selectedDuplicate.flag.dates.map((d) => formatDate(d)).join(" & ")}
                    </span>
                    .
                  </p>

                  {selectedDuplicate.peers.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Matching duplicate entry:
                      </p>
                      {selectedDuplicate.peers.map((peer) => {
                        const deltaDays = Math.abs(daysBetween(selectedExpense.date, peer.date));
                        return (
                          <div
                            key={peer.id}
                            className="flex items-center justify-between rounded-lg border border-border/70 bg-background/80 px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-medium text-foreground">
                                {formatDate(peer.date)}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {peer.payment_method} · {deltaDays} day{deltaDays === 1 ? "" : "s"} apart
                              </p>
                            </div>
                            <span className="num font-semibold text-destructive">
                              {formatCurrency(Number(peer.amount), currency)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Quick-Triage Actions */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Quick triage decision
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    variant={selectedTriage === "acknowledged" ? "default" : "outline"}
                    disabled={upsertExpense.isPending}
                    onClick={() => void applyTriage(selectedExpense, "acknowledged")}
                    className={cn(
                      "gap-1.5",
                      selectedTriage === "acknowledged" &&
                        "bg-success text-success-foreground hover:bg-success/90",
                    )}
                  >
                    <CheckCircle2 className="size-4" />
                    Acknowledge Expected
                  </Button>
                  <Button
                    type="button"
                    variant={selectedTriage === "disputed" ? "destructive" : "outline"}
                    disabled={upsertExpense.isPending}
                    onClick={() => void applyTriage(selectedExpense, "disputed")}
                    className={cn(
                      "gap-1.5",
                      selectedTriage !== "disputed" &&
                        "border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive",
                    )}
                  >
                    <Flag className="size-4" />
                    Flag for Dispute
                  </Button>
                </div>

                {selectedTriage && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={upsertExpense.isPending}
                    onClick={() => void applyTriage(selectedExpense, null)}
                    className="w-full gap-1.5 text-xs text-muted-foreground"
                  >
                    <RotateCcw className="size-3.5" /> Clear triage status
                  </Button>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
