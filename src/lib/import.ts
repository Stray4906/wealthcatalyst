/**
 * Import engine for external accounting data.
 * Handles CSV/TSV exports (Tally, Zoho Books, Winman, QuickBooks, Excel-saved CSV)
 * and Tally XML day books with source-specific presets, date orders, and tax/ledger rules.
 */

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { localDb } from "./local-db";
import { getExpenseCategories, getIncomeCategories } from "./types";
import type { WorkspaceTarget } from "./workspace-context";
import { canWriteLedger } from "./workspace-mode";

export type TargetTable =
  "incomes" | "expenses" | "invoices" | "customers" | "suppliers" | "inventory_items";

export type ParsedFile = {
  headers: string[];
  rows: Record<string, string>[];
  fileName: string;
};

export type FieldSpec = {
  name: string;
  label: string;
  required?: boolean;
  kind: "text" | "number" | "date";
  aliases: string[];
};

export type DateOrder = "dmy" | "mdy" | "auto";

export const SOURCES = [
  { id: "auto", label: "Auto-detect", hint: "Works with most exports" },
  { id: "tally", label: "Tally (CSV / XML)", hint: "Day book, ledger vouchers" },
  { id: "zoho", label: "Zoho Books", hint: "Invoices, expenses, contacts" },
  { id: "winman", label: "Winman", hint: "Books & GST exports" },
  { id: "quickbooks", label: "QuickBooks / Xero", hint: "Transaction reports" },
  { id: "csv", label: "Generic CSV", hint: "Any spreadsheet export" },
] as const;

export type SourceId = (typeof SOURCES)[number]["id"];

export type SourcePreset = {
  id: SourceId;
  label: string;
  dateOrder: DateOrder;
  mappingHints: string[];
  priorityAliases: Partial<Record<TargetTable, Record<string, string[]>>>;
};

