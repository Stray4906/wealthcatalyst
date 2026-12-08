import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Bell,
  Boxes,
  Building2,
  Download,
  FileBarChart,
  LayoutDashboard,
  Moon,
  ReceiptText,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTheme } from "@/components/theme-provider";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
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
import { formatCurrency, formatDate } from "@/lib/format";
import { useNotifications, useSnapshot } from "@/lib/queries";
import { buildFinancialBriefingPdf } from "@/lib/report-export";

const COMMAND_NAV_ITEMS: { to: string; label: string; icon: LucideIcon; keywords: string }[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, keywords: "home overview kpi" },
  {
    to: "/scenarios",
    label: "Scenario Simulator",
    icon: SlidersHorizontal,
    keywords: "what if runway hiring capex delay simulation stress test",
  },
  { to: "/chat", label: "AI CFO Chat", icon: Sparkles, keywords: "assistant ask ai advisor" },
  { to: "/income", label: "Income", icon: TrendingUp, keywords: "revenue sales receipts" },
  { to: "/expenses", label: "Expenses", icon: TrendingDown, keywords: "spend costs bills" },
  { to: "/invoices", label: "Invoices", icon: ReceiptText, keywords: "receivables ar overdue" },
  {
    to: "/contacts",
    label: "Customers & Suppliers",
    icon: Users,
    keywords: "clients vendors parties",
  },
  { to: "/inventory", label: "Inventory", icon: Boxes, keywords: "stock sku items" },
  { to: "/import", label: "Import Data", icon: Upload, keywords: "tally zoho winman csv xml" },
  { to: "/reports", label: "Reports", icon: FileBarChart, keywords: "pdf export p&l pnl" },
  { to: "/notifications", label: "Alerts", icon: Bell, keywords: "notifications risks" },
  {
    to: "/settings",
    label: "Workspace & Team",
    icon: Building2,
    keywords: "organization members profile",
  },
];

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const { data: snapshot } = useSnapshot();
  const { data: notifications } = useNotifications();
  const [query, setQuery] = useState("");

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const currency = snapshot?.business?.currency ?? "INR";
  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    const customers = snapshot?.customers ?? [];
    const customerMap = new Map(customers.map((c) => [c.id, c.name]));

    const navMatches = COMMAND_NAV_ITEMS.filter(
      (item) =>
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.to.toLowerCase().includes(q),
    );

    const recordLimit = q ? 6 : 3;

    const invoices = (snapshot?.invoices ?? [])
      .filter((inv) => {
        if (!q) return true;
        const cust = customerMap.get(inv.customer_id ?? "") ?? "";
        return (
          inv.invoice_number.toLowerCase().includes(q) ||
          inv.status.toLowerCase().includes(q) ||
          cust.toLowerCase().includes(q)
        );
      })
      .slice(0, recordLimit)
      .map((inv) => ({
        id: inv.id,
        title: `${inv.invoice_number} · ${customerMap.get(inv.customer_id ?? "") ?? "Customer"}`,
        meta: `${inv.status} · due ${formatDate(inv.due_date)}`,
        amount: formatCurrency(Number(inv.amount) + Number(inv.tax_amount), currency, true),
      }));

    const incomes = (snapshot?.incomes ?? [])
      .filter((inc) => {
        if (!q) return true;
        return (
          inc.source.toLowerCase().includes(q) ||
          inc.category.toLowerCase().includes(q) ||
          (inc.notes ?? "").toLowerCase().includes(q)
        );
      })
      .slice(0, recordLimit)
      .map((inc) => ({
        id: inc.id,
        title: inc.source || inc.category,
        meta: `${inc.category} · ${formatDate(inc.date)}`,
        amount: formatCurrency(Number(inc.amount), currency, true),
      }));

    const expenses = (snapshot?.expenses ?? [])
      .filter((exp) => {
        if (!q) return true;
        return (
          (exp.vendor ?? "").toLowerCase().includes(q) ||
          exp.category.toLowerCase().includes(q) ||
          exp.payment_method.toLowerCase().includes(q)
        );
      })
      .slice(0, recordLimit)
      .map((exp) => ({
        id: exp.id,
        title: exp.vendor ?? exp.category,
        meta: `${exp.category} · ${formatDate(exp.date)}`,
        amount: formatCurrency(Number(exp.amount), currency, true),
      }));

    const contacts = [
      ...customers.map((c) => ({
        id: `c-${c.id}`,
        title: c.name,
        meta: c.company ? `Customer · ${c.company}` : "Customer",
        searchText: `${c.name} ${c.company ?? ""} ${c.email ?? ""} ${c.gstin ?? ""}`.toLowerCase(),
      })),
      ...(snapshot?.suppliers ?? []).map((s) => ({
        id: `s-${s.id}`,
        title: s.name,
        meta: s.category ? `Supplier · ${s.category}` : "Supplier",
        searchText: `${s.name} ${s.category ?? ""} ${s.email ?? ""}`.toLowerCase(),
      })),
    ]
      .filter((c) => !q || c.searchText.includes(q) || c.meta.toLowerCase().includes(q))
      .slice(0, recordLimit);

    const inventory = (snapshot?.inventory ?? [])
      .filter(
        (item) =>
          !q || item.name.toLowerCase().includes(q) || (item.sku ?? "").toLowerCase().includes(q),
      )
      .slice(0, recordLimit)
      .map((item) => ({
        id: item.id,
        title: item.name,
        meta: `${item.sku ? `${item.sku} · ` : ""}${item.quantity} in stock`,
      }));

    const rawAlerts: {
      id: string;
      title: string;
      meta: string;
      badge: string;
      to: string;
      severity: "critical" | "warning";
    }[] = [];

    if (snapshot) {
      const invSignals = invoiceAgent(snapshot);
      for (const risk of invSignals.risks) {
        if (risk.riskLabel === "high") {
          rawAlerts.push({
            id: `risk-inv-${risk.invoiceId}`,
            title: `${risk.invoiceNumber} · ${risk.customer}`,
            meta: `${formatCurrency(risk.amount, currency, true)} · ${risk.daysOverdue > 0 ? `${risk.daysOverdue}d overdue` : `risk ${risk.riskScore}/100`}`,
            badge: "High Risk",
            to: "/invoices",
            severity: "critical",
          });
        }
      }

      const expSignals = expenseAgent(snapshot.expenses);
      for (const anomaly of expSignals.anomalies) {
        if (anomaly.severity === "high") {
          rawAlerts.push({
            id: `risk-exp-${anomaly.id}`,
            title: `${anomaly.vendor} · ${anomaly.category}`,
            meta: `${formatCurrency(anomaly.amount, currency, true)} · ${anomaly.reason}`,
            badge: "Anomaly",
            to: "/expenses",
            severity: "critical",
          });
        }
      }

      const recs = advisorAgent(snapshot);
      for (const rec of recs) {
        if (rec.impact === "high") {
          rawAlerts.push({
            id: `risk-rec-${rec.id}`,
            title: rec.title,
            meta: `${rec.agent} · ${rec.action}`,
            badge: "Priority",
            to: "/notifications",
            severity: "warning",
          });
        }
      }
    }

    for (const n of notifications ?? []) {
      if (n.severity === "critical" || n.severity === "warning" || !n.read) {
        rawAlerts.push({
          id: `notif-${n.id}`,
          title: n.title,
          meta: n.message ?? `Alert · ${formatDate(n.created_at)}`,
          badge: n.severity === "critical" ? "Critical" : "Alert",
          to: "/notifications",
          severity: n.severity === "critical" ? "critical" : "warning",
        });
      }
    }

    const highRiskAlerts = rawAlerts
      .filter(
        (a) =>
          !q ||
          a.title.toLowerCase().includes(q) ||
          a.meta.toLowerCase().includes(q) ||
          a.badge.toLowerCase().includes(q) ||
          "alert risk overdue".includes(q),
      )
      .slice(0, recordLimit);

    const showThemeAction =
      !q ||
      "toggle theme".includes(q) ||
      "dark mode".includes(q) ||
      "light mode".includes(q) ||
      "switch".includes(q);
    const showAiAction =
      !q || "open ai cfo".includes(q) || "ask wealth ai".includes(q) || "chat advisor".includes(q);
    const showBriefingAction =
      !q ||
      "download executive briefing".includes(q) ||
      "export pdf report".includes(q) ||
      "briefing".includes(q);

    return {
      navMatches,
      highRiskAlerts,
      invoices,
      incomes,
      expenses,
      contacts,
      inventory,
      showThemeAction,
      showAiAction,
      showBriefingAction,
    };
  }, [snapshot, notifications, q, currency]);

  const hasQuickActions =
    results.showThemeAction || results.showAiAction || results.showBriefingAction;

  const hasAny =
    results.navMatches.length > 0 ||
    results.highRiskAlerts.length > 0 ||
    results.invoices.length > 0 ||
    results.incomes.length > 0 ||
    results.expenses.length > 0 ||
    results.contacts.length > 0 ||
    results.inventory.length > 0 ||
    hasQuickActions;

  function goTo(to: string) {
    onOpenChange(false);
    void navigate({ to });
  }

  function handleDownloadBriefing() {
    if (!snapshot) {
      toast.error("Financial snapshot is still loading");
      return;
    }
    const series = monthlySeries(snapshot.incomes, snapshot.expenses, 12);
    const report = {
      series,
      revenue: series.reduce((s, m) => s + m.revenue, 0),
      expenses: series.reduce((s, m) => s + m.expenses, 0),
      health: healthAgent(snapshot),
      cash: cashFlowAgent(snapshot),
      invoices: invoiceAgent(snapshot),
      tax: taxAgent(snapshot),
      recs: advisorAgent(snapshot),
      balance: cashBalance(snapshot),
    };
    const doc = buildFinancialBriefingPdf({
      report,
      businessName: snapshot.business?.name ?? "Your business",
      currency,
    });
    doc.save("wealthcatalyst-financial-briefing.pdf");
    toast.success("Executive briefing PDF downloaded");
    onOpenChange(false);
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} shouldFilter={false}>
      <CommandInput
        placeholder="Jump to a page, customer, invoice, alert, or action…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        {!hasAny && <CommandEmpty>No matching pages, records, or actions.</CommandEmpty>}

        {hasQuickActions && (
          <CommandGroup heading="Quick actions">
            {results.showThemeAction && (
              <CommandItem
                value="action-toggle-theme"
                onSelect={() => {
                  toggle();
                  onOpenChange(false);
                }}
              >
                {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
                <span>Toggle theme ({theme === "dark" ? "light" : "dark"} mode)</span>
                <CommandShortcut>Theme</CommandShortcut>
              </CommandItem>
            )}
            {results.showAiAction && (
              <CommandItem value="action-open-ai-cfo" onSelect={() => goTo("/chat")}>
                <Sparkles className="size-4 text-primary" />
                <span>Open AI CFO</span>
                <CommandShortcut>/chat</CommandShortcut>
              </CommandItem>
            )}
            {results.showBriefingAction && (
              <CommandItem value="action-download-briefing" onSelect={handleDownloadBriefing}>
                <Download className="size-4 text-primary" />
                <span>Download Executive Briefing</span>
                <CommandShortcut>PDF</CommandShortcut>
              </CommandItem>
            )}
          </CommandGroup>
        )}

        {results.highRiskAlerts.length > 0 && (
          <CommandGroup heading="High-risk alerts">
            {results.highRiskAlerts.map((alert) => (
              <CommandItem
                key={alert.id}
                value={`alert-${alert.id}`}
                onSelect={() => goTo(alert.to)}
              >
                {alert.severity === "critical" ? (
                  <ShieldAlert className="size-4 text-destructive" />
                ) : (
                  <AlertTriangle className="size-4 text-warning" />
                )}
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{alert.title}</span>
                  <span className="truncate text-[11px] text-muted-foreground">{alert.meta}</span>
                </div>
                <CommandShortcut
                  className={alert.severity === "critical" ? "text-destructive" : "text-warning"}
                >
                  {alert.badge}
                </CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.navMatches.length > 0 && (
          <CommandGroup heading="Navigation">
            {results.navMatches.map((item) => (
              <CommandItem key={item.to} value={`nav-${item.to}`} onSelect={() => goTo(item.to)}>
                <item.icon className="size-4" />
                <span>{item.label}</span>
                <CommandShortcut>{item.to}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {(results.invoices.length > 0 ||
          results.incomes.length > 0 ||
          results.expenses.length > 0 ||
          results.contacts.length > 0 ||
          results.inventory.length > 0) && <CommandSeparator />}

        {results.invoices.length > 0 && (
          <CommandGroup heading="Invoices">
            {results.invoices.map((inv) => (
              <CommandItem key={inv.id} value={`inv-${inv.id}`} onSelect={() => goTo("/invoices")}>
                <ReceiptText className="size-4 text-primary" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{inv.title}</span>
                  <span className="text-[11px] text-muted-foreground capitalize">{inv.meta}</span>
                </div>
                <span className="num text-xs font-semibold">{inv.amount}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.incomes.length > 0 && (
          <CommandGroup heading="Income">
            {results.incomes.map((inc) => (
              <CommandItem key={inc.id} value={`inc-${inc.id}`} onSelect={() => goTo("/income")}>
                <TrendingUp className="size-4 text-success" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{inc.title}</span>
                  <span className="text-[11px] text-muted-foreground">{inc.meta}</span>
                </div>
                <span className="num text-xs font-semibold">{inc.amount}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.expenses.length > 0 && (
          <CommandGroup heading="Expenses">
            {results.expenses.map((exp) => (
              <CommandItem key={exp.id} value={`exp-${exp.id}`} onSelect={() => goTo("/expenses")}>
                <TrendingDown className="size-4 text-warning" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{exp.title}</span>
                  <span className="text-[11px] text-muted-foreground">{exp.meta}</span>
                </div>
                <span className="num text-xs font-semibold">{exp.amount}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.contacts.length > 0 && (
          <CommandGroup heading="Customers & Suppliers">
            {results.contacts.map((c) => (
              <CommandItem key={c.id} value={`contact-${c.id}`} onSelect={() => goTo("/contacts")}>
                <Users className="size-4 text-muted-foreground" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{c.title}</span>
                  <span className="text-[11px] text-muted-foreground">{c.meta}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.inventory.length > 0 && (
          <CommandGroup heading="Inventory">
            {results.inventory.map((item) => (
              <CommandItem
                key={item.id}
                value={`inventory-${item.id}`}
                onSelect={() => goTo("/inventory")}
              >
                <Boxes className="size-4 text-muted-foreground" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{item.title}</span>
                  <span className="text-[11px] text-muted-foreground">{item.meta}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
