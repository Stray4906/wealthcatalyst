import type { AppRole, WorkspaceMode } from "./types";

const SANDBOX_MODE_KEY = "wc.sandbox_mode";
const ACTIVE_ORG_PREFIX = "wc.active_org.";
const ROLE_VIEW_KEY = "wc.role_view";

export function isSandboxMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SANDBOX_MODE_KEY) === "true";
  } catch {
    return false;
  }
}

export function enterSandboxMode(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SANDBOX_MODE_KEY, "true");
}

export function exitSandboxMode(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SANDBOX_MODE_KEY);
}

export function getStoredOrgId(userId: string): string | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    return window.localStorage.getItem(`${ACTIVE_ORG_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function setStoredOrgId(userId: string, orgId: string | null): void {
  if (typeof window === "undefined" || !userId) return;
  const key = `${ACTIVE_ORG_PREFIX}${userId}`;
  if (orgId) {
    window.localStorage.setItem(key, orgId);
  } else {
    window.localStorage.removeItem(key);
  }
}

export function getStoredRoleView(): AppRole | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ROLE_VIEW_KEY);
    if (raw === "owner" || raw === "accountant" || raw === "ca") return raw;
    return null;
  } catch {
    return null;
  }
}

export function setStoredRoleView(roleView: AppRole): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ROLE_VIEW_KEY, roleView);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function canWriteLedger(mode: WorkspaceMode, role: AppRole | null): boolean {
  if (mode === "sandbox") return true;
  return role === "owner" || role === "accountant";
}

export function canManageWorkspace(mode: WorkspaceMode, role: AppRole | null): boolean {
  if (mode === "sandbox") return true;
  return role === "owner";
}

export function sanitizeRedirectPath(raw: unknown, fallback = "/dashboard"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  return trimmed;
}