export const SOURCE_PRESETS: Record<SourceId, SourcePreset> = {
  auto: {
    id: "auto",
    label: "Auto-detect",
    dateOrder: "auto",
    mappingHints: [
      "Columns are matched automatically across common accounting export headers.",
      "Select a specific platform above if your export uses Debit/Credit splits, US MM/DD/YYYY dates, or separate GST tax columns.",
    ],
    priorityAliases: {},
  },
  tally: {
    id: "tally",
    label: "Tally (CSV / XML)",
    dateOrder: "dmy",
    mappingHints: [
      "Tally Debit/Credit preset: maps Credit to Income and Debit to Expenses so opposite-side vouchers are skipped cleanly.",
      "Supports DD-MM-YYYY and Tally XML YYYYMMDD dates, Particulars/Party Ledger Name, and Voucher Type categories.",
    ],
    priorityAliases: {
      incomes: {
        date: ["date", "voucher date", "vch date"],
        amount: ["credit", "credit amount", "cr", "credit inr", "amount"],
        source: ["particulars", "party ledger name", "party name", "ledger name", "party"],
        category: ["voucher type", "vch type", "ledger group", "group", "category"],
        notes: ["narration", "remarks", "voucher no"],
      },
      expenses: {
        date: ["date", "voucher date", "vch date"],
        amount: ["debit", "debit amount", "dr", "debit inr", "amount"],
        vendor: ["particulars", "party ledger name", "party name", "ledger name", "vendor"],
        category: ["voucher type", "vch type", "ledger group", "group", "category"],
        notes: ["narration", "remarks", "voucher no"],
      },
      invoices: {
        invoice_number: ["voucher no", "vch no", "invoice no", "invoice number", "reference"],
        issue_date: ["date", "voucher date", "invoice date"],
        amount: ["taxable value", "assessable value", "amount", "gross total", "total"],
        tax_amount: ["gst", "gst amount", "tax amount", "igst", "cgst", "sgst"],
        customer_name: ["particulars", "party ledger name", "party name", "customer name"],
      },
      customers: {
        name: ["ledger name", "party name", "particulars", "name", "customer name"],
        gstin: ["gstin uin", "gstin", "gst no", "gst number"],
      },
    },
  },
  zoho: {
    id: "zoho",
    label: "Zoho Books",
    dateOrder: "dmy",
    mappingHints: [
      "Zoho Books preset: maps SubTotal to pre-tax invoice Amount and Tax Total / Item Tax Amount (or CGST + SGST + IGST) to Tax.",
      "Expenses automatically pair Paid Through to Payment Method and Expense Account to Category.",
    ],
    priorityAliases: {
      invoices: {
        invoice_number: ["invoice number", "invoice#", "invoice no"],
        issue_date: ["invoice date", "date"],
        due_date: ["due date", "expected payment date"],
        amount: ["subtotal", "sub total", "bcy sub total", "total", "bcy total", "amount"],
        tax_amount: ["tax total", "item tax amount", "tax amount", "bcy tax total", "tax"],
        status: ["invoice status", "status"],
        paid_date: ["last payment date", "paid date", "payment date"],
        customer_name: ["customer name", "contact name"],
      },
      expenses: {
        date: ["expense date", "date"],
        amount: ["total", "bcy total", "amount", "sub total"],
        vendor: ["vendor name", "merchant", "vendor"],
        category: ["expense account", "category name", "account", "category"],
        payment_method: ["paid through", "payment mode", "payment method"],
        notes: ["description", "notes", "reference#"],
      },
      incomes: {
        date: ["date", "payment date", "invoice date"],
        amount: ["bcy total", "total", "amount", "sub total"],
        source: ["customer name", "contact name", "reference#"],
        category: ["account", "category name", "category"],
        notes: ["description", "notes"],
      },
      customers: {
        name: ["display name", "customer name", "contact name", "name"],
        company: ["company name", "company"],
        gstin: ["gstin", "gst identification number", "tax id"],
        payment_terms_days: ["payment terms", "credit days"],
      },
    },
  },
  winman: {
    id: "winman",
    label: "Winman",
    dateOrder: "dmy",
    mappingHints: [
      "Winman GST preset: maps Taxable Value / Assessable Value to Amount and sums IGST + CGST + SGST columns when Total Tax is not present.",
      "Maps Party GSTIN, Bill No / Voucher No, and DD-MM-YYYY Indian fiscal dates.",
    ],
    priorityAliases: {
      invoices: {
        invoice_number: ["bill no", "invoice no", "voucher no", "doc no", "invoice number"],
        issue_date: ["bill date", "invoice date", "voucher date", "date"],
        amount: ["taxable value", "assessable value", "basic value", "amount", "invoice value"],
        tax_amount: ["total tax", "tax amount", "gst amount", "igst", "cgst", "sgst"],
        customer_name: ["party name", "customer name", "ledger name"],
      },
      expenses: {
        date: ["bill date", "voucher date", "date"],
        amount: ["taxable value", "bill amount", "debit", "amount", "total"],
        vendor: ["party name", "supplier name", "vendor name", "particulars"],
        category: ["nature of expense", "expense head", "account head", "category"],
      },
      customers: {
        name: ["party name", "customer name", "name"],
        gstin: ["party gstin", "gstin", "gstin uin", "gst no"],
      },
    },
  },
  quickbooks: {
    id: "quickbooks",
    label: "QuickBooks / Xero",
    dateOrder: "mdy",
    mappingHints: [
      "QuickBooks / Xero preset: parses MM/DD/YYYY US dates cleanly and maps Name, Account/Split, and Memo/Description.",
      "Maps Credit to Income and Debit to Expenses when transaction registers include both columns.",
    ],
    priorityAliases: {
      incomes: {
        date: ["transaction date", "date", "txn date"],
        amount: ["credit", "amount", "total"],
        source: ["name", "customer", "payee", "description"],
        category: ["account", "split", "class", "transaction type", "category"],
        notes: ["memo description", "memo", "description"],
      },
      expenses: {
        date: ["transaction date", "date", "txn date"],
        amount: ["debit", "amount", "total"],
        vendor: ["name", "payee", "vendor", "supplier"],
        category: ["account", "split", "class", "transaction type", "category"],
        notes: ["memo description", "memo", "description"],
      },
      invoices: {
        invoice_number: ["num", "no", "invoice number", "ref number"],
        issue_date: ["date", "transaction date", "invoice date"],
        due_date: ["due date"],
        amount: ["sub total", "subtotal", "amount", "open balance", "total"],
        tax_amount: ["sales tax", "tax", "tax amount"],
        customer_name: ["name", "customer", "customer name"],
      },
    },
  },
  csv: {
    id: "csv",
    label: "Generic CSV",
    dateOrder: "auto",
    mappingHints: [
      "Generic spreadsheet preset: supports comma, semicolon, tab, or pipe-delimited CSV/TSV files.",
      "Match columns below to preview and validate rows before importing.",
    ],
    priorityAliases: {},
  },
};

