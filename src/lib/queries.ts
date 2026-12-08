import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { daysBetween, todayISO } from "./format";
import { localDb, type Row } from "./local-db";
import type {
  AppRole,
  BusinessProfile,
  Customer,
  Expense,
  Income,
  InventoryItem,
  Invoice,
  NotificationRow,
  OrganizationInvitation,
  OrganizationMemberDetail,
  Snapshot,
  Supplier,
  WorkspaceMode,
} from "./types";
import { useWorkspace, type WorkspaceTarget } from "./workspace-context";
import { canManageWorkspace, canWriteLedger } from "./workspace-mode";

export type TableName =
  | "incomes"
  | "expenses"
  | "invoices"
  | "customers"
  | "suppliers"
  | "inventory_items"
  | "notifications"
  | "business_profiles";

export function snapshotKey(mode: WorkspaceMode, organizationId: string | null) {
  return ["cfo-snapshot", mode, organizationId ?? "none"] as const;
}

export function notificationsKey(mode: WorkspaceMode, organizationId: string | null) {
  return ["notifications", mode, organizationId ?? "none"] as const;
}

export function membersKey(organizationId: string | null) {
  return ["organization-members", organizationId ?? "none"] as const;
}

export function invitationsKey(organizationId: string | null) {
  return ["organization-invitations", organizationId ?? "none"] as const;
}

const EMPTY_SNAPSHOT: Snapshot = {
  incomes: [],
  expenses: [],
  invoices: [],
  customers: [],
  suppliers: [],
  inventory: [],
  business: null,
};

function stripProtectedFields(row: Row): Row {
  const copy: Row = { ...row };
  delete copy["id"];
  delete copy["organization_id"];
  delete copy["created_at"];
  delete copy["updated_at"];
  return copy;
}

// Dynamic table helper so Supabase client mutations stay type-checked cleanly without `any`
type UntypedSupabaseQuery = {
  select: (columns?: string) => UntypedSupabaseQuery;
  insert: (values: Row | Row[]) => UntypedSupabaseQuery;
  upsert: (values: Row | Row[], options?: { onConflict?: string }) => UntypedSupabaseQuery;
  update: (values: Row) => UntypedSupabaseQuery;
  delete: () => UntypedSupabaseQuery;
  eq: (column: string, value: unknown) => UntypedSupabaseQuery;
  order: (column: string, options?: { ascending?: boolean }) => UntypedSupabaseQuery;
  maybeSingle: () => Promise<{ data: Row | null; error: Error | null }>;
  single: () => Promise<{ data: Row | null; error: Error | null }>;
} & PromiseLike<{ data: Row[] | null; error: Error | null }>;

function supabaseTable(table: TableName): UntypedSupabaseQuery {
  return supabase.from(
    table as keyof Database["public"]["Tables"],
  ) as unknown as UntypedSupabaseQuery;
}

