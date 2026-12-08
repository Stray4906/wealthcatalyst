import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceProvider } from "@/lib/workspace-context";
import { exitSandboxMode, isSandboxMode } from "@/lib/workspace-mode";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    if (typeof window === "undefined") {
      return {
        mode: "authenticated" as const,
        userId: null as string | null,
        email: null as string | null,
      };
    }

    const { data } = await supabase.auth.getSession();
    if (data.session) {
      exitSandboxMode();
      return {
        mode: "authenticated" as const,
        userId: data.session.user.id,
        email: data.session.user.email ?? null,
      };
    }

    if (isSandboxMode()) {
      return {
        mode: "sandbox" as const,
        userId: null as string | null,
        email: null as string | null,
      };
    }

    throw redirect({
      to: "/login",
      search: { redirect: location.pathname },
    });
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { mode, userId, email } = Route.useRouteContext();
  return (
    <WorkspaceProvider mode={mode} userId={userId} email={email}>
      <AppShell>
        <Outlet />
      </AppShell>
    </WorkspaceProvider>
  );
}