export function getSourcePreset(source: SourceId = "auto"): SourcePreset {
  return SOURCE_PRESETS[source] ?? SOURCE_PRESETS.auto;
}

export const TARGETS: { id: TargetTable; label: string; fields: FieldSpec[] }[] = [
  {
    id: "incomes",
    label: "Income / Sales",
    fields: [
      {
        name: "date",
        label: "Date",
        required: true,
        kind: "date",
        aliases: [
          "date",
          "voucher date",
          "txn date",
          "transaction date",
          "invoice date",
          "posting date",
        ],
      },
      {
        name: "amount",
        label: "Amount",
        required: true,
        kind: "number",
        aliases: [
          "amount",
          "credit",
          "total",
          "value",
          "gross amount",
          "debit amount",
          "amount (inr)",
          "grand total",
        ],
      },
      {
        name: "source",
        label: "Source / Party",
        kind: "text",
        aliases: [
          "particulars",
          "party",
          "party name",
          "customer name",
          "ledger",
          "ledger name",
          "source",
          "description",
          "narration",
          "account",
        ],
      },
      {
        name: "category",
        label: "Category",
        kind: "text",
        aliases: ["category", "voucher type", "type", "item", "class"],
      },
      {
        name: "notes",
        label: "Notes",
        kind: "text",
        aliases: ["narration", "notes", "remarks", "memo", "reference"],
      },
    ],
  },
  {
    id: "expenses",
    label: "Expenses / Purchases",
    fields: [
      {
        name: "date",
        label: "Date",
        required: true,
        kind: "date",
        aliases: [
          "date",
          "voucher date",
          "txn date",
          "transaction date",
          "bill date",
          "expense date",
        ],
      },
      {
        name: "amount",
        label: "Amount",
        required: true,
        kind: "number",
        aliases: [
          "amount",
          "debit",
          "total",
          "value",
          "gross amount",
          "amount (inr)",
          "grand total",
        ],
      },
      {
        name: "vendor",
        label: "Vendor",
        kind: "text",
        aliases: [
          "particulars",
          "party",
          "party name",
          "vendor",
          "vendor name",
          "supplier",
          "ledger",
          "ledger name",
          "account",
          "paid to",
        ],
      },
      {
        name: "category",
        label: "Category",
        kind: "text",
        aliases: ["category", "expense account", "voucher type", "type", "head", "class"],
      },
      {
        name: "payment_method",
        label: "Payment method",
        kind: "text",
        aliases: ["payment method", "mode", "paid through", "payment mode", "bank"],
      },
      {
        name: "notes",
        label: "Notes",
        kind: "text",
        aliases: ["narration", "notes", "remarks", "memo", "reference"],
      },
    ],
  },
  {
    id: "invoices",
    label: "Invoices / Receivables",
    fields: [
      {
        name: "invoice_number",
        label: "Invoice no.",
        required: true,
        kind: "text",
        aliases: [
          "invoice number",
          "invoice no",
          "invoice#",
          "voucher no",
          "bill no",
          "document number",
          "reference",
        ],
      },
      {
        name: "issue_date",
        label: "Issue date",
        required: true,
        kind: "date",
        aliases: ["invoice date", "issue date", "date", "voucher date"],
      },
      {
        name: "due_date",
        label: "Due date",
        kind: "date",
        aliases: ["due date", "expected payment date", "maturity date"],
      },
      {
        name: "amount",
        label: "Amount",
        required: true,
        kind: "number",
        aliases: ["amount", "total", "invoice amount", "grand total", "balance", "value"],
      },
      {
        name: "tax_amount",
        label: "Tax",
        kind: "number",
        aliases: ["tax", "tax amount", "gst", "gst amount", "cgst", "vat"],
      },
      {
        name: "status",
        label: "Status",
        kind: "text",
        aliases: ["status", "invoice status", "payment status"],
      },
      {
        name: "paid_date",
        label: "Paid date",
        kind: "date",
        aliases: ["paid date", "payment date", "settled on"],
      },
      {
        name: "customer_name",
        label: "Customer name",
        kind: "text",
        aliases: ["customer name", "party name", "customer", "party", "billed to", "ledger name"],
      },
    ],
  },
  {
    id: "customers",
    label: "Customers",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
        kind: "text",
        aliases: [
          "name",
          "customer name",
          "party name",
          "ledger name",
          "display name",
          "company name",
        ],
      },
      {
        name: "email",
        label: "Email",
        kind: "text",
        aliases: ["email", "email address", "e-mail"],
      },
      {
        name: "phone",
        label: "Phone",
        kind: "text",
        aliases: ["phone", "mobile", "contact", "phone number"],
      },
      {
        name: "company",
        label: "Company",
        kind: "text",
        aliases: ["company", "company name", "organisation", "organization"],
      },
      {
        name: "gstin",
        label: "GSTIN",
        kind: "text",
        aliases: ["gstin", "gst no", "gst number", "tax id", "gst identification number"],
      },
      {
        name: "payment_terms_days",
        label: "Payment terms (days)",
        kind: "number",
        aliases: ["payment terms", "credit days", "terms", "credit period"],
      },
    ],
  },
  {
    id: "suppliers",
    label: "Suppliers",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
        kind: "text",
        aliases: [
          "name",
          "supplier name",
          "vendor name",
          "party name",
          "ledger name",
          "display name",
        ],
      },
      { name: "email", label: "Email", kind: "text", aliases: ["email", "email address"] },
      { name: "phone", label: "Phone", kind: "text", aliases: ["phone", "mobile", "contact"] },
      {
        name: "category",
        label: "Category",
        kind: "text",
        aliases: ["category", "group", "type", "expense head"],
      },
    ],
  },
  {
    id: "inventory_items",
    label: "Inventory",
    fields: [
      {
        name: "name",
        label: "Item name",
        required: true,
        kind: "text",
        aliases: ["name", "item name", "stock item", "product", "description"],
      },
      {
        name: "sku",
        label: "SKU",
        kind: "text",
        aliases: ["sku", "item code", "code", "part number", "hsn"],
      },
      {
        name: "quantity",
        label: "Quantity",
        kind: "number",
        aliases: ["quantity", "qty", "closing balance", "stock", "closing qty"],
      },
      {
        name: "unit_cost",
        label: "Unit cost",
        kind: "number",
        aliases: ["unit cost", "cost", "purchase rate", "rate", "cost price"],
      },
      {
        name: "unit_price",
        label: "Unit price",
        kind: "number",
        aliases: ["unit price", "selling price", "sale rate", "price", "mrp"],
      },
      {
        name: "reorder_level",
        label: "Reorder level",
        kind: "number",
        aliases: ["reorder level", "minimum stock", "reorder point", "min qty"],
      },
    ],
  },
];

