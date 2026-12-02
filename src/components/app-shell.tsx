import { Link, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  Boxes,
  Building2,
  FileBarChart,
  Upload,
  LayoutDashboard,
  Menu,
  Moon,
  ReceiptText,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useTheme } from "@/components/theme-provider";
import { useNotifications } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { WealthCatalystLogo } from "@/components/wealth-catalyst-logo";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/chat", label: "AI CFO Chat", icon: Sparkles },
  { to: "/income", label: "Income", icon: TrendingUp },
  { to: "/expenses", label: "Expenses", icon: TrendingDown },
  { to: "/invoices", label: "Invoices", icon: ReceiptText },
  { to: "/contacts", label: "Customers & Suppliers", icon: Users },
  { to: "/inventory", label: "Inventory", icon: Boxes },
  { to: "/import", label: "Import Data", icon: Upload },
  { to: "/reports", label: "Reports", icon: FileBarChart },
  { to: "/notifications", label: "Alerts", icon: Bell },
  { to: "/settings", label: "Business Profile", icon: Building2 },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { theme, toggle } = useTheme();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { data: notifications } = useNotifications();
  const unread = (notifications ?? []).filter((n) => !n.read).length;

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

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {NAV.map((item) => {
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200",
                  active
                    ? "bg-primary/10 text-primary border border-primary/20 shadow-[0_1px_12px_rgba(212,175,55,0.12)] font-semibold"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-gradient-to-b from-amber-300 to-amber-500" />
                )}
                <item.icon className={cn("size-4.5 transition-colors", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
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

        <div className="border-t border-sidebar-border p-3">
          <div className="surface rounded-xl p-3 border-border/80 bg-card/60 backdrop-blur-sm">
            <div className="flex items-center gap-2">
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
              </span>
              <p className="text-xs font-semibold tracking-tight text-foreground">7 Agents Operational</p>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Cash flow, expenses, invoice predictions, tax & advisor intelligence.
            </p>
          </div>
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
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border/70 bg-background/80 px-4 backdrop-blur-xl sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)}>
            <Menu className="size-5" />
          </Button>
          <div className="flex-1" />
          <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme">
            {theme === "dark" ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
          </Button>
          <Link to="/notifications">
            <Button variant="ghost" size="icon" className="relative" aria-label="Alerts">
              <Bell className="size-4.5" />
              {unread > 0 && (
                <span className="absolute right-2 top-2 size-2 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(212,175,55,0.8)]" />
              )}
            </Button>
          </Link>
          <Link to="/chat">
            <Button className="gap-2 shadow-sm font-medium">
              <Sparkles className="size-4" /> Ask Wealth AI
            </Button>
          </Link>
        </header>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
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
