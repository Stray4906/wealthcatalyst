import { createFileRoute, Link, redirect, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, FlaskConical, Lock, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WealthCatalystLogo } from "@/components/wealth-catalyst-logo";
import { supabase } from "@/integrations/supabase/client";
import { localDb } from "@/lib/local-db";
import { seedDemoData } from "@/lib/seed";
import { enterSandboxMode, exitSandboxMode, sanitizeRedirectPath } from "@/lib/workspace-mode";

const LoginSearchSchema = z.object({
  redirect: z.string().optional(),
});

export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => {
    const parsed = LoginSearchSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      exitSandboxMode();
      throw redirect({ to: "/dashboard" });
    }
  },
  head: () => ({
    meta: [{ title: "Sign in — Wealth Catalyst" }],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/login" });
  const targetPath = sanitizeRedirectPath(search.redirect, "/dashboard");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage("Please enter your email and password.");
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error) {
        setErrorMessage(error.message);
        return;
      }

      exitSandboxMode();
      queryClient.clear();
      try {
        await supabase.rpc("accept_pending_invitations");
      } catch {
        // Non-blocking if migration RPC is not yet deployed
      }
      toast.success("Signed in to Wealth Catalyst");
      await navigate({ to: targetPath as "/dashboard" });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleOAuth() {
    setErrorMessage(null);
    setOauthBusy(true);
    try {
      const redirectTo = `${window.location.origin}${targetPath}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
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

  return (
    <div className="min-h-screen canvas-gradient flex flex-col justify-between px-4 py-8">
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <Link to="/" className="flex items-center">
          <WealthCatalystLogo size="md" />
        </Link>
        <Link
          to="/signup"
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          Create account
        </Link>
      </header>

      <main className="mx-auto my-8 w-full max-w-md">
        <div className="surface p-6 sm:p-8 animate-rise">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Welcome back</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Sign in to access your organization&apos;s live ledger and AI CFO workspace.
          </p>

          {errorMessage && (
            <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <Label htmlFor="login-email" className="mb-1.5 block text-xs">
                Work email
              </Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="founder@company.com"
                  className="pl-9"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="login-password" className="mb-1.5 block text-xs">
                Password
              </Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="pl-9"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            <Button type="submit" className="w-full gap-2 font-semibold" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"} <ArrowRight className="size-4" />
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
            Don&apos;t have an account?{" "}
            <Link to="/signup" className="font-semibold text-primary hover:underline">
              Create workspace
            </Link>
          </p>
        </div>
      </main>

      <footer className="text-center text-[11px] text-muted-foreground">
        Demo Workspace stores sample data locally in your browser and never mixes with Supabase
        accounts.
      </footer>
    </div>
  );
}