/* ---------------------------------- parsing --------------------------------- */

function detectDelimiter(line: string): string {
  const counts = [",", ";", "\t", "|"].map((d) => [d, line.split(d).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![1] > 1 ? counts[0]![0] : ",";
}

/** Minimal RFC-4180 CSV reader with quote support. */
function splitRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

function isSummaryFooterRow(row: Record<string, string>): boolean {
  const values = Object.values(row).map((v) => v.trim().toLowerCase());
  const hasTotalLabel = values.some((v) => v === "total" || v === "grand total");
  if (!hasTotalLabel) return false;
  const dateLike = Object.entries(row).some(([k, v]) => /date/i.test(k) && v.trim() !== "");
  return !dateLike;
}

export function parseCsv(text: string, fileName: string, source: SourceId = "auto"): ParsedFile {
  const clean = text.replace(/^\uFEFF/, "");
  const lines = clean.split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0) return { headers: [], rows: [], fileName };
  const sampleLine = lines.find((l) => detectDelimiter(l) !== ",") ?? lines[0]!;
  const delimiter = detectDelimiter(sampleLine);
  let grid = splitRows(clean, delimiter);

  // Skip preamble/title lines some exports (Tally, Winman, QuickBooks) add before the header row.
  const widest = Math.max(...grid.map((r) => r.length));
  const headerIndex = grid.findIndex(
    (r) => r.filter((c) => c.trim() !== "").length >= Math.min(2, widest),
  );
  if (headerIndex > 0) grid = grid.slice(headerIndex);

  const rawHeaders = (grid[0] ?? []).map((h, i) => h.trim() || `Column ${i + 1}`);
  const headers = rawHeaders.map((h, i) => (rawHeaders.indexOf(h) === i ? h : `${h} (${i + 1})`));
  const rows = grid
    .slice(1)
    .map((cells) => {
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = (cells[i] ?? "").trim();
      });
      return row;
    })
    .filter((r) => Object.values(r).some((v) => v !== ""))
    .filter((r) => (source === "tally" || source === "winman" ? !isSummaryFooterRow(r) : true));
  return { headers, rows, fileName };
}

