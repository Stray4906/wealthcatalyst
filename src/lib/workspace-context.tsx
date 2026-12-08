import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole, OrganizationMembership, WorkspaceMode } from "./types";
import {
  canManageWorkspace,
  canWriteLedger,
  exitSandboxMode,
  getStoredOrgId,
  getStoredRoleView,
  setStoredOrgId,
  setStoredRoleView,
} from "./workspace-mode";

export type WorkspaceTarget = {
  mode: WorkspaceMode;
  organizationId: string | null;
  userId: string | null;
  role?: AppRole | null;
};

type WorkspaceContextValue = {
  mode: WorkspaceMode;
  userId: string | null;
  email: string | null;
  memberships: OrganizationMembership[];
  activeOrg: OrganizationMembership | null;
  organizationId: string | null;
  role: AppRole | null;
  roleView: AppRole;
  setRoleView: (view: AppRole) => void;
  canWrite: boolean;
  canManage: boolean;
  isLoading: boolean;
  error: Error | null;
  switchOrganization: (orgId: string) => void;
  refreshOrganizations: () => Promise<void>;
  createOrganization: (name: string) => Promise<string>;
  signOut: () => Promise<void>;
  exitDemo: () => Promise<void>;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  mode,
  userId,
  email,
  children,
}: {
  mode: WorkspaceMode;
  userId: string | null;
  email: string | null;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(() =>
    mode === "authenticated" && userId ? getStoredOrgId(userId) : null,
  );
  const [storedRoleView, setStoredRoleViewState] = useState<AppRole | null>(() =>
    getStoredRoleView(),
  );

  useEffect(() => {
    if (mode === "authenticated" && userId) {
      setSelectedOrgId(getStoredOrgId(userId));
    } else {
      setSelectedOrgId(null);
    }
  }, [mode, userId]);

  const orgQuery = useQuery({
    queryKey: ["workspace-organizations", mode, userId],
    enabled: mode === "authenticated" && Boolean(userId),
    staleTime: 30_000,
    queryFn: async (): Promise<OrganizationMembership[]> => {
      if (!userId) return [];
      try {
        await supabase.rpc("accept_pending_invitations");
      } catch {
        // Non-fatal if RPC is unavailable
      }

      const { data, error } = await supabase
        .from("organization_members")
        .select("organization_id, role, organizations(id, name, owner_id, created_at)")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });

      if (error) throw error;

      const rows = (data ?? []) as unknown as Array<{
        organization_id: string;
        role: AppRole;
        organizations: {
          id: string;
          name: string;
          owner_id: string;
          created_at: string;
        } | null;
      }>;

      return rows
        .filter((r) => Boolean(r.organizations))
        .map((r) => ({
          organization_id: r.organization_id,
          role: r.role,
          organization: r.organizations!,
        }));
    },
  });

  const memberships = useMemo(
    () => (mode === "authenticated" ? (orgQuery.data ?? []) : []),
    [mode, orgQuery.data],
  );

  const activeOrg = useMemo(() => {
    if (mode !== "authenticated") return null;
    if (memberships.length === 0) return null;
    const match = selectedOrgId
      ? memberships.find((m) => m.organization_id === selectedOrgId)
      : undefined;
    return match ?? memberships[0] ?? null;
  }, [mode, memberships, selectedOrgId]);

  useEffect(() => {
    if (mode === "authenticated" && userId && activeOrg) {
      setStoredOrgId(userId, activeOrg.organization_id);
    }
  }, [mode, userId, activeOrg]);

  const switchOrganization = useCallback(
    (orgId: string) => {
      if (mode !== "authenticated" || !userId) return;
      setSelectedOrgId(orgId);
      setStoredOrgId(userId, orgId);
      void queryClient.invalidateQueries({ queryKey: ["cfo-snapshot"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
    [mode, userId, queryClient],
  );

  const refreshOrganizations = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["workspace-organizations", mode, userId] });
  }, [queryClient, mode, userId]);

  const createOrganization = useCallback(
    async (name: string): Promise<string> => {
      if (mode !== "authenticated" || !userId) {
        throw new Error("Sign in to create an organization.");
      }
      const { data, error } = await supabase.rpc("create_organization", {
        p_name: name.trim() || "My Business",
      });
      if (error) throw error;
      const orgId = String(data);
      setSelectedOrgId(orgId);
      setStoredOrgId(userId, orgId);
      await queryClient.invalidateQueries({ queryKey: ["workspace-organizations", mode, userId] });
      await queryClient.invalidateQueries({ queryKey: ["cfo-snapshot"] });
      return orgId;
    },
    [mode, userId, queryClient],
  );

  const signOut = useCallback(async () => {
    exitSandboxMode();
    await supabase.auth.signOut();
    queryClient.clear();
    await navigate({ to: "/login" });
  }, [queryClient, navigate]);

  const exitDemo = useCallback(async () => {
    exitSandboxMode();
    queryClient.clear();
    await navigate({ to: "/login" });
  }, [queryClient, navigate]);

  const organizationId = mode === "sandbox" ? "sandbox" : (activeOrg?.organization_id ?? null);
  const role: AppRole | null = mode === "sandbox" ? "owner" : (activeOrg?.role ?? null);
  const roleView: AppRole = storedRoleView ?? role ?? "owner";

  const setRoleView = useCallback((view: AppRole) => {
    setStoredRoleViewState(view);
    setStoredRoleView(view);
  }, []);

  const value: WorkspaceContextValue = {
    mode,
    userId,
    email,
    memberships,
    activeOrg,
    organizationId,
    role,
    roleView,
    setRoleView,
    canWrite: canWriteLedger(mode, role),
    canManage: canManageWorkspace(mode, role),
    isLoading: mode === "authenticated" ? orgQuery.isLoading : false,
    error: orgQuery.error instanceof Error ? orgQuery.error : null,
    switchOrganization,
    refreshOrganizations,
    createOrganization,
    signOut,
    exitDemo,
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within WorkspaceProvider");
  }
  return ctx;
}