export async function fetchSnapshot(target: WorkspaceTarget): Promise<Snapshot> {
  if (target.mode === "sandbox") {
    const [incomes, expenses, invoices, customers, suppliers, inventory, business] =
      await Promise.all([
        localDb.from("incomes").select("*").order("date", { ascending: false }),
        localDb.from("expenses").select("*").order("date", { ascending: false }),
        localDb.from("invoices").select("*").order("due_date", { ascending: true }),
        localDb.from("customers").select("*").order("name"),
        localDb.from("suppliers").select("*").order("name"),
        localDb.from("inventory_items").select("*").order("name"),
        localDb.from("business_profiles").select("*").maybeSingle(),
      ]);

    return {
      incomes: (incomes.data ?? []) as unknown as Income[],
      expenses: (expenses.data ?? []) as unknown as Expense[],
      invoices: (invoices.data ?? []) as unknown as Invoice[],
      customers: (customers.data ?? []) as unknown as Customer[],
      suppliers: (suppliers.data ?? []) as unknown as Supplier[],
      inventory: (inventory.data ?? []) as unknown as InventoryItem[],
      business: (business.data ?? null) as unknown as BusinessProfile | null,
    };
  }

  const orgId = target.organizationId;
  if (!orgId) return EMPTY_SNAPSHOT;

  const [incomes, expenses, invoices, customers, suppliers, inventory, business] =
    await Promise.all([
      supabase
        .from("incomes")
        .select("*")
        .eq("organization_id", orgId)
        .order("date", { ascending: false }),
      supabase
        .from("expenses")
        .select("*")
        .eq("organization_id", orgId)
        .order("date", { ascending: false }),
      supabase
        .from("invoices")
        .select("*")
        .eq("organization_id", orgId)
        .order("due_date", { ascending: true }),
      supabase.from("customers").select("*").eq("organization_id", orgId).order("name"),
      supabase.from("suppliers").select("*").eq("organization_id", orgId).order("name"),
      supabase.from("inventory_items").select("*").eq("organization_id", orgId).order("name"),
      supabase.from("business_profiles").select("*").eq("organization_id", orgId).maybeSingle(),
    ]);

  const errors = [incomes, expenses, invoices, customers, suppliers, inventory, business]
    .map((r) => r.error)
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  if (errors[0]) throw errors[0];

  return {
    incomes: (incomes.data ?? []) as unknown as Income[],
    expenses: (expenses.data ?? []) as unknown as Expense[],
    invoices: (invoices.data ?? []) as unknown as Invoice[],
    customers: (customers.data ?? []) as unknown as Customer[],
    suppliers: (suppliers.data ?? []) as unknown as Supplier[],
    inventory: (inventory.data ?? []) as unknown as InventoryItem[],
    business: (business.data ?? null) as unknown as BusinessProfile | null,
  };
}

export function useSnapshot() {
  const { mode, organizationId, userId, role } = useWorkspace();
  return useQuery({
    queryKey: snapshotKey(mode, organizationId),
    enabled: mode === "sandbox" || Boolean(organizationId),
    queryFn: () => fetchSnapshot({ mode, organizationId, userId, role }),
    staleTime: 15_000,
  });
}

export function useNotifications() {
  const { mode, organizationId } = useWorkspace();
  return useQuery({
    queryKey: notificationsKey(mode, organizationId),
    enabled: mode === "sandbox" || Boolean(organizationId),
    queryFn: async () => {
      if (mode === "sandbox") {
        const { data } = await localDb
          .from("notifications")
          .select("*")
          .order("created_at", { ascending: false });
        return (data ?? []) as unknown as NotificationRow[];
      }

      if (!organizationId) return [];
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as NotificationRow[];
    },
  });
}

const AUTO_INVOICE_NOTE_PREFIX = "Settled invoice ";

