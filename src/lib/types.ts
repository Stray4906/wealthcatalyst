export type AppRole = "owner" | "accountant" | "ca";

export type WorkspaceMode = "authenticated" | "sandbox";

export type Organization = {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
};

export type OrganizationMembership = {
  organization_id: string;
  role: AppRole;
  organization: Organization;
};

export type OrganizationMemberDetail = {
  id: string;
  organization_id: string;
  user_id: string;
  role: AppRole;
  created_at: string;
  full_name: string | null;
  email: string | null;
};

export type OrganizationInvitation = {
  id: string;
  organization_id: string;
  email: string;
  role: AppRole;
  accepted_at: string | null;
  created_at: string;
};

export type Income = {
  id: string;
  date: string;
  amount: number;
  source: string;
  category: string;
  customer_id: string | null;
  invoice_id?: string | null;
  notes: string | null;
};

export type Expense = {
  id: string;
  date: string;
  amount: number;
  vendor: string | null;
  category: string;
  payment_method: string;
  supplier_id: string | null;
  notes: string | null;
};

export type Invoice = {
  id: string;
  invoice_number: string;
  customer_id: string | null;
  issue_date: string;
  due_date: string;
  amount: number;
  tax_amount: number;
  status: string;
  paid_date: string | null;
};

export type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  gstin: string | null;
  payment_terms_days: number;
};

export type Supplier = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  category: string | null;
};

export type InventoryItem = {
  id: string;
  sku: string | null;
  name: string;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  reorder_level: number;
};

export type BusinessProfile = {
  id: string;
  name: string;
  industry: string | null;
  gstin: string | null;
  currency: string;
  fiscal_year_start: number;
  opening_cash_balance?: number;
  address: string | null;
};

export type NotificationRow = {
  id: string;
  title: string;
  message: string | null;
  severity: string;
  read: boolean;
  created_at: string;
};

export type Snapshot = {
  incomes: Income[];
  expenses: Expense[];
  invoices: Invoice[];
  customers: Customer[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  business: BusinessProfile | null;
};

export const BUSINESS_INDUSTRIES = [
  "Manufacturing",
  "Retail",
  "Services",
  "SaaS / Technology",
  "Geospatial & Surveying",
  "Hospitality",
  "Logistics",
  "Healthcare",
  "Other",
] as const;

export const EXPENSE_CATEGORIES = [
  "Payroll",
  "Rent",
  "Marketing",
  "Software",
  "Utilities",
  "Travel",
  "Raw Materials",
  "Professional Fees",
  "Logistics",
  "Miscellaneous",
];

export const INCOME_CATEGORIES = [
  "Product Sales",
  "Service Revenue",
  "Subscriptions",
  "Consulting",
  "Interest Income",
  "Other Income",
];

export type IndustryCategoryPreset = {
  expense: string[];
  income: string[];
};

export const INDUSTRY_CATEGORY_PRESETS: Record<string, IndustryCategoryPreset> = {
  "Geospatial & Surveying": {
    expense: [
      "Cloud & Infrastructure",
      "Sensor Hardware & Spares",
      "Drone Operations & Fuel",
      "Satellite Imagery & Maps",
      "Equipment Maintenance",
    ],
    income: [
      "Drone Surveying & LiDAR",
      "GIS Analytics Platform",
      "Geotechnical Monitoring",
      "Satellite Data Processing",
    ],
  },
  "SaaS / Technology": {
    expense: ["Cloud & Infrastructure"],
    income: [],
  },
  Manufacturing: {
    expense: ["Equipment Maintenance"],
    income: [],
  },
  Logistics: {
    expense: ["Equipment Maintenance"],
    income: [],
  },
};

export function getExpenseCategories(industry?: string | null): string[] {
  const extras = industry ? (INDUSTRY_CATEGORY_PRESETS[industry]?.expense ?? []) : [];
  return Array.from(new Set([...EXPENSE_CATEGORIES, ...extras]));
}

export function getIncomeCategories(industry?: string | null): string[] {
  const extras = industry ? (INDUSTRY_CATEGORY_PRESETS[industry]?.income ?? []) : [];
  return Array.from(new Set([...INCOME_CATEGORIES, ...extras]));
}
