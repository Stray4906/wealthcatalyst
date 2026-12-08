import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, FileText, Printer, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app-shell";
import { useSnapshot } from "@/lib/queries";
import {
  advisorAgent,
  cashBalance,
  cashFlowAgent,
  expenseAgent,
  healthAgent,
  invoiceAgent,
  monthlySeries,
  taxAgent,
} from "@/lib/agents";
import { formatCurrency, formatDate, formatPdfCurrency } from "@/lib/format";
import { buildFinancialBriefingPdf, buildProfitAndLossCsv } from "@/lib/report-export";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => ({
    meta: [
      { title: "Financial Briefings & Reports — Wealth Catalyst" },
      {
        name: "description",
        content: "Generate an institutional-grade financial briefing PDF in one click.",
      },
      { property: "og:title", content: "Financial Briefings & Reports — Wealth Catalyst" },
      { property: "og:description", content: "Export a full financial briefing as PDF or CSV." },
    ],
  }),
  component: ReportsPage,
});

function ReportsPage() {
  const { data: snapshot, isLoading } = useSnapshot();
  const [busy, setBusy] = useState(false);
  const currency = (snapshot?.business?.currency ?? "INR").trim().toUpperCase() || "INR";

  const report = useMemo(() => {
    if (!snapshot) return null;
    const series = monthlySeries(snapshot.incomes, snapshot.expenses, 12);
    return {
      series,
      revenue: series.reduce((s, m) => s + m.revenue, 0),
      expenses: series.reduce((s, m) => s + m.expenses, 0),
      health: healthAgent(snapshot),
      cash: cashFlowAgent(snapshot),
      invoices: invoiceAgent(snapshot),
      expense: expenseAgent(snapshot.expenses),
      tax: taxAgent(snapshot),
      recs: advisorAgent(snapshot),
      balance: cashBalance(snapshot),
    };
  }, [snapshot]);

  function exportCsv() {
    if (!report) return;
    const csv = buildProfitAndLossCsv(report.series);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "wealthcatalyst-profit-and-loss.csv";
    link.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exported");
  }

  function exportPdf() {
    if (!report || !snapshot) return;
    setBusy(true);
    try {
      const doc = buildFinancialBriefingPdf({
        report,
        businessName: snapshot.business?.name ?? "Your business",
        currency,
      });
      doc.save("wealthcatalyst-financial-briefing.pdf");
      toast.success("PDF report generated");
    } finally {
      setBusy(false);
    }
  }

  const profit = (report?.revenue ?? 0) - (report?.expenses ?? 0);
  const profitMargin =
    report && report.revenue > 0 ? ((profit / report.revenue) * 100).toFixed(1) : "—";
  const businessName = snapshot?.business?.name ?? "Your business";
  const businessIndustry = snapshot?.business?.industry ?? "Enterprise Operations";
  const businessGstin = snapshot?.business?.gstin;
  const generatedLabel = formatDate(new Date());

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Live A4 Executive Briefing Preview — exportable as CSV or obsidian-gold PDF in one click."
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="gap-2"
              onClick={() => window.print()}
              disabled={!report}
            >
              <Printer className="size-4" /> Print
            </Button>
            <Button variant="outline" className="gap-2" onClick={exportCsv} disabled={!report}>
              <Download className="size-4" /> CSV
            </Button>
            <Button className="gap-2" onClick={exportPdf} disabled={!report || busy}>
              <FileText className="size-4" /> {busy ? "Building…" : "Download PDF"}
            </Button>
          </div>
        }
      />

      {isLoading || !report ? (
        <div className="mx-auto max-w-[840px] space-y-4 rounded-xl border border-border bg-card p-8">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div className="mx-auto max-w-[840px]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-primary" />
              Live A4 Executive Briefing Preview · updates automatically from your ledger
            </span>
            <span className="num">PDF currency format: {formatPdfCurrency(report.balance, currency)}</span>
          </div>

          {/* Paper-styled A4 Executive Briefing Sheet */}
          <article
            aria-label="Live A4 Executive Briefing Preview"
            className="overflow-hidden rounded-xl border border-[#D8DCE3] bg-white text-[#18191E] shadow-[0_18px_50px_-12px_rgba(9,10,13,0.32)] print:rounded-none print:border-0 print:shadow-none"
          >
            {/* 1. Company Header — Obsidian & Imperial Gold Masthead */}
            <header className="border-b-[3px] border-[#D4AF37] bg-[#090A0D] px-6 py-6 text-[#F4F5F6] sm:px-9 sm:py-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D4AF37]">
                    Wealth Catalyst · Executive Financial Briefing
                  </p>
                  <h2 className="text-2xl font-bold tracking-tight text-white">{businessName}</h2>
                  <p className="text-xs text-[#B5BAC7]">
                    {businessIndustry}
                    {businessGstin ? ` · GSTIN ${businessGstin}` : ""} · Generated{" "}
                    {generatedLabel} · Currency {currency}
                  </p>
                </div>

                <div className="rounded-lg border border-[#D4AF37]/40 bg-[#14171E] px-4 py-2.5 text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B5BAC7]">
                    Business Health
                  </p>
                  <p className="num mt-0.5 text-xl font-bold text-[#D4AF37]">
                    {report.health.score}
                    <span className="text-xs font-medium text-[#B5BAC7]">/100</span>{" "}
                    <span className="ml-1 rounded bg-[#D4AF37]/15 px-1.5 py-0.5 text-xs text-[#F3D97D]">
                      Grade {report.health.grade}
                    </span>
                  </p>
                </div>
              </div>
            </header>

            <div className="space-y-7 px-6 py-7 sm:px-9 sm:py-8">
              {/* 2. Health Score Summary & Financial Position */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E4E6EC] pb-2">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#0D0E12]">
                    1. Health Score Summary &amp; Financial Position
                  </h3>
                  <span className="text-xs font-medium text-[#585C68]">
                    {report.health.summary}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3">
                    <p className="text-[11px] font-medium text-[#585C68]">Cash Position</p>
                    <p className="num mt-1 text-base font-bold text-[#0D0E12]">
                      {formatCurrency(report.balance, currency, true)}
                    </p>
                    <p className="text-[10px] text-[#6B7080]">
                      Runway:{" "}
                      {report.cash.runwayMonths === null
                        ? "Cash-flow positive"
                        : `${report.cash.runwayMonths} months`}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3">
                    <p className="text-[11px] font-medium text-[#585C68]">Revenue (12M)</p>
                    <p className="num mt-1 text-base font-bold text-[#0D0E12]">
                      {formatCurrency(report.revenue, currency, true)}
                    </p>
                    <p className="text-[10px] text-[#6B7080]">Rolling 12-month inflow</p>
                  </div>

                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3">
                    <p className="text-[11px] font-medium text-[#585C68]">Expenses (12M)</p>
                    <p className="num mt-1 text-base font-bold text-[#0D0E12]">
                      {formatCurrency(report.expenses, currency, true)}
                    </p>
                    <p className="text-[10px] text-[#6B7080]">Operating outflows</p>
                  </div>

                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3">
                    <p className="text-[11px] font-medium text-[#585C68]">Net Profit (12M)</p>
                    <p
                      className={
                        profit >= 0
                          ? "num mt-1 text-base font-bold text-[#0B6B3B]"
                          : "num mt-1 text-base font-bold text-[#BF2222]"
                      }
                    >
                      {formatCurrency(profit, currency, true)}
                    </p>
                    <p className="text-[10px] text-[#6B7080]">Net margin: {profitMargin}%</p>
                  </div>
                </div>

                {/* 5-Factor Health Component Breakdown */}
                <div className="grid gap-2.5 sm:grid-cols-5">
                  {report.health.components.map((comp) => (
                    <div
                      key={comp.key}
                      className="rounded-lg border border-[#E4E6EC] bg-white p-2.5"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#18191E]">{comp.label}</span>
                        <span className="num font-bold text-[#825800]">{comp.score}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EBEDF2]">
                        <div
                          className="h-full rounded-full bg-[#D4AF37]"
                          style={{ width: `${comp.score}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-[10px] leading-snug text-[#585C68]">
                        {Math.round(comp.weight * 100)}% wt · {comp.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* 3. Key Agent Verdicts */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E4E6EC] pb-2">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#0D0E12]">
                    2. Key Agent Verdicts
                  </h3>
                  <span className="text-xs text-[#585C68]">
                    Autonomous audit across 6 specialist CFO agents
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3 text-xs">
                    <p className="font-semibold text-[#825800]">Cash Flow Agent</p>
                    <p className="mt-1 text-[#18191E]">
                      3-month projected cash:{" "}
                      <strong className="num">
                        {formatCurrency(
                          report.cash.points[report.cash.points.length - 1]?.cash ?? report.balance,
                          currency,
                        )}
                      </strong>{" "}
                      ({report.cash.confidence}% model confidence).
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3 text-xs">
                    <p className="font-semibold text-[#825800]">Invoice Agent</p>
                    <p className="mt-1 text-[#18191E]">
                      <strong className="num">
                        {formatCurrency(report.invoices.outstanding, currency)}
                      </strong>{" "}
                      outstanding ·{" "}
                      <strong className="num text-[#BF2222]">
                        {formatCurrency(report.invoices.overdue, currency)}
                      </strong>{" "}
                      overdue (avg delay {report.invoices.averageDelay}d).
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3 text-xs">
                    <p className="font-semibold text-[#825800]">Expense Intelligence Agent</p>
                    <p className="mt-1 text-[#18191E]">
                      <strong className="num">{report.expense.anomalies.length}</strong> anomalies
                      and <strong className="num">{report.expense.duplicates.length}</strong>{" "}
                      duplicate pairs flagged · MTD drift{" "}
                      <span className="num">
                        {report.expense.monthOverMonth >= 0 ? "+" : ""}
                        {report.expense.monthOverMonth.toFixed(1)}%
                      </span>
                      .
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E4E6EC] bg-[#FBFBFC] p-3 text-xs">
                    <p className="font-semibold text-[#825800]">Tax &amp; Compliance Agent</p>
                    <p className="mt-1 text-[#18191E]">
                      {report.tax.quarterLabel} net GST payable{" "}
                      <strong className="num">
                        {formatCurrency(report.tax.gstPayable, currency)}
                      </strong>{" "}
                      · filing due in {report.tax.daysToFiling} days.
                    </p>
                  </div>
                </div>

                {report.recs.length > 0 && (
                  <div className="overflow-hidden rounded-lg border border-[#E4E6EC]">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-[#0F1115] text-left text-[#D4AF37]">
                          <th className="px-3 py-2 font-semibold">Agent</th>
                          <th className="px-3 py-2 font-semibold">Verdict &amp; Action</th>
                          <th className="px-3 py-2 text-right font-semibold">Impact</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.recs.map((r, idx) => (
                          <tr
                            key={r.id}
                            className={idx % 2 === 1 ? "bg-[#F8F9FB]" : "bg-white"}
                          >
                            <td className="px-3 py-2 font-medium text-[#18191E]">{r.agent}</td>
                            <td className="px-3 py-2 text-[#2E313B]">
                              <span className="font-semibold text-[#0D0E12]">{r.title}</span> —{" "}
                              {r.action}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <span
                                className={
                                  r.impact === "high"
                                    ? "inline-block rounded bg-[#FEE2E2] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#991B1B]"
                                    : "inline-block rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#92400E]"
                                }
                              >
                                {r.impact}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* 4. 12-Month P&L */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E4E6EC] pb-2">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#0D0E12]">
                    3. 12-Month Profit &amp; Loss Statement
                  </h3>
                  <span className="text-xs text-[#585C68]">Rolling 12-month performance</span>
                </div>

                <div className="overflow-x-auto rounded-lg border border-[#E4E6EC]">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#0F1115] text-left text-[#D4AF37]">
                        <th className="px-3 py-2 font-semibold">Month</th>
                        <th className="px-3 py-2 text-right font-semibold">Revenue</th>
                        <th className="px-3 py-2 text-right font-semibold">Expenses</th>
                        <th className="px-3 py-2 text-right font-semibold">Net Profit</th>
                        <th className="px-3 py-2 text-right font-semibold">Margin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.series.map((m, idx) => (
                        <tr
                          key={m.key}
                          className={
                            idx % 2 === 1
                              ? "border-t border-[#E4E6EC] bg-[#F8F9FB]"
                              : "border-t border-[#E4E6EC] bg-white"
                          }
                        >
                          <td className="px-3 py-1.5 font-medium text-[#18191E]">{m.label}</td>
                          <td className="num px-3 py-1.5 text-right text-[#18191E]">
                            {formatCurrency(m.revenue, currency)}
                          </td>
                          <td className="num px-3 py-1.5 text-right text-[#18191E]">
                            {formatCurrency(m.expenses, currency)}
                          </td>
                          <td
                            className={
                              m.profit >= 0
                                ? "num px-3 py-1.5 text-right font-semibold text-[#0B6B3B]"
                                : "num px-3 py-1.5 text-right font-semibold text-[#BF2222]"
                            }
                          >
                            {formatCurrency(m.profit, currency)}
                          </td>
                          <td className="num px-3 py-1.5 text-right text-[#585C68]">
                            {m.revenue > 0 ? `${((m.profit / m.revenue) * 100).toFixed(1)}%` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#0F1115] bg-[#F4F5F7] font-bold text-[#0D0E12]">
                        <td className="px-3 py-2">12-Month Total</td>
                        <td className="num px-3 py-2 text-right">
                          {formatCurrency(report.revenue, currency)}
                        </td>
                        <td className="num px-3 py-2 text-right">
                          {formatCurrency(report.expenses, currency)}
                        </td>
                        <td
                          className={
                            profit >= 0
                              ? "num px-3 py-2 text-right text-[#0B6B3B]"
                              : "num px-3 py-2 text-right text-[#BF2222]"
                          }
                        >
                          {formatCurrency(profit, currency)}
                        </td>
                        <td className="num px-3 py-2 text-right">{profitMargin}%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>

              {/* 5. Tax Schedule */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E4E6EC] pb-2">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#0D0E12]">
                    4. Tax &amp; Compliance Schedule
                  </h3>
                  <span className="text-xs text-[#585C68]">
                    {report.tax.quarterLabel} · Next filing {formatDate(report.tax.nextFilingDate)}{" "}
                    ({report.tax.daysToFiling}d)
                  </span>
                </div>

                <div className="overflow-hidden rounded-lg border border-[#E4E6EC]">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#0F1115] text-left text-[#D4AF37]">
                        <th className="px-3 py-2 font-semibold">Tax Component</th>
                        <th className="px-3 py-2 font-semibold">Basis &amp; Notes</th>
                        <th className="px-3 py-2 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t border-[#E4E6EC] bg-white">
                        <td className="px-3 py-2 font-medium text-[#18191E]">
                          GST Output Collected
                        </td>
                        <td className="px-3 py-2 text-[#585C68]">
                          18% estimated output GST on {report.tax.quarterLabel} revenue
                        </td>
                        <td className="num px-3 py-2 text-right font-semibold text-[#18191E]">
                          {formatCurrency(report.tax.gstCollected, currency)}
                        </td>
                      </tr>
                      <tr className="border-t border-[#E4E6EC] bg-[#F8F9FB]">
                        <td className="px-3 py-2 font-medium text-[#18191E]">
                          Input Tax Credit (ITC)
                        </td>
                        <td className="px-3 py-2 text-[#585C68]">
                          18% eligible vendor spend (excludes Payroll &amp; Rent)
                        </td>
                        <td className="num px-3 py-2 text-right font-semibold text-[#0B6B3B]">
                          -{formatCurrency(report.tax.gstCredit, currency)}
                        </td>
                      </tr>
                      <tr className="border-t border-[#E4E6EC] bg-white">
                        <td className="px-3 py-2 font-bold text-[#0D0E12]">Net GST Payable</td>
                        <td className="px-3 py-2 text-[#585C68]">
                          Due {formatDate(report.tax.nextFilingDate)} ({report.tax.daysToFiling}{" "}
                          days remaining)
                        </td>
                        <td className="num px-3 py-2 text-right font-bold text-[#825800]">
                          {formatCurrency(report.tax.gstPayable, currency)}
                        </td>
                      </tr>
                      <tr className="border-t border-[#E4E6EC] bg-[#F8F9FB]">
                        <td className="px-3 py-2 font-medium text-[#18191E]">
                          Estimated Advance Tax
                        </td>
                        <td className="px-3 py-2 text-[#585C68]">
                          25% provision on quarterly net operating surplus
                        </td>
                        <td className="num px-3 py-2 text-right font-semibold text-[#18191E]">
                          {formatCurrency(report.tax.advanceTaxEstimate, currency)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E6EC] pt-4 text-[10px] text-[#6B7080]">
                <span>Wealth Catalyst Autonomous CFO Platform · Confidential Executive Briefing</span>
                <span>PDF export renders ISO codes ({currency}) in Helvetica</span>
              </footer>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