async function upsertInvoiceWithSettlement(row: Row, target: WorkspaceTarget) {
  const isSandbox = target.mode === "sandbox";
  const orgId = target.organizationId;
  const userId = target.userId;

  const id = typeof row["id"] === "string" && row["id"] ? row["id"] : null;
  let existing: Row | null = null;
  if (id) {
    const res = isSandbox
      ? await localDb.from("invoices").select("*").eq("id", id).maybeSingle()
      : await supabase
          .from("invoices")
          .select("*")
          .eq("id", id)
          .eq("organization_id", orgId!)
          .maybeSingle();
    if (res.error) throw res.error;
    existing = (res.data as Row | null) ?? null;
  }

  const prevStatus = existing ? String(existing["status"] ?? "") : "";
  const nextStatus = String(row["status"] ?? (existing ? existing["status"] : "sent") ?? "sent");
  const payload: Row = stripProtectedFields(row);

  if (nextStatus === "paid" && !payload["paid_date"]) {
    payload["paid_date"] = existing?.["paid_date"] || todayISO();
  } else if (nextStatus !== "paid" && prevStatus === "paid") {
    payload["paid_date"] = null;
  }

  const result = isSandbox
    ? id
      ? await localDb.from("invoices").update(payload).eq("id", id).select()
      : await localDb.from("invoices").insert(payload).select()
    : id
      ? await supabaseTable("invoices")
          .update(payload)
          .eq("id", id)
          .eq("organization_id", orgId!)
          .select()
      : await supabaseTable("invoices")
          .insert({
            ...payload,
            organization_id: orgId!,
            ...(userId ? { user_id: userId } : {}),
          })
          .select();

  if (result.error) throw result.error;

  const savedRows = Array.isArray(result.data) ? (result.data as Row[]) : [];
  const saved = savedRows[0] ?? { ...existing, ...payload, id: id ?? "" };
  const savedId = String(saved["id"] ?? id ?? "");
  if (!savedId) return;

  const incomeRes = isSandbox
    ? await localDb.from("incomes").select("*")
    : await supabase.from("incomes").select("*").eq("organization_id", orgId!);
  if (incomeRes.error) throw incomeRes.error;

  const allIncomes = (Array.isArray(incomeRes.data) ? incomeRes.data : []) as unknown as Income[];
  const linked = allIncomes.find((inc) => inc.invoice_id === savedId);

  if (nextStatus === "paid") {
    const paidDate = String(saved["paid_date"] ?? todayISO());
    const baseAmount = Number(saved["amount"] ?? 0);
    const totalAmount = baseAmount + Number(saved["tax_amount"] ?? 0);
    const customerId = (saved["customer_id"] as string | null | undefined) ?? null;
    const invoiceNumber = String(saved["invoice_number"] ?? "").trim();

    if (linked) {
      const updatePatch = {
        date: paidDate,
        amount: baseAmount,
        customer_id: customerId,
      };
      const upd = isSandbox
        ? await localDb.from("incomes").update(updatePatch).eq("id", linked.id)
        : await supabase
            .from("incomes")
            .update(updatePatch)
            .eq("id", linked.id)
            .eq("organization_id", orgId!);
      if (upd.error) throw upd.error;
      return;
    }

    // Do not auto-insert if the invoice was already paid (e.g., editing seeded paid invoices)
    if (prevStatus === "paid") return;

    // Link an already-recorded matching unlinked income instead of double-counting revenue
    const matchingExisting = allIncomes.find(
      (inc) =>
        !inc.invoice_id &&
        (Number(inc.amount) === baseAmount || Number(inc.amount) === totalAmount) &&
        (inc.customer_id ?? null) === customerId &&
        Math.abs(daysBetween(inc.date, paidDate)) <= 3,
    );

    if (matchingExisting) {
      const linkRes = isSandbox
        ? await localDb
            .from("incomes")
            .update({ invoice_id: savedId })
            .eq("id", matchingExisting.id)
        : await supabase
            .from("incomes")
            .update({ invoice_id: savedId })
            .eq("id", matchingExisting.id)
            .eq("organization_id", orgId!);
      if (linkRes.error) throw linkRes.error;
      return;
    }

    if (baseAmount > 0) {
      const insertIncome: Row = {
        date: paidDate,
        amount: baseAmount,
        source: invoiceNumber ? `Invoice ${invoiceNumber}` : "Invoice payment",
        category: "Service Revenue",
        customer_id: customerId,
        invoice_id: savedId,
        notes: `${AUTO_INVOICE_NOTE_PREFIX}${invoiceNumber || savedId}`,
      };
      const ins = isSandbox
        ? await localDb.from("incomes").insert(insertIncome)
        : await supabaseTable("incomes").insert({
            ...insertIncome,
            organization_id: orgId!,
            ...(userId ? { user_id: userId } : {}),
          });
      if (ins.error) throw ins.error;
    }
  } else if (prevStatus === "paid" && linked) {
    if (linked.notes?.startsWith(AUTO_INVOICE_NOTE_PREFIX)) {
      const del = isSandbox
        ? await localDb.from("incomes").delete().eq("id", linked.id)
        : await supabase.from("incomes").delete().eq("id", linked.id).eq("organization_id", orgId!);
      if (del.error) throw del.error;
    } else {
      const unl = isSandbox
        ? await localDb.from("incomes").update({ invoice_id: null }).eq("id", linked.id)
        : await supabase
            .from("incomes")
            .update({ invoice_id: null })
            .eq("id", linked.id)
            .eq("organization_id", orgId!);
      if (unl.error) throw unl.error;
    }
  }
}

