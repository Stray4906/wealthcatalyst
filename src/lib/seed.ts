/**
 * Geosense Technologies Ltd — Real-World Enterprise Financial Dataset Seed
 *
 * Geosense is a high-growth geospatial intelligence, geotechnical monitoring,
 * and drone surveying technology enterprise based in Bengaluru, India.
 *
 * Financial profile:
 *  - Monthly Revenue: ~₹19 Lakh to ₹28 Lakh
 *  - Monthly Expenses: ~₹8 Lakh to ₹10.5 Lakh
 *  - Monthly Net Earnings (Profit): Always ₹10 Lakh+ (₹10.5L – ₹17.5L / month)
 *  - 18 months of rich transactional history across 6 specialist financial agents
 */

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { formatISODate } from "./format";
import { localDb, type Row } from "./local-db";
import type { WorkspaceTarget } from "./workspace-context";
import { canManageWorkspace, canWriteLedger } from "./workspace-mode";

// ─── Major Enterprise & Infrastructure Clients ──────────────────────────────
const CUSTOMERS = [
  { name: "Larsen & Toubro GeoStructure", company: "L&T GeoStructure Division", terms: 45 },
  { name: "NHAI (National Highways)", company: "National Highways Authority of India", terms: 60 },
  { name: "Tata Projects Ltd", company: "Tata Projects Infrastructure", terms: 30 },
  { name: "Adani Green Energy", company: "Adani Green Energy Ltd", terms: 45 },
  { name: "JSW Mining & Minerals", company: "JSW Steel Mining Division", terms: 30 },
  { name: "Delhi Metro Rail Corp (DMRC)", company: "Delhi Metro Rail Corporation Ltd", terms: 60 },
  { name: "Afcons Infrastructure", company: "Afcons Infrastructure Limited", terms: 45 },
  { name: "Rail Vikas Nigam Ltd (RVNL)", company: "Rail Vikas Nigam Limited", terms: 90 },
];

// ─── Key Operational & Technology Suppliers ─────────────────────────────────
const SUPPLIERS = [
  { name: "Amazon Web Services (AWS)", category: "Cloud & Infrastructure" },
  { name: "Planet Labs Geospatial", category: "Satellite Imagery & Maps" },
  { name: "DJI Enterprise India", category: "Drone Operations & Fuel" },
  { name: "Trimble Geospatial India", category: "Equipment Maintenance" },
  { name: "Prestige Tech Cloud Labs", category: "Rent" },
  { name: "Ernst & Young LLP", category: "Professional Fees" },
  { name: "Airtel Business Leased", category: "Utilities" },
  { name: "Esri India Technologies", category: "Software" },
];

// ─── Geosense Geotechnical & UAV Asset Inventory ────────────────────────────
const ITEMS = [
  "GS-600 Vibrating Wire Piezometer",
  "GS-Tilt-3D Wireless Triaxial Tiltmeter",
  "LiDAR Drone Payload System (Matrice 350)",
  "IoT Solar Datalogger & Gateway (4G/LTE)",
  "Digital Inclinometer Probe System",
  "High-Precision GNSS RTK Rover Kit",
  "Crack & Joint Displacement Sensor",
  "Subsurface Soil Settlement Array",
];

/** Deterministic Mulberry32 PRNG so seeded demo datasets are reproducible across reloads. */
function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMO_SEED = 20260401;

function iso(date: Date) {
  return formatISODate(date);
}

/**
 * Seasonality multiplier for Indian geospatial & infrastructure surveying.
 * Q3 (Oct–Dec) post-monsoon and Q4 (Jan–Mar) pre-monsoon are peak execution windows.
 * Q1 (Jul–Sep monsoon) sees slower fieldwork but steady SaaS platform usage.
 */
function geosenseSeasonality(month: number): number {
  // month: 0=Jan … 11=Dec
  if (month >= 0 && month <= 2) return 1.1; // Jan–Mar: Heavy infrastructure push before fiscal close
  if (month >= 3 && month <= 5) return 1.02; // Apr–Jun: Summer aerial surveys
  if (month >= 6 && month <= 8) return 0.94; // Jul–Sep: Monsoon (indoor GIS & sensor telemetry)
  return 1.14; // Oct–Dec: Post-monsoon peak field surveying
}