/** Flattens a Tally XML export (day book / ledger voucher dump) into rows. */
export function parseTallyXml(text: string, fileName: string): ParsedFile {
  const vouchers = text.match(/<VOUCHER[\s\S]*?<\/VOUCHER>/gi) ?? [];
  const tag = (chunk: string, name: string) => {
    const match = chunk.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
    return match ? match[1]!.replace(/<[^>]+>/g, "").trim() : "";
  };
  const toIso = (raw: string) =>
    /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : raw;

  const rows = vouchers.map((v) => {
    const amounts = [...v.matchAll(/<AMOUNT>([^<]*)<\/AMOUNT>/gi)].map((m) =>
      Math.abs(Number(m[1]!.replace(/[^0-9.-]/g, ""))),
    );
    const voucherType = tag(v, "VOUCHERTYPENAME");
    const maxAmt = Math.max(0, ...amounts.filter((n) => Number.isFinite(n)));
    const isCreditVoucher = /sales|receipt|income|credit note/i.test(voucherType);
    const isDebitVoucher = /purchase|payment|expense|journal|debit note/i.test(voucherType);

    return {
      Date: toIso(tag(v, "DATE")),
      "Voucher No": tag(v, "VOUCHERNUMBER"),
      "Voucher Type": voucherType,
      "Party Name": tag(v, "PARTYLEDGERNAME") || tag(v, "PARTYNAME"),
      Narration: tag(v, "NARRATION"),
      Amount: String(maxAmt),
      Debit: isDebitVoucher ? String(maxAmt) : "",
      Credit: isCreditVoucher ? String(maxAmt) : "",
    };
  });

  const headers = [
    "Date",
    "Voucher No",
    "Voucher Type",
    "Party Name",
    "Narration",
    "Amount",
    "Debit",
    "Credit",
  ];
  return { headers, rows: rows.filter((r) => r.Date || r.Amount !== "0"), fileName };
}

export async function parseFile(file: File, source: SourceId = "auto"): Promise<ParsedFile> {
  const text = await file.text();
  const isXml = /\.xml$/i.test(file.name) || text.trimStart().startsWith("<");
  return isXml ? parseTallyXml(text, file.name) : parseCsv(text, file.name, source);
}