export function useUpsertRow(table: TableName) {
  const qc = useQueryClient();
  const { mode, organizationId, userId, role } = useWorkspace();

  return useMutation({
    mutationFn: async (row: Row) => {
      if (mode === "authenticated") {
        if (!organizationId || !userId) {
          throw new Error("No active workspace selected.");
        }
        if (table === "business_profiles" && !canManageWorkspace(mode, role)) {
          throw new Error("Only workspace owners can update business profile settings.");
        }
        if (!canWriteLedger(mode, role)) {
          throw new Error("Read-only access: CA members cannot modify ledger records.");
        }
      }

      if (table === "invoices") {
        await upsertInvoiceWithSettlement(row, { mode, organizationId, userId, role });
        return;
      }

      const id = typeof row["id"] === "string" && row["id"] ? row["id"] : null;
      const clean = stripProtectedFields(row);

      if (mode === "sandbox") {
        const { error } = id
          ? await localDb.from(table).update(clean).eq("id", id)
          : await localDb.from(table).insert(clean);
        if (error) throw error;
        return;
      }

      if (table === "business_profiles" && !id) {
        const { error } = await supabaseTable("business_profiles").upsert(
          {
            ...clean,
            organization_id: organizationId!,
            user_id: userId!,
          },
          { onConflict: "organization_id" },
        );
        if (error) throw error;
        return;
      }

      const { error } = id
        ? await supabaseTable(table)
            .update(clean)
            .eq("id", id)
            .eq("organization_id", organizationId!)
        : await supabaseTable(table).insert({
            ...clean,
            organization_id: organizationId!,
            user_id: userId!,
          });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: snapshotKey(mode, organizationId) });
      void qc.invalidateQueries({ queryKey: notificationsKey(mode, organizationId) });
    },
  });
}

export function useDeleteRow(table: TableName) {
  const qc = useQueryClient();
  const { mode, organizationId, role } = useWorkspace();

  return useMutation({
    mutationFn: async (id: string) => {
      if (mode === "authenticated") {
        if (!organizationId) throw new Error("No active workspace selected.");
        if (table === "business_profiles" && !canManageWorkspace(mode, role)) {
          throw new Error("Only workspace owners can delete business profiles.");
        }
        if (!canWriteLedger(mode, role)) {
          throw new Error("Read-only access: CA members cannot delete ledger records.");
        }
      }

      if (table === "invoices") {
        if (mode === "sandbox") {
          const { data: incomeRows } = await localDb.from("incomes").select("*");
          const allIncomes = (Array.isArray(incomeRows) ? incomeRows : []) as unknown as Income[];
          const linked = allIncomes.find((inc) => inc.invoice_id === id);
          if (linked?.notes?.startsWith(AUTO_INVOICE_NOTE_PREFIX)) {
            await localDb.from("incomes").delete().eq("id", linked.id);
          }
        } else {
          const { data: linkedRows, error: linkErr } = await supabase
            .from("incomes")
            .select("id, notes")
            .eq("organization_id", organizationId!)
            .eq("invoice_id", id);
          if (linkErr) throw linkErr;
          for (const linked of linkedRows ?? []) {
            if (linked.notes?.startsWith(AUTO_INVOICE_NOTE_PREFIX)) {
              const { error: delIncErr } = await supabase
                .from("incomes")
                .delete()
                .eq("id", linked.id)
                .eq("organization_id", organizationId!);
              if (delIncErr) throw delIncErr;
            }
          }
        }
      }

      if (mode === "sandbox") {
        const { error } = await localDb.from(table).delete().eq("id", id);
        if (error) throw error;
        return;
      }

      const { error } = await supabaseTable(table)
        .delete()
        .eq("id", id)
        .eq("organization_id", organizationId!);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: snapshotKey(mode, organizationId) });
      void qc.invalidateQueries({ queryKey: notificationsKey(mode, organizationId) });
    },
  });
}

