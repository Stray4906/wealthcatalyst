import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { MonthPoint, Recommendation } from "./agents";
import { formatDate, formatPdfCurrency, sanitizePdfText } from "./format";

export type FinancialReportData = {
  series: MonthPoint[];
  revenue: number;
  expenses: number;
  balance: number;
  health: { score: number; grade: string };
  cash: { runwayMonths: number | null };
  invoices: { outstanding: number; overdue: number };
  tax: {
    quarterLabel: string;
    gstPayable: number;
    gstCollected?: number;
    gstCredit?: number;
    nextFilingDate?: string;
    daysToFiling?: number;
    advanceTaxEstimate?: number;
  };
  recs: Recommendation[];
};

const PDF_OBSIDIAN_BG: [number, number, number] = [9, 10, 13];
const PDF_OBSIDIAN_HEADER: [number, number, number] = [15, 17, 21];
const PDF_GOLD_ACCENT: [number, number, number] = [212, 175, 55];
const PDF_TEXT_DARK: [number, number, number] = [24, 25, 30];
const PDF_TEXT_MUTED: [number, number, number] = [229, 231, 235];
const PDF_ROW_ALT: [number, number, number] = [248, 249, 251];
const PDF_BORDER: [number, number, number] = [226, 228, 233];

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildProfitAndLossCsv(series: MonthPoint[]): string {
  const rows: (string | number)[][] = [
    ["Month", "Revenue", "Expenses", "Profit"],
    ...series.map((m) => [m.label, m.revenue, m.expenses, m.profit]),
  ];
  return rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n");
}

export function buildFinancialBriefingPdf({
  report,
  businessName,
  currency,
  generatedAt = new Date(),
}: {
  report: FinancialReportData;
  businessName: string;
  currency: string;
  generatedAt?: Date;
}): jsPDF {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const code = (currency || "INR").trim().toUpperCase() || "INR";

  // Obsidian top banner with imperial gold rule
  doc.setFillColor(...PDF_OBSIDIAN_BG);
  doc.rect(0, 0, pageWidth, 34, "F");
  doc.setFillColor(...PDF_GOLD_ACCENT);
  doc.rect(0, 34, pageWidth, 1.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...PDF_GOLD_ACCENT);
  doc.text("Wealth Catalyst — Executive Financial Briefing", 14, 17);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...PDF_TEXT_MUTED);
  doc.text(
    sanitizePdfText(`${businessName} · generated ${formatDate(generatedAt)} · ${code}`),
    14,
    26,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...PDF_TEXT_DARK);
  doc.text("Executive summary", 14, 46);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const summary = [
    `Business health score: ${report.health.score}/100 (grade ${report.health.grade})`,
    `Cash position: ${formatPdfCurrency(report.balance, code)}`,
    `Runway: ${report.cash.runwayMonths === null ? "cash-flow positive" : `${report.cash.runwayMonths} months`}`,
    `Receivables outstanding: ${formatPdfCurrency(report.invoices.outstanding, code)} (${formatPdfCurrency(report.invoices.overdue, code)} overdue)`,
    `Estimated GST payable (${report.tax.quarterLabel}): ${formatPdfCurrency(report.tax.gstPayable, code)}`,
  ];
  summary.forEach((line, i) => doc.text(sanitizePdfText(line), 14, 54 + i * 6));

  autoTable(doc, {
    startY: 88,
    head: [["Month", "Revenue", "Expenses", "Profit"]],
    body: report.series.map((m) => [
      m.label,
      formatPdfCurrency(m.revenue, code),
      formatPdfCurrency(m.expenses, code),
      formatPdfCurrency(m.profit, code),
    ]),
    styles: {
      fontSize: 9,
      textColor: PDF_TEXT_DARK,
      lineColor: PDF_BORDER,
    },
    headStyles: {
      fillColor: PDF_OBSIDIAN_HEADER,
      textColor: PDF_GOLD_ACCENT,
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: PDF_ROW_ALT,
    },
    columnStyles: {
      1: { halign: "right" },
      2: { halign: "right" },
      3: { halign: "right" },
    },
  });

  autoTable(doc, {
    head: [["Agent", "Recommendation", "Impact"]],
    body: report.recs.map((r) => [
      sanitizePdfText(r.agent),
      sanitizePdfText(`${r.title} — ${r.action}`),
      r.impact,
    ]),
    styles: {
      fontSize: 9,
      overflow: "linebreak",
      textColor: PDF_TEXT_DARK,
      lineColor: PDF_BORDER,
    },
    columnStyles: {
      0: { cellWidth: 42 },
      1: { cellWidth: "auto" },
      2: { cellWidth: 20 },
    },
    headStyles: {
      fillColor: PDF_OBSIDIAN_HEADER,
      textColor: PDF_GOLD_ACCENT,
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: PDF_ROW_ALT,
    },
  });

  if (
    report.tax.gstCollected !== undefined ||
    report.tax.gstCredit !== undefined ||
    report.tax.advanceTaxEstimate !== undefined
  ) {
    autoTable(doc, {
      head: [["Tax Schedule Item", "Detail", "Amount"]],
      body: [
        [
          "GST Output Collected (18%)",
          sanitizePdfText(report.tax.quarterLabel),
          formatPdfCurrency(report.tax.gstCollected ?? 0, code),
        ],
        [
          "Eligible Input Tax Credit (ITC)",
          "Excludes payroll & rent",
          formatPdfCurrency(report.tax.gstCredit ?? 0, code),
        ],
        [
          "Net GST Payable",
          report.tax.nextFilingDate
            ? sanitizePdfText(
                `Due ${formatDate(report.tax.nextFilingDate)}${
                  report.tax.daysToFiling !== undefined ? ` (${report.tax.daysToFiling}d)` : ""
                }`,
              )
            : sanitizePdfText(report.tax.quarterLabel),
          formatPdfCurrency(report.tax.gstPayable, code),
        ],
        [
          "Estimated Advance Tax",
          "25% of quarterly taxable surplus",
          formatPdfCurrency(report.tax.advanceTaxEstimate ?? 0, code),
        ],
      ],
      styles: {
        fontSize: 9,
        textColor: PDF_TEXT_DARK,
        lineColor: PDF_BORDER,
      },
      columnStyles: {
        2: { halign: "right" },
      },
      headStyles: {
        fillColor: PDF_OBSIDIAN_HEADER,
        textColor: PDF_GOLD_ACCENT,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: PDF_ROW_ALT,
      },
    });
  }

  return doc;
}