/* --------------------------------- mapping --------------------------------- */

const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function autoMap(
  headers: string[],
  target: TargetTable,
  source: SourceId = "auto",
): Record<string, string> {
  const spec = TARGETS.find((t) => t.id === target)!;
  const preset = getSourcePreset(source);
  const sourceOverrides = preset.priorityAliases[target] ?? {};
  const map: Record<string, string> = {};
  const used = new Set<string>();

  for (const field of spec.fields) {
    const priority = sourceOverrides[field.name] ?? [];
    let match: string | undefined;

    for (const alias of priority) {
      match = headers.find((h) => !used.has(h) && norm(h) === alias);
      if (match) break;
    }

    if (!match) {
      for (const alias of priority) {
        if (alias.length < 4) continue;
        match = headers.find((h) => !used.has(h) && norm(h).includes(alias));
        if (match) break;
      }
    }

    if (!match) {
      match =
        headers.find((h) => !used.has(h) && field.aliases.includes(norm(h))) ??
        headers.find(
          (h) => !used.has(h) && field.aliases.some((a) => a.length >= 4 && norm(h).includes(a)),
        );
    }

    if (match) {
      map[field.name] = match;
      used.add(match);
    }
  }
  return map;
}

/** Guesses the best destination table from the header row and optional source preset. */
export function detectTarget(
  headers: string[],
  source: SourceId = "auto",
  rows?: Record<string, string>[],
): TargetTable {
  const scores = TARGETS.map((t) => {
    const map = autoMap(headers, t.id, source);
    const required = t.fields.filter((f) => f.required);
    const hasRequired = required.every((f) => map[f.name]);
    return { id: t.id, score: Object.keys(map).length + (hasRequired ? 3 : 0) };
  });
  scores.sort((a, b) => b.score - a.score);

  const hay = headers.map(norm).join(" ");

  if (source === "zoho" || source === "winman") {
    if (/(invoice|bill no|taxable value|due date)/.test(hay)) return "invoices";
  }

  if (source === "tally" && /(debit)/.test(hay) && /(credit)/.test(hay) && rows?.length) {
    const debitCol = headers.find((h) => /\bdebit\b|\bdr\b/i.test(norm(h)));
    const creditCol = headers.find((h) => /\bcredit\b|\bcr\b/i.test(norm(h)));
    if (debitCol && creditCol) {
      let debitRows = 0;
      let creditRows = 0;
      for (const r of rows) {
        if (Math.abs(toNumber(r[debitCol] ?? "")) > 0) debitRows += 1;
        if (Math.abs(toNumber(r[creditCol] ?? "")) > 0) creditRows += 1;
      }
      if (creditRows > debitRows) return "incomes";
      if (debitRows > 0) return "expenses";
    }
  }

  if (/(credit|sales|receipt)/.test(hay) && !/(debit|purchase|expense)/.test(hay)) return "incomes";
  return scores[0]!.id;
}

/* -------------------------------- conversion -------------------------------- */

export function toNumber(raw: string): number {
  if (!raw) return 0;
  const negative = /^\(.*\)$/.test(raw.trim()) || raw.includes("-");
  const digits = raw.replace(/[^0-9.]/g, "");
  const value = Number(digits);
  if (!Number.isFinite(value)) return 0;
  return negative ? -value : value;
}