export function useOrganizationMembers(organizationId: string | null) {
  const { mode } = useWorkspace();
  return useQuery({
    queryKey: membersKey(organizationId),
    enabled: mode === "authenticated" && Boolean(organizationId),
    queryFn: async (): Promise<OrganizationMemberDetail[]> => {
      if (!organizationId) return [];
      const { data: members, error } = await supabase
        .from("organization_members")
        .select("id, organization_id, user_id, role, created_at")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: true });
      if (error) throw error;

      const rows = members ?? [];
      const userIds = rows.map((m) => m.user_id);
      const profileMap = new Map<string, { full_name: string | null; email: string | null }>();

      if (userIds.length > 0) {
        const { data: profiles, error: profErr } = await supabase
          .from("profiles")
          .select("user_id, full_name, email")
          .in("user_id", userIds);
        if (!profErr && profiles) {
          for (const p of profiles) {
            profileMap.set(p.user_id, { full_name: p.full_name, email: p.email });
          }
        }
      }

      return rows.map((m) => {
        const profile = profileMap.get(m.user_id);
        return {
          id: m.id,
          organization_id: m.organization_id,
          user_id: m.user_id,
          role: m.role,
          created_at: m.created_at,
          full_name: profile?.full_name ?? null,
          email: profile?.email ?? null,
        };
      });
    },
  });
}

export function useOrganizationInvitations(organizationId: string | null) {
  const { mode, role } = useWorkspace();
  return useQuery({
    queryKey: invitationsKey(organizationId),
    enabled: mode === "authenticated" && Boolean(organizationId) && role === "owner",
    queryFn: async (): Promise<OrganizationInvitation[]> => {
      if (!organizationId) return [];
      const { data, error } = await supabase
        .from("organization_invitations")
        .select("id, organization_id, email, role, accepted_at, created_at")
        .eq("organization_id", organizationId)
        .is("accepted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as OrganizationInvitation[];
    },
  });
}

export function useInviteOrganizationMember(organizationId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ email, role }: { email: string; role: AppRole }) => {
      if (!organizationId) throw new Error("No active workspace selected.");
      const { data, error } = await supabase.rpc("invite_organization_member", {
        p_org_id: organizationId,
        p_email: email.trim(),
        p_role: role,
      });
      if (error) throw error;
      return data as { status: "added" | "invited"; email: string; role: AppRole };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: membersKey(organizationId) });
      void qc.invalidateQueries({ queryKey: invitationsKey(organizationId) });
    },
  });
}

export function useUpdateMemberRole(organizationId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, role }: { memberId: string; role: AppRole }) => {
      if (!organizationId) throw new Error("No active workspace selected.");
      const { error } = await supabase
        .from("organization_members")
        .update({ role })
        .eq("id", memberId)
        .eq("organization_id", organizationId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: membersKey(organizationId) });
    },
  });
}

export function useRemoveMember(organizationId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (memberId: string) => {
      if (!organizationId) throw new Error("No active workspace selected.");
      const { error } = await supabase
        .from("organization_members")
        .delete()
        .eq("id", memberId)
        .eq("organization_id", organizationId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: membersKey(organizationId) });
    },
  });
}

export function useRevokeInvitation(organizationId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (invitationId: string) => {
      if (!organizationId) throw new Error("No active workspace selected.");
      const { error } = await supabase
        .from("organization_invitations")
        .delete()
        .eq("id", invitationId)
        .eq("organization_id", organizationId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: invitationsKey(organizationId) });
    },
  });
}
