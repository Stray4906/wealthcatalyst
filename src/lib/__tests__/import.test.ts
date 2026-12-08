import { describe, expect, it } from "vitest";
import {
  SOURCES,
  autoMap,
  buildRows,
  detectTarget,
  getSourcePreset,
  parseCsv,
  parseTallyXml,
  toDate,
  toNumber,
} from "../import";

describe("import engine & source presets", () => {
  it("provides distinct presets and mapping hints for every source", () => {
    for (const s of SOURCES) {
      const preset = getSourcePreset(s.id);
      expect(preset.id).toBe(s.id);
      expect(preset.mappingHints.length).toBeGreaterThan(0);
    }
    expect(getSourcePreset("quickbooks").dateOrder).toBe("mdy");
    expect(getSourcePreset("tally").dateOrder).toBe("dmy");
    expect(getSourcePreset("zoho").dateOrder).toBe("dmy");
    expect(getSourcePreset("winman").dateOrder).toBe("dmy");
    expect(getSourcePreset("csv").dateOrder).toBe("auto");
  });

  it("handles Tally Debit/Credit columns and filters summary totals", () => {
    const csv = [
      "Tally Day Book Export",
      "Date,Particulars,Voucher Type,Voucher No,Debit,Credit,Narration",
      "01-04-2026,Acme Infra Ltd,Sales,VCH-101,,125000,Q1 retainer",
      "02-04-2026,AWS India,Purchase,VCH-102,42000,,Cloud servers",
      ",Grand Total,,,42000,125000,",
    ].join("\n");

    const parsed = parseCsv(csv, "tally-daybook.csv", "tally");
    expect(parsed.rows).toHaveLength(2);

    const incomeMap = autoMap(parsed.headers, "incomes", "tally");
    expect(incomeMap["amount"]).toBe("Credit");
    expect(incomeMap["source"]).toBe("Particulars");
    expect(incomeMap["category"]).toBe("Voucher Type");

    const expenseMap = autoMap(parsed.headers, "expenses", "tally");
    expect(expenseMap["amount"]).toBe("Debit");
    expect(expenseMap["vendor"]).toBe("Particulars");

    const incomeRows = buildRows(parsed, "incomes", incomeMap, null, "tally");
    expect(incomeRows.valid).toHaveLength(1);
    expect(incomeRows.skipped).toBe(1);
    expect(incomeRows.valid[0]).toMatchObject({
      date: "2026-04-01",
      amount: 125000,
      source: "Acme Infra Ltd",
    });

    const expenseRows = buildRows(parsed, "expenses", expenseMap, null, "tally");
    expect(expenseRows.valid).toHaveLength(1);
    expect(expenseRows.skipped).toBe(1);
    expect(expenseRows.valid[0]).toMatchObject({
      date: "2026-04-02",
      amount: 42000,
      vendor: "AWS India",
    });
  });

  it("handles Tally single Amount column with Dr/Cr indicator", () => {
    const csv = [
      "Date,Particulars,Voucher Type,Dr/Cr,Amount",
      "05-04-2026,Client Alpha,Receipt,Cr,80000",
      "06-04-2026,Office Rent,Payment,Dr,35000",
    ].join("\n");

    const parsed = parseCsv(csv, "ledger.csv", "tally");
    const incomeMap = autoMap(parsed.headers, "incomes", "tally");
    const incomeRes = buildRows(parsed, "incomes", incomeMap, null, "tally");
    expect(incomeRes.valid).toHaveLength(1);
    expect(incomeRes.valid[0]?.["amount"]).toBe(80000);

    const expenseMap = autoMap(parsed.headers, "expenses", "tally");
    const expenseRes = buildRows(parsed, "expenses", expenseMap, null, "tally");
    expect(expenseRes.valid).toHaveLength(1);
    expect(expenseRes.valid[0]?.["amount"]).toBe(35000);
  });

  it("detects Tally target from Debit/Credit activity counts", () => {
    const csv = [
      "Date,Particulars,Debit,Credit",
      "01-04-2026,Vendor 1,15000,",
      "02-04-2026,Vendor 2,25000,",
      "03-04-2026,Customer 1,,90000",
    ].join("\n");
    const parsed = parseCsv(csv, "daybook.csv", "tally");
    expect(detectTarget(parsed.headers, "tally", parsed.rows)).toBe("expenses");
  });

  it("maps Zoho Books SubTotal, Tax Total, and expense payment columns", () => {
    const invoiceCsv = [
      "Invoice Number,Invoice Date,Due Date,Customer Name,Invoice Status,SubTotal,Tax Total,Total",
      "INV-2026-01,10-05-2026,09-06-2026,BlueSky Tech,Sent,100000,18000,118000",
    ].join("\n");

    const parsedInv = parseCsv(invoiceCsv, "zoho-invoices.csv", "zoho");
    expect(detectTarget(parsedInv.headers, "zoho", parsedInv.rows)).toBe("invoices");
    const invMap = autoMap(parsedInv.headers, "invoices", "zoho");
    expect(invMap["amount"]).toBe("SubTotal");
    expect(invMap["tax_amount"]).toBe("Tax Total");

    const builtInv = buildRows(parsedInv, "invoices", invMap, null, "zoho");
    expect(builtInv.valid[0]).toMatchObject({
      invoice_number: "INV-2026-01",
      issue_date: "2026-05-10",
      due_date: "2026-06-09",
      amount: 100000,
      tax_amount: 18000,
      customer_name: "BlueSky Tech",
      status: "unpaid",
    });

    const expenseCsv = [
      "Expense Date,Vendor Name,Expense Account,Paid Through,Total,Description",
      "12-05-2026,Figma Inc,Software,Credit Card,14500,Design seats",
    ].join("\n");
    const parsedExp = parseCsv(expenseCsv, "zoho-expenses.csv", "zoho");
    const expMap = autoMap(parsedExp.headers, "expenses", "zoho");
    expect(expMap["vendor"]).toBe("Vendor Name");
    expect(expMap["category"]).toBe("Expense Account");
    expect(expMap["payment_method"]).toBe("Paid Through");

    const builtExp = buildRows(parsedExp, "expenses", expMap, null, "zoho");
    expect(builtExp.valid[0]).toMatchObject({
      date: "2026-05-12",
      vendor: "Figma Inc",
      category: "Software",
      payment_method: "Credit Card",
      amount: 14500,
    });
  });

  it("maps Winman Taxable Value and sums CGST + SGST + IGST tax columns", () => {
    const csv = [
      "Bill No,Bill Date,Party Name,Taxable Value,CGST,SGST,IGST",
      "WM-88,15/06/2026,Apex Logistics,50000,4500,4500,0",
      "WM-89,16/06/2026,Metro Systems,100000,0,0,18000",
    ].join("\n");

    const parsed = parseCsv(csv, "winman-gst.csv", "winman");
    expect(detectTarget(parsed.headers, "winman", parsed.rows)).toBe("invoices");
    const map = autoMap(parsed.headers, "invoices", "winman");
    expect(map["amount"]).toBe("Taxable Value");

    const res = buildRows(parsed, "invoices", map, null, "winman");
    expect(res.valid).toHaveLength(2);
    expect(res.valid[0]?.["tax_amount"]).toBe(9000);
    expect(res.valid[1]?.["tax_amount"]).toBe(18000);
  });

  it("parses QuickBooks MM/DD/YYYY dates and Account/Split columns", () => {
    const csv = [
      "Transaction Date,Transaction Type,Name,Account,Debit,Credit,Memo/Description",
      "03/12/2026,Expense,AWS Cloud,Software,1200.50,,March hosting",
    ].join("\n");

    const parsed = parseCsv(csv, "qb.csv", "quickbooks");
    const map = autoMap(parsed.headers, "expenses", "quickbooks");
    expect(map["vendor"]).toBe("Name");
    expect(map["category"]).toBe("Account");
    expect(map["amount"]).toBe("Debit");

    const built = buildRows(parsed, "expenses", map, null, "quickbooks");
    expect(built.valid[0]).toMatchObject({
      date: "2026-03-12",
      vendor: "AWS Cloud",
      category: "Software",
      amount: 1200.5,
      notes: "March hosting",
    });

    // Compare ambiguous date interpretation between QuickBooks (mdy) and Tally (dmy)
    expect(toDate("03/12/2026", "mdy")).toBe("2026-03-12");
    expect(toDate("03/12/2026", "dmy")).toBe("2026-12-03");
  });

  it("parses Tally XML vouchers into rows with Debit and Credit columns", () => {
    const xml = `
      <ENVELOPE>
        <VOUCHER>
          <DATE>20260718</DATE>
          <VOUCHERNUMBER>SAL-09</VOUCHERNUMBER>
          <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
          <PARTYLEDGERNAME>Starlight Corp</PARTYLEDGERNAME>
          <NARRATION>Annual subscription</NARRATION>
          <AMOUNT>240000</AMOUNT>
        </VOUCHER>
      </ENVELOPE>
    `;
    const parsed = parseTallyXml(xml, "daybook.xml");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      Date: "2026-07-18",
      "Voucher No": "SAL-09",
      "Voucher Type": "Sales",
      "Party Name": "Starlight Corp",
      Amount: "240000",
      Credit: "240000",
      Debit: "",
    });
  });

  it("parses semicolon CSV delimiters, formatted numbers, and flags missing required fields", () => {
    const csv = [
      "Date;Amount;Category;Vendor",
      "2026-08-01;₹12,500.00;Travel;IndiGo",
      "bad-date;;Travel;Missing Amt",
    ].join("\n");

    const parsed = parseCsv(csv, "generic.csv", "csv");
    const map = autoMap(parsed.headers, "expenses", "csv");
    const res = buildRows(parsed, "expenses", map, null, "csv");
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0]?.["amount"]).toBe(12500);
    expect(res.skipped).toBe(1);
    expect(res.issues[0]).toContain("Row 3");
    expect(toNumber("(1,234.50)")).toBe(-1234.5);
  });
});