const SANDBOX_USER_ID = "local-user";

const LEDGER_CLEAR_ORDER = [
  "notifications",
  "incomes",
  "expenses",
  "invoices",
  "inventory_items",
  "customers",
  "suppliers",
] as const;

async function wipeAuthenticatedLedger(organizationId: string) {
  for (const table of LEDGER_CLEAR_ORDER) {
    const { error } = await supabase.from(table).delete().eq("organization_id", organizationId);
    if (error) throw error;
  }
}

export async function clearAllData(target: WorkspaceTarget) {
  if (target.mode === "sandbox") {
    localDb.clear();
    return;
  }

  if (!target.organizationId) {
    throw new Error("No active workspace selected.");
  }
  if (!canManageWorkspace(target.mode, target.role ?? null)) {
    throw new Error("Only workspace owners can clear all financial data.");
  }

  await wipeAuthenticatedLedger(target.organizationId);
  const { error } = await supabase
    .from("business_profiles")
    .update({ opening_cash_balance: 0 })
    .eq("organization_id", target.organizationId);
  if (error) throw error;
}

export async function seedDemoData(target: WorkspaceTarget) {
  const isSandbox = target.mode === "sandbox";
  if (!isSandbox) {
    if (!target.organizationId || !target.userId) {
      throw new Error("No active workspace selected.");
    }
    if (!canWriteLedger(target.mode, target.role ?? null)) {
      throw new Error("Read-only access: CA members cannot seed workspace data.");
    }
    await wipeAuthenticatedLedger(target.organizationId);
  } else {
    localDb.clear();
  }

  const nextRandom = createPrng(DEMO_SEED);
  const rand = (min: number, max: number) => nextRandom() * (max - min) + min;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(nextRandom() * list.length)] as T;

  const userId = isSandbox ? SANDBOX_USER_ID : target.userId!;
  const orgId = target.organizationId;

  const scopeRow = <T extends Row>(row: T): T & { organization_id?: string } =>
    isSandbox ? row : { ...row, organization_id: orgId! };

  const insertRows = async (table: keyof Database["public"]["Tables"], rows: Row[]) => {
    if (rows.length === 0) return;
    if (isSandbox) {
      await localDb.from(table).insert(rows);
      return;
    }
    const { error } = await (
      supabase.from(table) as unknown as {
        insert: (values: Row[]) => Promise<{ error: Error | null }>;
      }
    ).insert(rows.map((r) => scopeRow(r)));
    if (error) throw error;
  };

  // ── Business profile ──────────────────────────────────────────────────────
  const profilePayload: Row = {
    user_id: userId,
    name: "Geosense Technologies Ltd",
    industry: "Geospatial & Surveying",
    gstin: "29AABCG7824K1Z2",
    currency: "INR",
    fiscal_year_start: 4,
    opening_cash_balance: 0,
    address: "Geosense Campus, 4th Floor, Outer Ring Road, Bellandur, Bengaluru, Karnataka 560103",
  };

  if (isSandbox) {
    await localDb.from("business_profiles").upsert(profilePayload, { onConflict: "user_id" });
  } else if (canManageWorkspace(target.mode, target.role ?? null)) {
    const { error: bpErr } = await supabase.from("business_profiles").upsert(
      {
        ...profilePayload,
        organization_id: orgId!,
      } as Database["public"]["Tables"]["business_profiles"]["Insert"],
      { onConflict: "organization_id" },
    );
    if (bpErr) throw bpErr;
  }

  // ── Customers (Enterprise & Infrastructure clients) ───────────────────────
  const customerSeedRows = CUSTOMERS.map((c) =>
    scopeRow({
      user_id: userId,
      name: c.name,
      company: c.company,
      email: `procurement@${c.name.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
      phone: `+91 80 ${Math.floor(rand(20000000, 69999999))}`,
      payment_terms_days: c.terms,
    }),
  );

  let customers: { id: string }[] = [];
  if (isSandbox) {
    const { data: customerRows } = await localDb
      .from("customers")
      .insert(customerSeedRows)
      .select("id");
    customers = (customerRows ?? []) as { id: string }[];
  } else {
    const { data: customerRows, error: custErr } = await supabase
      .from("customers")
      .insert(customerSeedRows as Database["public"]["Tables"]["customers"]["Insert"][])
      .select("id");
    if (custErr) throw custErr;
    customers = (customerRows ?? []) as { id: string }[];
  }

  // ── Suppliers (Operational & Tech vendors) ─────────────────────────────────
  await insertRows(
    "suppliers",
    SUPPLIERS.map((s) => ({
      user_id: userId,
      name: s.name,
      category: s.category,
      email: `billing@${s.name.toLowerCase().replace(/[^a-z0-9]/g, "")}.in`,
    })),
  );

  // ── Inventory (Geotechnical sensors & spatial hardware) ───────────────────
  const itemCosts: Record<string, number> = {
    "GS-600 Vibrating Wire Piezometer": 18_500,
    "GS-Tilt-3D Wireless Triaxial Tiltmeter": 32_000,
    "LiDAR Drone Payload System (Matrice 350)": 7_80_000,
    "IoT Solar Datalogger & Gateway (4G/LTE)": 24_000,
    "Digital Inclinometer Probe System": 1_65_000,
    "High-Precision GNSS RTK Rover Kit": 2_10_000,
    "Crack & Joint Displacement Sensor": 12_500,
    "Subsurface Soil Settlement Array": 45_000,
  };

  const itemQty: Record<string, number> = {
    "GS-600 Vibrating Wire Piezometer": 140,
    "GS-Tilt-3D Wireless Triaxial Tiltmeter": 85,
    "LiDAR Drone Payload System (Matrice 350)": 4,
    "IoT Solar Datalogger & Gateway (4G/LTE)": 110,
    "Digital Inclinometer Probe System": 12,
    "High-Precision GNSS RTK Rover Kit": 18,
    "Crack & Joint Displacement Sensor": 220,
    "Subsurface Soil Settlement Array": 55,
  };

  await insertRows(
    "inventory_items",
    ITEMS.map((name, index) => {
      const cost = itemCosts[name] ?? 25_000;
      const qty = itemQty[name] ?? 50;
      return {
        user_id: userId,
        sku: `GEO-${2024000 + index}`,
        name,
        quantity: qty,
        unit_cost: cost,
        unit_price: Math.round(cost * 1.5),
        reorder_level: Math.max(5, Math.round(qty * 0.15)),
      };
    }),
  );

  // ── Income & Expenses — 18 Months of High-Growth Operations ────────────────
  // Target: Monthly Net Earnings = Revenue - Expenses >= 10 Lakh INR (10L+)
  // Average monthly revenue: ~₹21 Lakh – ₹27 Lakh
  // Average monthly expenses: ~₹8.2 Lakh – ₹9.8 Lakh
  // Net earnings: ~₹11.5 Lakh – ₹17.2 Lakh / month (> ₹10,00,000 every single month)
  const incomes: Record<string, unknown>[] = [];
  const expenses: Record<string, unknown>[] = [];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);

  for (let m = 17; m >= 0; m -= 1) {
    const base = new Date(today.getFullYear(), today.getMonth() - m, 1);
    const seasonal = geosenseSeasonality(base.getMonth());
    // Moderate 1.2% monthly compounding growth over 18 months (~24% YoY)
    const growth = Math.pow(1.012, 17 - m);

    // ── Incomes (4 Revenue Streams) ─────────────────────────────────────────

    // 1. Drone Surveying & LiDAR (Field & Aerial mapping projects)
    // 2 bookings per month (~₹8.5L to ₹10.5L total)
    const droneDates = [4, 18];
    for (let k = 0; k < droneDates.length; k++) {
      const date = new Date(base.getFullYear(), base.getMonth(), droneDates[k]!);
      if (date <= today) {
        incomes.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(4_60_000 * seasonal * growth * rand(0.96, 1.08)),
          source: "Drone Survey Operations",
          category: "Drone Surveying & LiDAR",
          customer_id: customers.length ? pick(customers).id : null,
        });
      }
    }

    // 2. GIS Analytics Platform (SaaS subscriptions & cloud licenses)
    // 2 bookings per month (~₹6.5L to ₹7.5L total)
    const saasDates = [2, 14];
    for (let k = 0; k < saasDates.length; k++) {
      const date = new Date(base.getFullYear(), base.getMonth(), saasDates[k]!);
      if (date <= today) {
        incomes.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(3_40_000 * seasonal * growth * rand(0.96, 1.06)),
          source: "Geosense Cloud Portal",
          category: "GIS Analytics Platform",
          customer_id: customers.length ? pick(customers).id : null,
        });
      }
    }

    // 3. Geotechnical Monitoring (Sensor data telemetry contracts)
    // 2 bookings per month (~₹5.0L to ₹6.5L total)
    const sensorDates = [6, 20];
    for (let k = 0; k < sensorDates.length; k++) {
      const date = new Date(base.getFullYear(), base.getMonth(), sensorDates[k]!);
      if (date <= today) {
        incomes.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(2_80_000 * seasonal * growth * rand(0.95, 1.08)),
          source: "Infrastructure Instrumentation",
          category: "Geotechnical Monitoring",
          customer_id: customers.length ? pick(customers).id : null,
        });
      }
    }

    // 4. Satellite Data Processing & Consulting (~₹3.2L to ₹4.2L)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 8);
      if (date <= today) {
        incomes.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(3_50_000 * seasonal * growth * rand(0.92, 1.1)),
          source: "Remote Sensing Desk",
          category: "Satellite Data Processing",
          customer_id: customers.length ? pick(customers).id : null,
        });
      }
    }

    // ── Expenses (Controlled Operating Costs, ~₹8.2L – ₹9.8L/mo) ───────────

    // 1. Engineering, Pilot & Data Science Payroll (Booked on 1st)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 1);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(4_40_000 * Math.pow(1.006, 17 - m) * rand(0.98, 1.02)),
          vendor: "Geosense Payroll",
          category: "Payroll",
          payment_method: "Bank Transfer",
        });
      }
    }

    // 2. AWS Cloud & GPU 3D Compute (Booked on 5th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 5);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(1_25_000 * growth * rand(0.92, 1.08)),
          vendor: "Amazon Web Services (AWS)",
          category: "Cloud & Infrastructure",
          payment_method: "Credit Card",
        });
      }
    }

    // 3. High-Res Satellite Imagery Subscription (Booked on 10th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 10);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(95_000 * rand(0.95, 1.05)),
          vendor: "Planet Labs Geospatial",
          category: "Satellite Imagery & Maps",
          payment_method: "Bank Transfer",
        });
      }
    }

    // 4. Bengaluru Tech Park R&D Lab & Office Rent (Booked on 3rd)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 3);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: 85_000,
          vendor: "Prestige Tech Cloud Labs",
          category: "Rent",
          payment_method: "Bank Transfer",
        });
      }
    }

    // 5. Drone Fleet Field Operations, Batteries & Travel (Booked on 15th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 15);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(72_000 * seasonal * rand(0.9, 1.15)),
          vendor: "DJI Enterprise India",
          category: "Drone Operations & Fuel",
          payment_method: "Bank Transfer",
        });
      }
    }

    // 6. Sensor Calibration & Equipment Maintenance (Booked on 18th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 18);
      if (date <= today) {
        // Deliberate anomaly in month m=3: emergency repair & calibration of ₹3,65,000
        const isAnomaly = m === 3;
        const amount = isAnomaly ? 3_65_000 : Math.round(48_000 * rand(0.85, 1.15));
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount,
          vendor: "Trimble Geospatial India",
          category: "Equipment Maintenance",
          payment_method: "Bank Transfer",
        });
      }
    }

    // 7. Software & GIS Licenses (Pix4D, Esri ArcGIS) (Booked on 20th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 20);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(42_000 * rand(0.92, 1.08)),
          vendor: "Esri India Technologies",
          category: "Software",
          payment_method: "Credit Card",
        });
      }
    }

    // 8. Legal, CA & Professional Audit (Booked on 25th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 25);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(30_000 * rand(0.9, 1.2)),
          vendor: "Ernst & Young LLP",
          category: "Professional Fees",
          payment_method: "Bank Transfer",
        });
      }
    }

    // 9. Leased Fiber & Telecom Utilities (Booked on 7th)
    {
      const date = new Date(base.getFullYear(), base.getMonth(), 7);
      if (date <= today) {
        expenses.push({
          user_id: userId,
          date: iso(date),
          amount: Math.round(20_000 * rand(0.95, 1.05)),
          vendor: "Airtel Business Leased",
          category: "Utilities",
          payment_method: "Bank Transfer",
        });
      }
    }
  }

  // ─── Deliberate Duplicate for Expense Intelligence Agent ──────────────────
  // Planet Labs billed twice in the same week during the previous month
  const dupDate = new Date(today.getFullYear(), today.getMonth() - 1, 10);
  const dupAmount = 1_45_000; // ₹1.45 Lakh satellite raster fee charged twice
  expenses.push(
    {
      user_id: userId,
      date: iso(dupDate),
      amount: dupAmount,
      vendor: "Planet Labs Geospatial",
      category: "Satellite Imagery & Maps",
      payment_method: "Bank Transfer",
    },
    {
      user_id: userId,
      date: iso(new Date(dupDate.getTime() + 3 * 86400000)),
      amount: dupAmount,
      vendor: "Planet Labs Geospatial",
      category: "Satellite Imagery & Maps",
      payment_method: "Bank Transfer",
    },
  );

  await insertRows("incomes", incomes);
  await insertRows("expenses", expenses);

  // ── Invoices — Enterprise Milestone Billing & Receivables ─────────────────
  const invoices: Record<string, unknown>[] = [];

  const keyProjects = [
    {
      customerIdx: 0,
      title: "L&T Coastal Highway Settlement Monitoring",
      amount: 8_20_000,
      delayRisk: 0.05,
    },
    {
      customerIdx: 1,
      title: "NHAI Highway Corridor LiDAR Survey Phase 2",
      amount: 6_50_000,
      delayRisk: 0.65,
    },
    {
      customerIdx: 2,
      title: "Tata Projects Metro Viaduct Tilt Survey",
      amount: 5_40_000,
      delayRisk: 0.08,
    },
    {
      customerIdx: 3,
      title: "Adani Green Solar Topography 3D Scan",
      amount: 4_80_000,
      delayRisk: 0.06,
    },
    {
      customerIdx: 4,
      title: "JSW Steel Tailings Dam Inclinometer Array",
      amount: 7_60_000,
      delayRisk: 0.1,
    },
    {
      customerIdx: 5,
      title: "DMRC Tunnel Convergence Sensor Calibration",
      amount: 3_90_000,
      delayRisk: 0.12,
    },
    {
      customerIdx: 6,
      title: "Afcons Bridge Foundation Settlement Report",
      amount: 4_50_000,
      delayRisk: 0.08,
    },
    {
      customerIdx: 7,
      title: "RVNL Rail Alignment LiDAR Corridor Mapping",
      amount: 5_80_000,
      delayRisk: 0.45,
    },
  ];

  // Past 16 settled invoices across the last 6 months
  for (let i = 0; i < 16; i++) {
    const proj = keyProjects[i % keyProjects.length]!;
    const customer = customers[proj.customerIdx] ?? customers[0];
    const issue = new Date(
      today.getFullYear(),
      today.getMonth() - Math.floor(rand(1, 6)),
      Math.floor(rand(1, 28)),
    );
    const due = new Date(issue.getTime() + (proj.delayRisk > 0.4 ? 60 : 30) * 86400000);
    const amount = Math.round(proj.amount * rand(0.85, 1.15));
    const paidDate = new Date(due.getTime() + rand(-4, 12) * 86400000);

    invoices.push({
      user_id: userId,
      invoice_number: `GEO-INV-${2024000 + i}`,
      customer_id: customer?.id ?? null,
      issue_date: iso(issue),
      due_date: iso(due),
      amount,
      tax_amount: Math.round(amount * 0.18), // 18% GST for technical services
      status: "paid",
      paid_date: iso(paidDate),
    });
  }

  // Active / Current open invoices (demonstrates Invoice Agent aging & overdue risk)
  // 1. NHAI overdue invoice (high risk, overdue by 15 days)
  {
    const nhaiCustomer = customers[1] ?? customers[0];
    const issue = new Date(today.getFullYear(), today.getMonth() - 2, 10);
    const due = new Date(today.getTime() - 15 * 86400000); // 15 days overdue
    invoices.push({
      user_id: userId,
      invoice_number: `GEO-INV-1014`,
      customer_id: nhaiCustomer?.id ?? null,
      issue_date: iso(issue),
      due_date: iso(due),
      amount: 6_50_000,
      tax_amount: Math.round(6_50_000 * 0.18),
      status: "overdue",
      paid_date: null,
    });
  }

  // 2. RVNL overdue invoice (8 days overdue)
  {
    const rvnlCustomer = customers[7] ?? customers[0];
    const issue = new Date(today.getFullYear(), today.getMonth() - 2, 20);
    const due = new Date(today.getTime() - 8 * 86400000); // 8 days overdue
    invoices.push({
      user_id: userId,
      invoice_number: `GEO-INV-1015`,
      customer_id: rvnlCustomer?.id ?? null,
      issue_date: iso(issue),
      due_date: iso(due),
      amount: 4_20_000,
      tax_amount: Math.round(4_20_000 * 0.18),
      status: "overdue",
      paid_date: null,
    });
  }

  // 3. L&T open invoice (due in 14 days, sent)
  {
    const ltCustomer = customers[0];
    const issue = new Date(today.getFullYear(), today.getMonth(), 2);
    const due = new Date(today.getTime() + 14 * 86400000);
    invoices.push({
      user_id: userId,
      invoice_number: `GEO-INV-1016`,
      customer_id: ltCustomer?.id ?? null,
      issue_date: iso(issue),
      due_date: iso(due),
      amount: 8_20_000,
      tax_amount: Math.round(8_20_000 * 0.18),
      status: "sent",
      paid_date: null,
    });
  }

  // 4. Tata Projects open invoice (due in 22 days, sent)
  {
    const tataCustomer = customers[2] ?? customers[0];
    const issue = new Date(today.getFullYear(), today.getMonth(), 5);
    const due = new Date(today.getTime() + 22 * 86400000);
    invoices.push({
      user_id: userId,
      invoice_number: `GEO-INV-1017`,
      customer_id: tataCustomer?.id ?? null,
      issue_date: iso(issue),
      due_date: iso(due),
      amount: 5_40_000,
      tax_amount: Math.round(5_40_000 * 0.18),
      status: "sent",
      paid_date: null,
    });
  }

  // 5. Adani Green open invoice (due in 28 days, sent)
  {
    const adaniCustomer = customers[3] ?? customers[0];
    const issue = new Date(today.getFullYear(), today.getMonth(), 8);
    const due = new Date(today.getTime() + 28 * 86400000);
    invoices.push({
      user_id: userId,
      invoice_number: `GEO-INV-1018`,
      customer_id: adaniCustomer?.id ?? null,
      issue_date: iso(issue),
      due_date: iso(due),
      amount: 4_80_000,
      tax_amount: Math.round(4_80_000 * 0.18),
      status: "sent",
      paid_date: null,
    });
  }

  await insertRows("invoices", invoices);

  // ── Notifications — Geosense Specific AI Operational Signals ──────────────
  await insertRows("notifications", [
    {
      user_id: userId,
      title: "GSTR-3B filing window opens soon",
      message:
        "Your upcoming GSTR-3B return is due on the 20th. Input tax credit is computed from vendor GST filings. GSTIN: 29AABCG7824K1Z2.",
      severity: "warning",
    },
    {
      user_id: userId,
      title: "Duplicate Planet Labs billing detected",
      message:
        "Planet Labs Geospatial was billed ₹1,45,000 twice within 3 days. Expense Intelligence Agent flagged this for review.",
      severity: "critical",
    },
    {
      user_id: userId,
      title: "Strong liquidity & earnings milestone",
      message:
        "Cash Flow Agent projected positive runway exceeding 12 months. Monthly net earnings consistently sustained above ₹10 Lakh+.",
      severity: "info",
    },
    {
      user_id: userId,
      title: "NHAI Phase 2 milestone payment overdue",
      message:
        "Invoice #GEO-INV-1014 for ₹6,50,000 (+GST) is 15 days overdue. Invoice Agent risk score: HIGH. Automated reminder queued.",
      severity: "critical",
    },
    {
      user_id: userId,
      title: "DGCA UAV Compliance & sensor calibration logged",
      message:
        "Annual calibration logs and remote pilot certifications updated for 4 Matrice 350 LiDAR UAV units.",
      severity: "info",
    },
  ]);
}
