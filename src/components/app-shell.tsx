import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  Bell,
  Boxes,
  Building2,
  ChevronsUpDown,
  FileBarChart,
  FlaskConical,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Moon,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useTheme } from "@/components/theme-provider";
import { CommandPalette } from "@/components/command-palette";
import { WealthCatalystLogo } from "@/components/wealth-catalyst-logo";
import {
  advisorAgent,
  cashFlowAgent,
  expenseAgent,
  healthAgent,
  invoiceAgent,
  taxAgent,
} from "@/lib/agents";
import { useNotifications, useSnapshot } from "@/lib/queries";
import type { AppRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace-context";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/scenarios", label: "Scenario Simulator", icon: SlidersHorizontal },
  { to: "/chat", label: "AI CFO Chat", icon: Sparkles },
  { to: "/income", label: "Income", icon: TrendingUp },
  { to: "/expenses", label: "Expenses", icon: TrendingDown },
  { to: "/invoices", label: "Invoices", icon: ReceiptText },
  { to: "/contacts", label: "Customers & Suppliers", icon: Users },
  { to: "/inventory", label: "Inventory", icon: Boxes },
  { to: "/import", label: "Import Data", icon: Upload },
  { to: "/reports", label: "Reports", icon: FileBarChart },
  { to: "/notifications", label: "Alerts", icon: Bell },
  { to: "/settings", label: "Workspace & Team", icon: Building2 },
] as const;

const ROLE_LABELS: Record<AppRole, string> = {
  owner: "Owner",
  accountant: "Accountant",
  ca: "CA (Audit)",
};

const ROLE_VIEW_OPTIONS: { value: AppRole; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "accountant", label: "Accountant" },
  { value: "ca", label: "CA" },
];

type AgentStatusTone = "healthy" | "attention" | "critical" | "idle";

