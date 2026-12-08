import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Building2, CheckCircle2, FlaskConical, Lock, Mail, User } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WealthCatalystLogo } from "@/components/wealth-catalyst-logo";
import { supabase } from "@/integrations/supabase/client";
import { localDb } from "@/lib/local-db";
import { seedDemoData } from "@/lib/seed";
import type { AppRole } from "@/lib/types";
import { enterSandboxMode, exitSandboxMode } from "@/lib/workspace-mode";

export const Route = createFileRoute("/signup")({
  ssr: false,
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      exitSandboxMode();
      throw redirect({ to: "/dashboard" });
    }
  },
  head: () => ({
    meta: [{ title: "Create account — Wealth Catalyst" }],
  }),
  component: SignupPage,
});

const ROLE_OPTIONS: { value: AppRole; label: string; hint: string }[] = [
  {
    value: "owner",
    label: "Business Owner",
    hint: "Creates an organization workspace and manages team access.",
  },
  {
    value: "accountant",
    label: "Accountant",
    hint: "Records incomes, expenses, invoices and imports for shared orgs.",
  },
  {
    value: "ca",
    label: "Chartered Accountant (CA)",
    hint: "Audits books, GST filings, reports and AI CFO insights.",
  },
];

function SignupPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<AppRole>("owner");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();
    if (!trimmedName || !trimmedEmail || password.length < 6) {
      setErrorMessage("Enter your name, valid email, and a password of at least 6 characters.");
      return;
    }

    setBusy(true);
    try {
      const metadata: Record<string, string> = {
        full_name: trimmedName,
        role,
      };
      if (role === "owner" && businessName.trim()) {
        metadata["business_name"] = businessName.trim();
      }

      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
          data: metadata,
        },
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      if (data.session) {
        exitSandboxMode();
        queryClient.clear();
        try {
          await supabase.rpc("accept_pending_invitations");
        } catch {
          // Non-blocking if migration RPC is not yet deployed
        }
        toast.success("Workspace created — welcome to Wealth Catalyst");
        await navigate({ to: "/dashboard" });
        return;
      }

      setConfirmationEmail(trimmedEmail);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not create account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleOAuth() {
    setErrorMessage(null);
    setOauthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/dashboard` },
      });
      if (error) {
        setErrorMessage(error.message);
        toast.error(error.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "OAuth sign-in is unavailable.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleTryDemo() {
    setSandboxBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        await supabase.auth.signOut();
      }
      enterSandboxMode();
      const existingProfile = await localDb.from("business_profiles").select("id").maybeSingle();
      if (!existingProfile.data) {
        await seedDemoData({ mode: "sandbox", organizationId: null, userId: null });
      }
      queryClient.clear();
      toast.success("Entered Sandbox Demo Workspace (browser-only)");
      await navigate({ to: "/dashboard" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open demo workspace");
    } finally {
      setSandboxBusy(false);
    }
  }

  const selectedRoleInfo = ROLE_OPTIONS.find((r) => r.value === role);

  return (
    <div className="min-h-screen canvas-gradient flex flex-col justify-between px-4 py-8">
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <Link to="/" className="flex items-center">
          <WealthCatalystLogo size="md" />
        </Link>
        <Link
          to="/login"
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          Sign in
        </Link>
      </header>

      <main className="mx-auto my-8 w-full max-w-md">
        <div className="surface p-6 sm:p-8 animate-rise">
          {confirmationEmail ? (
            <div className="space-y-4 text-center py-4">
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-success/15 text-success">
                <CheckCircle2 className="size-6" />
              </div>
              <h1 className="text-xl font-bold text-foreground">Confirm your email</h1>
              <p className="text-sm text-muted-foreground">
                We sent a verification link to{" "}
                <strong className="text-foreground">{confirmationEmail}</strong>. Open the link to
                activate your account, then sign in.
              </p>
              <Link to="/login" className="block pt-2">
                <Button className="w-full">Go to Sign in</Button>
              </Link>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Create your account
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Set up a new company ledger or collaborate as an Accountant or CA.
              </p>

              {errorMessage && (
                <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {errorMessage}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <Label htmlFor="signup-name" className="mb-1.5 block text-xs">
                    Full name
                  </Label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      placeholder="Aarav Mehta"
                      className="pl-9"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label className="mb-1.5 block text-xs">Primary role</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as AppRole)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLE_OPTIONS.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedRoleInfo && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {selectedRoleInfo.hint}
                    </p>
                  )}
                </div>

                {role === "owner" && (
                  <div>
                    <Label htmlFor="signup-business" className="mb-1.5 block text-xs">
                      Company / Organization name
                    </Label>
                    <div className="relative">
                      <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="signup-business"
                        type="text"
                        placeholder="Acme Enterprises Pvt Ltd"
                        className="pl-9"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <Label htmlFor="signup-email" className="mb-1.5 block text-xs">
                    Work email
                  </Label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@company.com"
                      className="pl-9"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="signup-password" className="mb-1.5 block text-xs">
                    Password (min 6 characters)
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="signup-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="••••••••"
                      className="pl-9"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      minLength={6}
                      required
                    />
                  </div>
                </div>

                <Button type="submit" className="w-full gap-2 font-semibold" disabled={busy}>
                  {busy ? "Creating account…" : "Create account"} <ArrowRight className="size-4" />
                </Button>
              </form>

              <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>or</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <div className="space-y-2.5">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleGoogleOAuth}
                  disabled={oauthBusy}
                >
                  {oauthBusy ? "Redirecting…" : "Continue with Google"}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  className="w-full gap-2 border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15"
                  onClick={handleTryDemo}
                  disabled={sandboxBusy}
                >
                  <FlaskConical className="size-4" />
                  {sandboxBusy ? "Preparing demo…" : "Try Demo Workspace (Sandbox)"}
                </Button>
              </div>

              <p className="mt-5 text-center text-xs text-muted-foreground">
                Already have an account?{" "}
                <Link to="/login" className="font-semibold text-primary hover:underline">
                  Sign in
                </Link>
              </p>
            </>
          )}
        </div>
      </main>

      <footer className="text-center text-[11px] text-muted-foreground">
        Multi-tenant RLS keeps your organization&apos;s financial data strictly isolated.
      </footer>
    </div>
  );
}
