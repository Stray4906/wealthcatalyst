import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Mail,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/app-shell";
import { GlassPanel, AgentBadge } from "@/components/kpi";
import { RecordTable, type Field } from "@/components/record-table";
import { useSnapshot, useUpsertRow } from "@/lib/queries";
import { healthAgent, invoiceAgent, markInvoicePaid } from "@/lib/agents";
import { daysBetween, formatCurrency, formatDate, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Invoice, Snapshot } from "@/lib/types";
import { useWorkspace } from "@/lib/workspace-context";

const InvoicesSearchSchema = z.object({
  q: z.string().optional(),
  status: z.string().optional(),
});

export const Route = createFileRoute("/_authenticated/invoices")({
  validateSearch: (search: Record<string, unknown>) => {
    const parsed = InvoicesSearchSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  head: () => ({
    meta: [
      { title: "Invoices & receivables — Wealth Catalyst" },
      {
        name: "description",
        content: "Track outstanding invoices, aging buckets and AI-predicted payment delays.",
      },
      { property: "og:title", content: "Invoices & receivables — Wealth Catalyst" },
      { property: "og:description", content: "Know who will pay late before they do." },
    ],
  }),
  component: InvoicesPage,
});

const STATUSES = ["draft", "sent", "paid", "overdue", "cancelled"];

const AGING_META: Record<string, { shortLabel: string; barClass: string; dotClass: string }> = {
  "Not due": { shortLabel: "Not Due", barClass: "bg-success", dotClass: "bg-success" },
  "1-30 days": { shortLabel: "1–30d", barClass: "bg-primary", dotClass: "bg-primary" },
  "31-60 days": { shortLabel: "31–60d", barClass: "bg-warning", dotClass: "bg-warning" },
  "61-90 days": { shortLabel: "61–90d", barClass: "bg-orange-500", dotClass: "bg-orange-500" },
  "90+ days": { shortLabel: "90+d", barClass: "bg-destructive", dotClass: "bg-destructive" },
};

function buildReminderDraft({
  invoice,
  customerName,
  businessName,
  currency,
  daysOverdue,
}: {
  invoice: Invoice;
  customerName: string;
  businessName: string;
  currency: string;
  daysOverdue: number;
}) {
  const total = formatCurrency(Number(invoice.amount) + Number(invoice.tax_amount), currency);
  const dueFormatted = formatDate(invoice.due_date);
  const timingLine =
    daysOverdue > 0
      ? `This invoice is currently ${daysOverdue} day${daysOverdue === 1 ? "" : "s"} past its due date of ${dueFormatted}.`
      : `As a courtesy reminder, this invoice is scheduled for settlement on ${dueFormatted}.`;

  return [
    `Subject: Payment Reminder — Invoice ${invoice.invoice_number} (${total})`,
    "",
    `Hi ${customerName} team,`,
    "",
    `I hope you're doing well. This is a quick follow-up regarding Invoice ${invoice.invoice_number} issued on ${formatDate(invoice.issue_date)} for ${total}.`,
    "",
    timingLine,
    "",
    `Please let us know once the transfer has been initiated, or reply if you need a copy of the invoice or tax breakdown.`,
    "",
    `Thank you,`,
    `Accounts Receivable · ${businessName}`,
  ].join("\n");
}

function computeInvoiceInspection(snapshot: Snapshot, invoice: Invoice) {
  const now = new Date();
  const total = Number(invoice.amount) + Number(invoice.tax_amount);
  const customer = snapshot.customers.find((c) => c.id === invoice.customer_id) ?? null;

  const allPaid = snapshot.invoices.filter((i) => i.status === "paid" && i.paid_date);
  const allDelays = allPaid.map((i) => daysBetween(i.paid_date as string, i.due_date));
  const globalDelay =
    allDelays.length > 0 ? allDelays.reduce((a, b) => a + b, 0) / allDelays.length : 0;

  const customerPaid = allPaid.filter(
    (i) => (i.customer_id ?? "unknown") === (invoice.customer_id ?? "unknown"),
  );
  const customerDelays = customerPaid.map((i) => daysBetween(i.paid_date as string, i.due_date));
  const customerAvgDelay =
    customerDelays.length > 0
      ? customerDelays.reduce((a, b) => a + b, 0) / customerDelays.length
      : null;

  const sizePressure = Math.min(12, total / 100000);
  const predicted =
    (customerAvgDelay !== null ? customerAvgDelay : globalDelay) * 0.6 +
    globalDelay * 0.25 +
    sizePressure * 0.15;
  const daysOverdue = Math.max(0, daysBetween(now, invoice.due_date));
  const daysUntilDue = Math.max(0, daysBetween(invoice.due_date, now));

  const overduePoints = Math.round(daysOverdue * 1.8);
  const delayPoints = Math.round(Math.max(0, predicted) * 2.4);
  const sizePoints = Math.round(sizePressure * 2);
  const rawScore = Math.round(daysOverdue * 1.8 + Math.max(0, predicted) * 2.4 + sizePressure * 2);
  const riskScore =
    invoice.status === "paid" || invoice.status === "cancelled"
      ? 0
      : Math.max(0, Math.min(100, rawScore));

  const riskLabel: "high" | "medium" | "low" =
    riskScore >= 60 ? "high" : riskScore >= 30 ? "medium" : "low";

  const settlementDelay =
    invoice.status === "paid" && invoice.paid_date
      ? daysBetween(invoice.paid_date, invoice.due_date)
      : null;

  return {
    total,
    customer,
    customerAvgDelay,
    customerPaidCount: customerPaid.length,
    globalDelay,
    daysOverdue,
    daysUntilDue,
    predictedDelayDays: Math.max(0, Math.round(predicted)),
    riskScore,
    riskLabel,
    overduePoints,
    delayPoints,
    sizePoints,
    settlementDelay,
  };
}

function InvoicesPage() {
  const search = useSearch({ from: "/_authenticated/invoices" });
  const { data: snapshot, isLoading } = useSnapshot();
  const upsertInvoice = useUpsertRow("invoices");
  const { canWrite } = useWorkspace();

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [reminderDraft, setReminderDraft] = useState("");
  const [copied, setCopied] = useState(false);

  const currency = snapshot?.business?.currency ?? "INR";
  const businessName = snapshot?.business?.name ?? "Wealth Catalyst";
  const customers = snapshot?.customers ?? [];
  const agent = snapshot ? invoiceAgent(snapshot) : null;

  const selectedInvoice = useMemo(
    () => snapshot?.invoices.find((inv) => inv.id === selectedInvoiceId) ?? null,
    [snapshot, selectedInvoiceId],
  );

  const inspection = useMemo(() => {
    if (!snapshot || !selectedInvoice) return null;
    return computeInvoiceInspection(snapshot, selectedInvoice);
  }, [snapshot, selectedInvoice]);

  const healthPreview = useMemo(() => {
    if (!snapshot || !selectedInvoice) return null;
    if (selectedInvoice.status === "paid" || selectedInvoice.status === "cancelled") return null;
    const before = healthAgent(snapshot);
    const after = healthAgent(
      markInvoicePaid(snapshot, selectedInvoice.id, selectedInvoice.paid_date ?? todayISO()),
    );
    return {
      before: before.score,
      after: after.score,
      delta: after.score - before.score,
    };
  }, [snapshot, selectedInvoice]);

  useEffect(() => {
    if (!selectedInvoice || !inspection) {
      setReminderDraft("");
      setCopied(false);
      return;
    }
    setReminderDraft(
      buildReminderDraft({
        invoice: selectedInvoice,
        customerName: inspection.customer?.name ?? "Valued Customer",
        businessName,
        currency,
        daysOverdue: inspection.daysOverdue,
      }),
    );
    setCopied(false);
  }, [selectedInvoice?.id, businessName, currency]);

  async function handleMarkPaid(invoice: Invoice & { id: string }) {
    const beforeScore = snapshot ? healthAgent(snapshot).score : null;
    const afterScore = snapshot
      ? healthAgent(markInvoicePaid(snapshot, invoice.id, invoice.paid_date ?? todayISO())).score
      : null;

    try {
      await upsertInvoice.mutateAsync({
        id: invoice.id,
        status: "paid",
        paid_date: invoice.paid_date ?? todayISO(),
      });
      if (beforeScore !== null && afterScore !== null) {
        const delta = afterScore - beforeScore;
        const deltaText = delta >= 0 ? `+${delta}` : `${delta}`;
        toast.success(
          `Invoice ${invoice.invoice_number} marked as paid · Health Score ${beforeScore} → ${afterScore} (${deltaText} pts)`,
        );
      } else {
        toast.success(`Invoice ${invoice.invoice_number} marked as paid`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not mark invoice as paid");
    }
  }

  async function handleCopyReminder() {
    if (!reminderDraft.trim()) return;
    try {
      await navigator.clipboard.writeText(reminderDraft);
      setCopied(true);
      toast.success("Payment reminder copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not access clipboard — copy manually from the draft box");
    }
  }

  const totalAgingAmount = agent ? agent.aging.reduce((s, b) => s + b.amount, 0) : 0;

  const fields: Field[] = [
    { name: "invoice_number", label: "Invoice number", type: "text", required: true },
    {
      name: "customer_id",
      label: "Customer",
      type: "select",
      options: customers.map((c) => ({ value: c.id, label: c.name })),
    },
    { name: "issue_date", label: "Issue date", type: "date", required: true },
    { name: "due_date", label: "Due date", type: "date", required: true },
    { name: "amount", label: "Amount", type: "number", required: true, min: 0.01 },
    { name: "tax_amount", label: "Tax amount", type: "number", min: 0 },
    {
      name: "status",
      label: "Status",
      type: "select",
      options: STATUSES.map((s) => ({ value: s, label: s })),
    },
    { name: "paid_date", label: "Paid date", type: "date" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices & receivables"
        description={
          agent
            ? `${formatCurrency(agent.outstanding, currency, true)} outstanding · ${formatCurrency(agent.overdue, currency, true)} overdue · avg delay ${agent.averageDelay} days.`
            : "Loading receivables…"
        }
      />

      {agent && (
        <GlassPanel
          title="Aging distribution & payment risk"
          subtitle="Proportional open receivables across aging buckets · click any invoice below to inspect timeline and send reminder"
          action={<AgentBadge name="Invoice Agent" />}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Open Receivables Distribution</span>
                <span className="num font-semibold text-foreground">
                  {formatCurrency(totalAgingAmount, currency)} total open
                </span>
              </div>
              <div
                className="flex h-3.5 w-full overflow-hidden rounded-full bg-muted/80 p-0.5 ring-1 ring-border/60"
                role="img"
                aria-label="Proportional aging distribution bar"
              >
                {totalAgingAmount > 0 ? (
                  agent.aging.map((bucket) => {
                    if (bucket.amount <= 0) return null;
                    const meta = AGING_META[bucket.bucket] ?? {
                      shortLabel: bucket.bucket,
                      barClass: "bg-primary",
                      dotClass: "bg-primary",
                    };
                    const pct = (bucket.amount / totalAgingAmount) * 100;
                    return (
                      <div
                        key={bucket.bucket}
                        style={{ width: `${pct}%` }}
                        title={`${meta.shortLabel}: ${formatCurrency(bucket.amount, currency)} (${pct.toFixed(1)}%)`}
                        className={cn(
                          "h-full min-w-[6px] first:rounded-l-full last:rounded-r-full transition-all",
                          meta.barClass,
                        )}
                      />
                    );
                  })
                ) : (
                  <div className="h-full w-full rounded-full bg-success/30" />
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-5">
              {agent.aging.map((bucket) => {
                const meta = AGING_META[bucket.bucket] ?? {
                  shortLabel: bucket.bucket,
                  barClass: "bg-primary",
                  dotClass: "bg-primary",
                };
                const share = totalAgingAmount > 0 ? (bucket.amount / totalAgingAmount) * 100 : 0;
                return (
                  <div key={bucket.bucket} className="rounded-xl border border-border/60 bg-muted/40 p-3">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                        <span className={cn("size-2 rounded-full", meta.dotClass)} />
                        {meta.shortLabel}
                      </span>
                      <span className="num text-[10px] text-muted-foreground">
                        {share.toFixed(0)}%
                      </span>
                    </div>
                    <p className="num mt-1.5 text-base font-bold">
                      {formatCurrency(bucket.amount, currency, true)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {bucket.count} {bucket.count === 1 ? "invoice" : "invoices"}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </GlassPanel>
      )}

      <RecordTable<Invoice & { id: string }>
        table="invoices"
        fields={fields}
        rows={(snapshot?.invoices ?? []) as (Invoice & { id: string })[]}
        loading={isLoading}
        defaults={{ issue_date: todayISO(), due_date: todayISO(), status: "sent", tax_amount: 0 }}
        searchKeys={["invoice_number", "status"]}
        initialQuery={search.q}
        initialCategory={search.status}
        dateKey="due_date"
        dateLabel="Due date"
        categoryKey="status"
        categoryLabel="Status"
        categoryOptions={STATUSES}
        getRowLabel={(r) => `Invoice ${r.invoice_number}`}
        addLabel="Add invoice"
        emptyTitle="No invoices yet"
        emptyDescription="Add invoices so the invoice agent can predict late payments and build your aging report."
        onRowClick={(row) => setSelectedInvoiceId(row.id)}
        rowActions={(row) =>
          canWrite && row.status !== "paid" && row.status !== "cancelled" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={upsertInvoice.isPending}
              onClick={() => void handleMarkPaid(row)}
              className="h-8 gap-1 whitespace-nowrap px-2 text-xs text-primary hover:text-primary"
            >
              <CheckCircle2 className="size-3.5" />
              <span>Mark Paid</span>
            </Button>
          ) : null
        }
        columns={[
          {
            key: "number",
            header: "Invoice",
            sortValue: (r) => r.invoice_number,
            render: (r) => <span className="font-medium text-foreground">{r.invoice_number}</span>,
          },
          {
            key: "customer",
            header: "Customer",
            sortValue: (r) => customers.find((c) => c.id === r.customer_id)?.name ?? "",
            render: (r) => customers.find((c) => c.id === r.customer_id)?.name ?? "—",
          },
          {
            key: "due",
            header: "Due",
            sortValue: (r) => r.due_date,
            render: (r) => formatDate(r.due_date),
          },
          {
            key: "status",
            header: "Status",
            sortValue: (r) => r.status,
            render: (r) => (
              <Badge
                variant={
                  r.status === "paid"
                    ? "secondary"
                    : r.status === "overdue"
                      ? "destructive"
                      : "outline"
                }
                className="capitalize"
              >
                {r.status}
              </Badge>
            ),
          },
          {
            key: "risk",
            header: "Risk",
            sortValue: (r) => agent?.risks.find((x) => x.invoiceId === r.id)?.riskScore ?? -1,
            render: (r) => {
              const risk = agent?.risks.find((x) => x.invoiceId === r.id);
              if (!risk) return <span className="text-muted-foreground">—</span>;
              return (
                <span
                  className={
                    risk.riskLabel === "high"
                      ? "text-destructive font-medium"
                      : risk.riskLabel === "medium"
                        ? "text-warning font-medium"
                        : "text-muted-foreground"
                  }
                >
                  {risk.riskScore}/100 · {risk.predictedDelayDays}d
                </span>
              );
            },
          },
          {
            key: "amount",
            header: "Total",
            className: "text-right num font-semibold",
            sortValue: (r) => Number(r.amount) + Number(r.tax_amount),
            render: (r) => formatCurrency(Number(r.amount) + Number(r.tax_amount), currency),
          },
        ]}
      />

      <Sheet
        open={Boolean(selectedInvoice)}
        onOpenChange={(open) => {
          if (!open) setSelectedInvoiceId(null);
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {selectedInvoice && inspection && (
            <div className="space-y-6 pb-6">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2 pr-8">
                  <Badge
                    variant={
                      selectedInvoice.status === "paid"
                        ? "secondary"
                        : selectedInvoice.status === "overdue"
                          ? "destructive"
                          : "outline"
                    }
                    className="capitalize"
                  >
                    {selectedInvoice.status}
                  </Badge>
                  <AgentBadge name="Invoice Agent" />
                </div>
                <SheetTitle className="mt-1 text-xl">
                  Invoice {selectedInvoice.invoice_number}
                </SheetTitle>
                <SheetDescription>
                  {inspection.customer?.name ?? "Walk-in customer"}
                  {inspection.customer?.company ? ` · ${inspection.customer.company}` : ""}
                </SheetDescription>
              </SheetHeader>

              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Total receivable</p>
                    <p className="num mt-0.5 text-2xl font-bold text-foreground">
                      {formatCurrency(inspection.total, currency)}
                    </p>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    <p className="num">Base: {formatCurrency(Number(selectedInvoice.amount), currency)}</p>
                    <p className="num">
                      Tax: {formatCurrency(Number(selectedInvoice.tax_amount), currency)}
                    </p>
                  </div>
                </div>

                {canWrite &&
                  selectedInvoice.status !== "paid" &&
                  selectedInvoice.status !== "cancelled" && (
                    <div className="mt-4 space-y-2 border-t border-border/70 pt-3">
                      <Button
                        type="button"
                        onClick={() => void handleMarkPaid(selectedInvoice)}
                        disabled={upsertInvoice.isPending}
                        className="w-full gap-2"
                      >
                        <CheckCircle2 className="size-4" />
                        {upsertInvoice.isPending ? "Recording payment…" : "Mark as Paid"}
                      </Button>
                      {healthPreview && (
                        <p className="text-center text-[11px] text-muted-foreground">
                          Projected Health Score impact:{" "}
                          <strong className="num text-foreground">
                            {healthPreview.before} → {healthPreview.after}
                          </strong>{" "}
                          ({healthPreview.delta >= 0 ? `+${healthPreview.delta}` : healthPreview.delta}{" "}
                          pts)
                        </p>
                      )}
                    </div>
                  )}
              </div>

              {/* Invoice Timeline: Issued → Due → Overdue/Settled */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <CalendarClock className="size-3.5 text-primary" />
                  <span>Invoice timeline</span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-card p-3.5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                      <span className="size-2 rounded-full bg-primary" />
                      <span>Issued</span>
                    </div>
                    <p className="num text-xs font-medium text-foreground">
                      {formatDate(selectedInvoice.issue_date)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Terms: Net {inspection.customer?.payment_terms_days ?? 30}d
                    </p>
                  </div>

                  <div className="space-y-1 border-l border-border/70 pl-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                      <span
                        className={cn(
                          "size-2 rounded-full",
                          inspection.daysOverdue > 0 && selectedInvoice.status !== "paid"
                            ? "bg-warning"
                            : "bg-primary",
                        )}
                      />
                      <span>Due</span>
                    </div>
                    <p className="num text-xs font-medium text-foreground">
                      {formatDate(selectedInvoice.due_date)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {daysBetween(selectedInvoice.due_date, selectedInvoice.issue_date)}d window
                    </p>
                  </div>

                  <div className="space-y-1 border-l border-border/70 pl-3">
                    {selectedInvoice.status === "paid" ? (
                      <>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-success">
                          <span className="size-2 rounded-full bg-success" />
                          <span>Settled</span>
                        </div>
                        <p className="num text-xs font-medium text-foreground">
                          {selectedInvoice.paid_date ? formatDate(selectedInvoice.paid_date) : "Paid"}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {inspection.settlementDelay === null
                            ? "Collected"
                            : inspection.settlementDelay > 0
                              ? `${inspection.settlementDelay}d after due`
                              : inspection.settlementDelay === 0
                                ? "On due date"
                                : `${Math.abs(inspection.settlementDelay)}d early`}
                        </p>
                      </>
                    ) : inspection.daysOverdue > 0 ? (
                      <>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-destructive">
                          <span className="size-2 rounded-full bg-destructive" />
                          <span>Overdue</span>
                        </div>
                        <p className="num text-xs font-bold text-destructive">
                          {inspection.daysOverdue}d past due
                        </p>
                        <p className="text-[11px] text-muted-foreground">Action required</p>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                          <span className="size-2 rounded-full bg-muted-foreground/50" />
                          <span>Status</span>
                        </div>
                        <p className="num text-xs font-medium text-foreground">
                          Due in {inspection.daysUntilDue}d
                        </p>
                        <p className="text-[11px] text-muted-foreground">Within terms</p>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Customer Historical Delay */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Clock className="size-3.5 text-primary" />
                  <span>Customer payment behaviour</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border bg-card p-3">
                    <p className="text-[11px] text-muted-foreground">Customer avg delay</p>
                    <p className="num mt-1 text-base font-bold text-foreground">
                      {inspection.customerAvgDelay !== null
                        ? `${Math.round(inspection.customerAvgDelay)} days`
                        : "No history"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {inspection.customerPaidCount > 0
                        ? `From ${inspection.customerPaidCount} settled invoice${inspection.customerPaidCount === 1 ? "" : "s"}`
                        : "Using portfolio baseline"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-card p-3">
                    <p className="text-[11px] text-muted-foreground">Portfolio avg delay</p>
                    <p className="num mt-1 text-base font-bold text-foreground">
                      {Math.round(inspection.globalDelay)} days
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Predicted delay: {inspection.predictedDelayDays}d
                    </p>
                  </div>
                </div>
              </div>

              {/* Invoice Agent Risk Score Breakdown */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <ShieldAlert className="size-3.5 text-primary" />
                    <span>Invoice Agent risk breakdown</span>
                  </div>
                  <Badge
                    variant={
                      inspection.riskLabel === "high"
                        ? "destructive"
                        : inspection.riskLabel === "medium"
                          ? "outline"
                          : "secondary"
                    }
                    className="num"
                  >
                    {inspection.riskScore}/100 · {inspection.riskLabel}
                  </Badge>
                </div>

                {selectedInvoice.status === "paid" || selectedInvoice.status === "cancelled" ? (
                  <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground">
                    This invoice is {selectedInvoice.status} and carries 0 open collection risk.
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-border bg-card p-3.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          Overdue aging ({inspection.daysOverdue}d × 1.8)
                        </span>
                        <span className="num font-semibold">{inspection.overduePoints} pts</span>
                      </div>
                      <Progress value={Math.min(100, inspection.overduePoints)} className="h-1.5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          Delay propensity (60% customer · 25% portfolio)
                        </span>
                        <span className="num font-semibold">{inspection.delayPoints} pts</span>
                      </div>
                      <Progress value={Math.min(100, inspection.delayPoints)} className="h-1.5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Exposure size pressure</span>
                        <span className="num font-semibold">{inspection.sizePoints} pts</span>
                      </div>
                      <Progress value={Math.min(100, (inspection.sizePoints / 24) * 100)} className="h-1.5" />
                    </div>
                    {inspection.riskLabel === "high" && (
                      <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          High collection risk — send the payment reminder below and confirm
                          settlement timeline with {inspection.customer?.name ?? "the customer"}.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Copyable / Editable Payment Reminder Draft */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="payment-reminder-draft" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Payment reminder draft
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                    onClick={() =>
                      setReminderDraft(
                        buildReminderDraft({
                          invoice: selectedInvoice,
                          customerName: inspection.customer?.name ?? "Valued Customer",
                          businessName,
                          currency,
                          daysOverdue: inspection.daysOverdue,
                        }),
                      )
                    }
                  >
                    <RotateCcw className="size-3" /> Reset
                  </Button>
                </div>
                <Textarea
                  id="payment-reminder-draft"
                  value={reminderDraft}
                  onChange={(e) => setReminderDraft(e.target.value)}
                  rows={8}
                  className="font-sans text-xs leading-relaxed"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyReminder()}
                    className="flex-1 gap-1.5"
                  >
                    {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                    {copied ? "Copied" : "Copy reminder"}
                  </Button>
                  {inspection.customer?.email && (
                    <Button type="button" variant="outline" size="sm" asChild className="gap-1.5">
                      <a
                        href={`mailto:${encodeURIComponent(inspection.customer.email)}?subject=${encodeURIComponent(`Payment Reminder — Invoice ${selectedInvoice.invoice_number}`)}&body=${encodeURIComponent(reminderDraft)}`}
                      >
                        <Mail className="size-3.5" /> Email client
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