type SpecialistAgentStatus = {
  id: string;
  name: string;
  icon: LucideIcon;
  status: string;
  detail: string;
  tone: AgentStatusTone;
  to: string;
};

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [creatingOrg, setCreatingOrg] = useState(false);

  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const {
    mode,
    email,
    memberships,
    activeOrg,
    organizationId,
    role,
    roleView,
    setRoleView,
    isLoading: workspaceLoading,
    error: workspaceError,
    switchOrganization,
    refreshOrganizations,
    createOrganization,
    signOut,
    exitDemo,
  } = useWorkspace();

  const { data: notifications } = useNotifications();
  const { data: snapshot } = useSnapshot();
  const unread = (notifications ?? []).filter((n) => !n.read).length;

  const specialistAgents = useMemo<SpecialistAgentStatus[]>(() => {
    const hasData =
      !!snapshot &&
      (snapshot.incomes.length > 0 || snapshot.expenses.length > 0 || snapshot.invoices.length > 0);

    if (!hasData || !snapshot) {
      return [
        {
          id: "cash-flow",
          name: "Cash Flow",
          icon: Wallet,
          status: "Standby",
          detail: "Awaiting transactions",
          tone: "idle",
          to: "/dashboard",
        },
        {
          id: "expense-intel",
          name: "Expense Intelligence",
          icon: AlertTriangle,
          status: "Standby",
          detail: "Awaiting expense rows",
          tone: "idle",
          to: "/expenses",
        },
        {
          id: "invoice-risk",
          name: "Invoice Risk",
          icon: ReceiptText,
          status: "Standby",
          detail: "Awaiting receivables",
          tone: "idle",
          to: "/invoices",
        },
        {
          id: "business-health",
          name: "Business Health",
          icon: ShieldCheck,
          status: "Standby",
          detail: "Awaiting ledger baseline",
          tone: "idle",
          to: "/dashboard",
        },
        {
          id: "tax-compliance",
          name: "Tax & Compliance",
          icon: FileBarChart,
          status: "Standby",
          detail: "Awaiting GST records",
          tone: "idle",
          to: "/reports",
        },
        {
          id: "strategic-advisor",
          name: "Strategic Advisor",
          icon: Lightbulb,
          status: "Standby",
          detail: "Ready to synthesize",
          tone: "idle",
          to: "/chat",
        },
      ];
    }

    const cash = cashFlowAgent(snapshot);
    const expense = expenseAgent(snapshot.expenses);
    const invoices = invoiceAgent(snapshot);
    const health = healthAgent(snapshot);
    const tax = taxAgent(snapshot);
    const recs = advisorAgent(snapshot);

    const flaggedExpenses = expense.anomalies.length + expense.duplicates.length;
    const highRiskInvoices = invoices.risks.filter((r) => r.riskLabel === "high").length;

    return [
      {
        id: "cash-flow",
        name: "Cash Flow",
        icon: Wallet,
        status: cash.runwayMonths === null ? "Positive" : `${cash.runwayMonths}m runway`,
        detail: `${cash.confidence}% model confidence`,
        tone: cash.runwayMonths !== null && cash.runwayMonths < 4 ? "critical" : "healthy",
        to: "/dashboard",
      },
      {
        id: "expense-intel",
        name: "Expense Intelligence",
        icon: AlertTriangle,
        status: flaggedExpenses > 0 ? `${flaggedExpenses} flagged` : "Nominal",
        detail: `${expense.anomalies.length} outliers · ${expense.duplicates.length} dupes`,
        tone: expense.anomalies.some((a) => a.severity === "high")
          ? "critical"
          : flaggedExpenses > 0
            ? "attention"
            : "healthy",
        to: "/expenses",
      },
      {
        id: "invoice-risk",
        name: "Invoice Risk",
        icon: ReceiptText,
        status:
          highRiskInvoices > 0
            ? `${highRiskInvoices} high risk`
            : invoices.overdue > 0
              ? "Overdue watch"
              : "Current",
        detail: `${invoices.risks.length} open · ${invoices.averageDelay}d avg delay`,
        tone: highRiskInvoices > 0 ? "critical" : invoices.overdue > 0 ? "attention" : "healthy",
        to: "/invoices",
      },
      {
        id: "business-health",
        name: "Business Health",
        icon: Activity,
        status: `Grade ${health.grade}`,
        detail: `${health.score}/100 composite score`,
        tone: health.score >= 70 ? "healthy" : health.score >= 55 ? "attention" : "critical",
        to: "/dashboard",
      },
      {
        id: "tax-compliance",
        name: "Tax & Compliance",
        icon: FileBarChart,
        status: tax.daysToFiling <= 20 ? `Due in ${tax.daysToFiling}d` : `${tax.quarterLabel}`,
        detail: `Filing ${tax.nextFilingDate}`,
        tone: tax.daysToFiling <= 20 ? "attention" : "healthy",
        to: "/reports",
      },
      {
        id: "strategic-advisor",
        name: "Strategic Advisor",
        icon: Lightbulb,
        status: `${recs.length} ${recs.length === 1 ? "move" : "moves"}`,
        detail: `${recs.filter((r) => r.impact === "high").length} high-impact priority`,
        tone: recs.some((r) => r.impact === "high") ? "attention" : "healthy",
        to: "/notifications",
      },
    ];
  }, [snapshot]);

  const attentionCount = specialistAgents.filter(
    (a) => a.tone === "critical" || a.tone === "attention",
  ).length;
  const hasCriticalAgent = specialistAgents.some((a) => a.tone === "critical");
  const allStandby = specialistAgents.every((a) => a.tone === "idle");

  async function handleCreateOrg() {
    const trimmed = newOrgName.trim();
    if (!trimmed) {
      toast.error("Enter a workspace name");
      return;
    }
    setCreatingOrg(true);
    try {
      await createOrganization(trimmed);
      toast.success(`Created workspace "${trimmed}"`);
      setNewOrgName("");
      setNewOrgOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create workspace");
    } finally {
      setCreatingOrg(false);
    }
  }

  return (
    <div className="min-h-screen canvas-gradient">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-sidebar-border bg-sidebar transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-5 py-5">
          <Link to="/dashboard" className="flex items-center">
            <WealthCatalystLogo size="md" />
          </Link>
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(false)}>
            <X className="size-4" />
          </Button>
        </div>

        <div className="px-3 pb-3">
          {mode === "sandbox" ? (
            <div className="rounded-xl border border-warning/30 bg-warning/10 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-warning">
                  <FlaskConical className="size-3.5" /> Sandbox Demo
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px] text-foreground hover:text-primary"
                  onClick={() => void exitDemo()}
                >
                  Exit
                </Button>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Local browser data only.{" "}
                <Link to="/login" className="font-semibold text-primary hover:underline">
                  Sign in
                </Link>{" "}
                for live Supabase sync.
              </p>
            </div>
          ) : workspaceLoading ? (
            <Skeleton className="h-12 w-full rounded-xl" />
          ) : activeOrg ? (
            <div className="space-y-1.5 rounded-xl border border-border/80 bg-card/70 p-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Workspace
                </span>
                {role && (
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-semibold">
                    {ROLE_LABELS[role]}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Select value={activeOrg.organization_id} onValueChange={switchOrganization}>
                  <SelectTrigger className="h-8 text-xs font-semibold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {memberships.map((m) => (
                      <SelectItem key={m.organization_id} value={m.organization_id}>
                        {m.organization.name} ({ROLE_LABELS[m.role]})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  title="New organization"
                  onClick={() => setNewOrgOpen(true)}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {NAV.map((item) => {
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150",
                  active
                    ? "bg-primary/10 text-primary border border-primary/25 font-semibold"
                    : "border border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-primary" />
                )}
                <item.icon
                  className={cn(
                    "size-4.5 transition-colors",
                    active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
                  )}
                />
                <span className="flex-1">{item.label}</span>
                {item.to === "/notifications" && unread > 0 && (
                  <Badge className="h-5 min-w-5 justify-center rounded-full px-1.5 text-[11px] bg-primary text-primary-foreground">
                    {unread}
                  </Badge>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-sidebar-border p-3 space-y-2.5">
          {mode === "authenticated" && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/70 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-foreground">
                  {email ?? "Signed in"}
                </p>
                <p className="text-[10px] text-muted-foreground">Authenticated session</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                title="Sign out"
                onClick={() => void signOut()}
              >
                <LogOut className="size-3.5" />
              </Button>
            </div>
          )}

          <div className="rounded-xl border border-border bg-card/70 p-2">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Role View
              </span>
              <span className="text-[10px] font-medium text-primary">{ROLE_LABELS[roleView]}</span>
            </div>
            <div
              role="group"
              aria-label="Role View"
              className="grid grid-cols-3 gap-1 rounded-lg bg-muted/80 p-0.5 border border-border/60"
            >
              {ROLE_VIEW_OPTIONS.map((opt) => {
                const selected = roleView === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRoleView(opt.value)}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                      selected
                        ? "bg-card text-foreground border border-border shadow-2xs font-semibold"
                        : "text-muted-foreground hover:text-foreground border border-transparent",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Popover open={agentsOpen} onOpenChange={setAgentsOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Inspect 6 Specialist Agents"
                className="w-full rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-card/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        allStandby
                          ? "bg-muted-foreground"
                          : hasCriticalAgent
                            ? "bg-destructive"
                            : attentionCount > 0
                              ? "bg-warning"
                              : "bg-success",
                      )}
                    />
                    <p className="truncate text-xs font-semibold tracking-tight text-foreground">
                      6 Specialist Agents
                    </p>
                  </div>
                  <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {allStandby
                    ? "Standby · load or add ledger entries"
                    : attentionCount > 0
                      ? `${attentionCount} active ${attentionCount === 1 ? "signal" : "signals"} · click to inspect`
                      : "All 6 agents nominal · click to inspect"}
                </p>
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="start"
              sideOffset={8}
              collisionPadding={12}
              className="w-[296px] max-w-[calc(100vw-24px)] border-border bg-popover p-3 shadow-[var(--shadow-lift)]"
            >
              <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">6 Specialist Agents</p>
                  <p className="text-[11px] text-muted-foreground">
                    Live telemetry from active snapshot
                  </p>
                </div>
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-mono">
                  {allStandby ? "IDLE" : "LIVE"}
                </Badge>
              </div>
              <div className="space-y-1">
                {specialistAgents.map((agent) => {
                  const statusColor =
                    agent.tone === "critical"
                      ? "text-destructive bg-destructive/10 border-destructive/25"
                      : agent.tone === "attention"
                        ? "text-warning bg-warning/10 border-warning/25"
                        : agent.tone === "healthy"
                          ? "text-success bg-success/10 border-success/25"
                          : "text-muted-foreground bg-muted border-border";
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => {
                        setAgentsOpen(false);
                        setOpen(false);
                        void navigate({ to: agent.to });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/70 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <agent.icon className="size-3.5 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">
                            {agent.name}
                          </p>
                          <p className="truncate text-[10px] text-muted-foreground">
                            {agent.detail}
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold",
                          statusColor,
                        )}
                      >
                        {agent.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </aside>

      {open && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 sm:gap-3 border-b border-border bg-background/85 px-3 backdrop-blur-md sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="size-5" />
          </Button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {mode === "sandbox" && (
              <Badge
                variant="outline"
                className="truncate border-warning/40 bg-warning/10 text-warning"
              >
                Sandbox Mode
              </Badge>
            )}
            {mode === "authenticated" && role === "ca" && (
              <Badge variant="outline" className="gap-1 truncate border-primary/30 text-primary">
                <Shield className="size-3 shrink-0" /> Read-only Audit (CA)
              </Badge>
            )}
            {roleView !== "owner" && !(mode === "authenticated" && role === "ca") && (
              <Badge
                variant="outline"
                className="hidden sm:inline-flex gap-1 truncate border-border bg-muted/60 text-foreground"
              >
                <Shield className="size-3 shrink-0 text-primary" /> {ROLE_LABELS[roleView]} View
              </Badge>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCommandOpen(true)}
            aria-label="Open command palette"
            className="h-9 gap-2 px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground sm:w-48 sm:justify-between"
          >
            <span className="inline-flex items-center gap-1.5">
              <Search className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">Search…</span>
            </span>
            <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-block">
              ⌘K
            </kbd>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggle}
            aria-label="Toggle theme"
            className="shrink-0"
          >
            {theme === "dark" ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
          </Button>
          <Link to="/notifications" className="shrink-0">
            <Button variant="ghost" size="icon" className="relative" aria-label="Alerts">
              <Bell className="size-4.5" />
              {unread > 0 && (
                <span className="absolute right-2 top-2 size-2 rounded-full bg-primary" />
              )}
            </Button>
          </Link>
          <Link to="/chat" className="shrink-0">
            <Button size="sm" className="h-9 gap-1.5 px-3 shadow-sm font-medium sm:gap-2 sm:px-4">
              <Sparkles className="size-4" />
              <span className="hidden sm:inline">Ask Wealth AI</span>
              <span className="sm:hidden">Ask AI</span>
            </Button>
          </Link>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
          {mode === "authenticated" && workspaceError ? (
            <div className="surface mx-auto max-w-lg p-6 text-center space-y-3">
              <h2 className="text-lg font-semibold text-foreground">
                Could not load workspace memberships
              </h2>
              <p className="text-sm text-muted-foreground">{workspaceError.message}</p>
              <p className="text-xs text-muted-foreground">
                Ensure the multi-tenant organization SQL migration has been applied to your Supabase
                project.
              </p>
              <Button
                variant="outline"
                className="gap-2"
                onClick={() => void refreshOrganizations()}
              >
                <RefreshCw className="size-4" /> Retry
              </Button>
            </div>
          ) : mode === "authenticated" && !workspaceLoading && !organizationId ? (
            <div className="surface mx-auto max-w-xl p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="text-xl font-bold text-foreground">No shared workspace yet</h2>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  You are signed in as <strong className="text-foreground">{email}</strong>. Ask a
                  company Owner to invite this email address as an Accountant or CA, or create your
                  own organization workspace below.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => setNewOrgOpen(true)} className="gap-2">
                  <Plus className="size-4" /> Create Organization
                </Button>
                <Button
                  variant="outline"
                  className="gap-2"
                  onClick={() => void refreshOrganizations()}
                >
                  <RefreshCw className="size-4" /> Check for Invitations
                </Button>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      <Dialog open={newOrgOpen} onOpenChange={setNewOrgOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create organization workspace</DialogTitle>
            <DialogDescription>
              You will be provisioned as Owner and can invite your Accountant or CA.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="new-org-name" className="text-xs">
              Organization name
            </Label>
            <Input
              id="new-org-name"
              placeholder="Acme Ventures Pvt Ltd"
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOrgOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleCreateOrg()} disabled={creatingOrg}>
              {creatingOrg ? "Creating…" : "Create workspace"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 animate-rise">
      <div>
        <h1 className="text-2xl font-bold sm:text-[28px]">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}