export function toDate(raw: string, dateOrder: DateOrder = "auto"): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (/^\d{8}$/.test(value))
    return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

  const dmy = value.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2,4})$/);
  if (dmy) {
    const [, a, b, y] = dmy;
    const year = Number(y) < 100 ? 2000 + Number(y) : Number(y);
    const na = Number(a);
    const nb = Number(b);
    let day: number;
    let month: number;

    if (na > 12) {
      day = na;
      month = nb;
    } else if (nb > 12) {
      month = na;
      day = nb;
    } else if (dateOrder === "mdy") {
      month = na;
      day = nb;
    } else {
      day = na;
      month = nb;
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function closestCategory(raw: string, list: string[], fallback: string): string {
  const value = norm(raw);
  if (!value) return fallback;
  return (
    list.find((c) => norm(c) === value) ?? list.find((c) => value.includes(norm(c))) ?? fallback
  );
}

export type BuildResult = {
  valid: Record<string, unknown>[];
  skipped: number;
  issues: string[];
};

const GST_COMPONENT_RE = /^(cgst|sgst|igst|ugst|cess)(\s|$|\()/i;

export function buildRows(
  parsed: ParsedFile,
  target: TargetTable,
  mapping: Record<string, string>,
  industry?: string | null,
  source: SourceId = "auto",
): BuildResult {
  const spec = TARGETS.find((t) => t.id === target)!;
  const preset = getSourcePreset(source);
  const incomeCategories = getIncomeCategories(industry);
  const expenseCategories = getExpenseCategories(industry);
  const valid: Record<string, unknown>[] = [];
  const issues: string[] = [];
  let skipped = 0;

  const drcrColumn =
    source === "tally"
      ? parsed.headers.find((h) => /^(dr\s*\/?\s*cr|debit\s*\/?\s*credit)$/i.test(norm(h)))
      : undefined;
  const amountColNorm = norm(mapping["amount"] ?? "");

  const taxCol = mapping["tax_amount"] ?? "";
  const taxComponentHeaders =
    target === "invoices" && (source === "winman" || source === "zoho")
      ? parsed.headers.filter((h) => GST_COMPONENT_RE.test(norm(h)))
      : [];
  const shouldSumGstComponents =
    taxComponentHeaders.length > 1 && (!taxCol || GST_COMPONENT_RE.test(norm(taxCol)));

  parsed.rows.forEach((sourceRow, index) => {
    // Tally single-Amount + Dr/Cr indicator filtering
    if (drcrColumn && amountColNorm === "amount") {
      const side = norm(sourceRow[drcrColumn] ?? "");
      if (target === "incomes" && (side === "dr" || side === "debit")) {
        skipped += 1;
        return;
      }
      if (target === "expenses" && (side === "cr" || side === "credit")) {
        skipped += 1;
        return;
      }
    }

    const row: Record<string, unknown> = {};
    let bad = "";

    for (const field of spec.fields) {
      const column = mapping[field.name];
      const raw = column ? (sourceRow[column] ?? "") : "";
      if (field.kind === "number") {
        let n = Math.abs(toNumber(raw));
        if (field.name === "tax_amount" && shouldSumGstComponents) {
          n = taxComponentHeaders.reduce(
            (sum, header) => sum + Math.abs(toNumber(sourceRow[header] ?? "")),
            0,
          );
        }
        if (field.required && !n) bad ||= `${field.label} missing`;
        row[field.name] = n;
      } else if (field.kind === "date") {
        const d = toDate(raw, preset.dateOrder);
        if (field.required && !d) bad ||= `${field.label} unreadable`;
        row[field.name] = d;
      } else {
        if (field.required && !raw) bad ||= `${field.label} missing`;
        row[field.name] = raw || null;
      }
    }

    if (bad) {
      skipped += 1;
      if (issues.length < 5) issues.push(`Row ${index + 2}: ${bad}`);
      return;
    }

    if (target === "incomes") {
      row["category"] = closestCategory(
        String(row["category"] ?? ""),
        incomeCategories,
        "Other Income",
      );
      row["source"] = row["source"] ?? "Imported";
      row["customer_id"] = null;
    }
    if (target === "expenses") {
      row["category"] = closestCategory(
        String(row["category"] ?? ""),
        expenseCategories,
        "Miscellaneous",
      );
      row["payment_method"] = (row["payment_method"] as string) || "Bank Transfer";
      row["supplier_id"] = null;
    }
    if (target === "invoices") {
      const issue = row["issue_date"] as string;
      if (!row["due_date"]) {
        const due = new Date(issue);
        due.setDate(due.getDate() + 30);
        row["due_date"] = due.toISOString().slice(0, 10);
      }
      const status = String(row["status"] ?? "").toLowerCase();
      row["status"] = status.includes("paid")
        ? "paid"
        : status.includes("cancel")
          ? "cancelled"
          : status.includes("part")
            ? "partial"
            : "unpaid";
      row["tax_amount"] = Number(row["tax_amount"] ?? 0);
      if (row["status"] !== "paid") row["paid_date"] = null;
    }
    if (target === "customers") {
      row["payment_terms_days"] = Number(row["payment_terms_days"] ?? 0) || 30;
    }
    if (target === "inventory_items") {
      row["quantity"] = Number(row["quantity"] ?? 0);
      row["unit_cost"] = Number(row["unit_cost"] ?? 0);
      row["unit_price"] = Number(row["unit_price"] ?? 0);
      row["reorder_level"] = Number(row["reorder_level"] ?? 0);
    }

    valid.push(row);
  });

  return { valid, skipped, issues };
}

/** Links invoices to customers by name, creating missing customers on the fly. */
async function resolveCustomers(rows: Record<string, unknown>[], target: WorkspaceTarget) {
  const isSandbox = target.mode === "sandbox";
  let existing: { id: string; name: string }[] = [];

  if (isSandbox) {
    const { data } = await localDb.from("customers").select("*");
    existing = (data ?? []) as { id: string; name: string }[];
  } else {
    const { data, error } = await supabase
      .from("customers")
      .select("id, name")
      .eq("organization_id", target.organizationId!);
    if (error) throw error;
    existing = (data ?? []) as { id: string; name: string }[];
  }

  const byName = new Map(existing.map((c) => [norm(c.name), c.id]));

  for (const row of rows) {
    const name = String(row["customer_name"] ?? "").trim();
    delete row["customer_name"];
    if (!name) {
      row["customer_id"] = null;
      continue;
    }
    let id = byName.get(norm(name));
    if (!id) {
      if (isSandbox) {
        const created = await localDb
          .from("customers")
          .insert({
            name,
            email: null,
            phone: null,
            company: name,
            gstin: null,
            payment_terms_days: 30,
          })
          .select("id");
        const inserted = (created.data as { id: string }[] | null)?.[0];
        id = inserted?.id;
      } else {
        const { data: inserted, error } = await supabase
          .from("customers")
          .insert({
            name,
            email: null,
            phone: null,
            company: name,
            gstin: null,
            payment_terms_days: 30,
            organization_id: target.organizationId!,
            ...(target.userId ? { user_id: target.userId } : {}),
          })
          .select("id")
          .single();
        if (error) throw error;
        id = inserted?.id;
      }
      if (id) byName.set(norm(name), id);
    }
    row["customer_id"] = id ?? null;
  }
}

export async function commitRows(
  targetTable: TargetTable,
  rows: Record<string, unknown>[],
  target: WorkspaceTarget,
) {
  if (rows.length === 0) return 0;
  if (target.mode === "authenticated") {
    if (!target.organizationId || !target.userId) {
      throw new Error("No active workspace selected.");
    }
    if (!canWriteLedger(target.mode, target.role ?? null)) {
      throw new Error("Read-only access: CA members cannot import ledger records.");
    }
  }

  const payload = rows.map((r) => ({ ...r }));
  if (targetTable === "invoices") await resolveCustomers(payload, target);

  if (target.mode === "sandbox") {
    await localDb.from(targetTable).insert(payload);
    return payload.length;
  }

  const scopedPayload = payload.map((row) => ({
    ...row,
    organization_id: target.organizationId!,
    user_id: target.userId!,
  }));

  const { error } = await (
    supabase.from(targetTable as keyof Database["public"]["Tables"]) as unknown as {
      insert: (rows: Record<string, unknown>[]) => Promise<{ error: Error | null }>;
    }
  ).insert(scopedPayload);
  if (error) throw error;
  return scopedPayload.length;
}
