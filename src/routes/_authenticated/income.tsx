import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowUpRight, FileCheck2, Layers, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { dedupeIncomes } from "@/lib/agents";
import { formatCurrency, formatDate, todayISO } from "@/lib/format";
import { useSnapshot } from "@/lib/queries";
import { getIncomeCategories, type Income } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/income")({
  head: () => ({
    meta: [
      { title: "Income — Wealth Catalyst" },
      {
        name: "description",
        content: "Record and review every revenue stream feeding your AI CFO.",
      },
      { property: "og:title", content: "Income — Wealth Catalyst" },
      { property: "og:description", content: "Track revenue by source, category and customer." },
    ],
  }),
  component: IncomePage,
});

const STREAM_COLORS = [
  "bg-primary",
  "bg-success",
  "bg-chart-2",
  "bg-chart-4",
  "bg-chart-5",
];

function IncomePage() {
  const { data: snapshot, isLoading } = useSnapshot();
  const [selectedIncomeId, setSelectedIncomeId] = useState<string | null>(null);

  const currency = snapshot?.business?.currency ?? "INR";
  const customers = snapshot?.customers ?? [];
  const rawIncomes = (snapshot?.incomes ?? []) as (Income & { id: string })[];
  const uniqueIncomes = useMemo(() => dedupeIncomes(rawIncomes), [rawIncomes]);

  const baseCategories = getIncomeCategories(snapshot?.business?.industry);
  const categories = Array.from(
    new Set([...baseCategories, ...rawIncomes.map((i) => i.category).filter(Boolean)]),
  );

  const total = useMemo(
    () => uniqueIncomes.reduce((sum, i) => sum + Number(i.amount), 0),
    [uniqueIncomes],
  );

  const streamBreakdown = useMemo(() => {
    const grouped = new Map<string, { amount: number; count: number }>();
    for (const item of uniqueIncomes) {
      const cat = item.category || "Other Income";
      const prev = grouped.get(cat) ?? { amount: 0, count: 0 };
      grouped.set(cat, { amount: prev.amount + Number(item.amount), count: prev.count + 1 });
    }
    return [...grouped.entries()]
      .map(([category, stats], idx) => ({
        category,
        amount: stats.amount,
        count: stats.count,
        share: total > 0 ? (stats.amount / total) * 100 : 0,
        colorClass: STREAM_COLORS[idx % STREAM_COLORS.length] ?? "bg-primary",
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [uniqueIncomes, total]);

  const settledStats = useMemo(() => {
    const linked = uniqueIncomes.filter((i) => Boolean(i.invoice_id));
    return {
      count: linked.length,
      amount: linked.reduce((s, i) => s + Number(i.amount), 0),
    };
  }, [uniqueIncomes]);

  const selectedIncome = useMemo(
    () => rawIncomes.find((i) => i.id === selectedIncomeId) ?? null,
    [rawIncomes, selectedIncomeId],
  );

  const linkedInvoice = useMemo(() => {
    if (!selectedIncome?.invoice_id || !snapshot) return null;
    return snapshot.invoices.find((inv) => inv.id === selectedIncome.invoice_id) ?? null;
  }, [selectedIncome, snapshot]);

  const selectedCustomer = useMemo(() => {
    if (!selectedIncome?.customer_id) return null;
    return customers.find((c) => c.id === selectedIncome.customer_id) ?? null;
  }, [selectedIncome, customers]);

  const fields: Field[] = [
    { name: "date", label: "Date", type: "date", required: true },
    { name: "amount", label: "Amount", type: "number", required: true, min: 0.01 },
    { name: "source", label: "Source", type: "text", placeholder: "Sales, Retainer…" },
    {
      name: "category",
      label: "Category",
      type: "select",
      options: categories.map((c) => ({ value: c, label: c })),
    },
    {
      name: "customer_id",
      label: "Customer",
      type: "select",
      options: customers.map((c) => ({ value: c.id, label: c.name })),
    },
    { name: "notes", label: "Notes", type: "textarea" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Income"
        description={`${uniqueIncomes.length} entries · ${formatCurrency(total, currency, true)} recorded revenue.`}
      />

      {uniqueIncomes.length > 0 && (
        <GlassPanel
          title="Revenue stream mix"
          subtitle="Category concentration and invoice-linked settlements · click any row to inspect"
          action={<AgentBadge name="Cash Flow Agent" />}
        >
          <div className="space-y-4">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted/80 p-0.5 ring-1 ring-border/60">
              {streamBreakdown.map((stream) => (
                <div
                  key={stream.category}
                  style={{ width: `${stream.share}%` }}
                  title={`${stream.category}: ${formatCurrency(stream.amount, currency)} (${stream.share.toFixed(1)}%)`}
                  className={cn(
                    "h-full min-w-[6px] first:rounded-l-full last:rounded-r-full",
                    stream.colorClass,
                  )}
                />
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Top revenue stream</span>
                  <TrendingUp className="size-3.5 text-primary" />
                </div>
                <p className="mt-1 truncate text-sm font-bold text-foreground">
                  {streamBreakdown[0]?.category ?? "—"}
                </p>
                <p className="num text-xs text-muted-foreground">
                  {streamBreakdown[0]
                    ? `${formatCurrency(streamBreakdown[0].amount, currency, true)} (${streamBreakdown[0].share.toFixed(0)}%)`
                    : "No streams yet"}
                </p>
              </div>

              <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Active streams</span>
                  <Layers className="size-3.5 text-primary" />
                </div>
                <p className="num mt-1 text-lg font-bold text-foreground">
                  {streamBreakdown.length}
                </p>
                <p className="text-xs text-muted-foreground">Diversified revenue categories</p>
              </div>

              <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Invoice settlements</span>
                  <FileCheck2 className="size-3.5 text-success" />
                </div>
                <p className="num mt-1 text-lg font-bold text-foreground">
                  {formatCurrency(settledStats.amount, currency, true)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {settledStats.count} invoice-linked inflow{settledStats.count === 1 ? "" : "s"}
                </p>
              </div>
            </div>
          </div>
        </GlassPanel>
      )}

      <RecordTable<Income & { id: string }>
        table="incomes"
        fields={fields}
        rows={rawIncomes}
        loading={isLoading}
        defaults={{ date: todayISO(), category: baseCategories[0] ?? "Other Income" }}
        searchKeys={["source", "category"]}
        dateKey="date"
        dateLabel="Date"
        categoryKey="category"
        categoryLabel="Category"
        categoryOptions={categories}
        getRowLabel={(r) => `${r.source || r.category} (${formatDate(r.date)})`}
        addLabel="Add income"
        emptyTitle="No income recorded yet"
        emptyDescription="Log your first sale or invoice payment so the cash flow agent can start forecasting."
        onRowClick={(row) => setSelectedIncomeId(row.id)}
        columns={[
          {
            key: "date",
            header: "Date",
            sortValue: (r) => r.date,
            render: (r) => formatDate(r.date),
          },
          {
            key: "source",
            header: "Source",
            sortValue: (r) => r.source || "",
            render: (r) => (
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">{r.source || "—"}</span>
                {r.invoice_id && (
                  <Badge variant="secondary" className="text-[10px]">
                    Invoice
                  </Badge>
                )}
              </div>
            ),
          },
          {
            key: "category",
            header: "Category",
            sortValue: (r) => r.category,
            render: (r) => r.category,
          },
          {
            key: "customer",
            header: "Customer",
            sortValue: (r) => customers.find((c) => c.id === r.customer_id)?.name ?? "",
            render: (r) => customers.find((c) => c.id === r.customer_id)?.name ?? "—",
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
        open={Boolean(selectedIncome)}
        onOpenChange={(open) => {
          if (!open) setSelectedIncomeId(null);
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          {selectedIncome && (
            <div className="space-y-6 pb-6">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2 pr-8">
                  <Badge variant="secondary">{selectedIncome.category}</Badge>
                  {selectedIncome.invoice_id && (
                    <Badge variant="outline" className="gap-1 border-success/40 text-success">
                      <FileCheck2 className="size-3" /> Invoice Settlement
                    </Badge>
                  )}
                </div>
                <SheetTitle className="mt-1 text-xl">
                  {selectedIncome.source || selectedIncome.category}
                </SheetTitle>
                <SheetDescription>{formatDate(selectedIncome.date)}</SheetDescription>
              </SheetHeader>

              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <p className="text-xs text-muted-foreground">Recorded inflow</p>
                <p className="num mt-0.5 text-2xl font-bold text-success">
                  +{formatCurrency(Number(selectedIncome.amount), currency)}
                </p>
                {total > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Represents{" "}
                    <strong className="num text-foreground">
                      {((Number(selectedIncome.amount) / total) * 100).toFixed(1)}%
                    </strong>{" "}
                    of total recorded revenue
                  </p>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Customer</span>
                  <span className="font-medium text-foreground">
                    {selectedCustomer?.name ?? "Unassigned"}
                  </span>
                </div>
                {selectedCustomer?.company && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Company</span>
                    <span className="font-medium text-foreground">{selectedCustomer.company}</span>
                  </div>
                )}
                {linkedInvoice && (
                  <div className="flex items-center justify-between border-t border-border/60 pt-2.5">
                    <span className="text-muted-foreground">Linked invoice</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-primary">
                      {linkedInvoice.invoice_number}
                      <ArrowUpRight className="size-3" />
                    </span>
                  </div>
                )}
                {selectedIncome.notes && (
                  <div className="border-t border-border/60 pt-2.5">
                    <p className="mb-1 text-muted-foreground">Notes</p>
                    <p className="text-foreground/90">{selectedIncome.notes}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
