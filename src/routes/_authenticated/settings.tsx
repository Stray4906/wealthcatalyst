import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Mail, Shield, Trash2, UserPlus, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { GlassPanel } from "@/components/kpi";
import { Badge } from "@/components/ui/badge";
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
import {
  useInviteOrganizationMember,
  useOrganizationInvitations,
  useOrganizationMembers,
  useRemoveMember,
  useRevokeInvitation,
  useSnapshot,
  useUpdateMemberRole,
  useUpsertRow,
} from "@/lib/queries";
import { clearAllData } from "@/lib/seed";
import { BUSINESS_INDUSTRIES, type AppRole } from "@/lib/types";
import { useWorkspace } from "@/lib/workspace-context";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Workspace & Team — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Manage your business profile, reporting currency, and multi-role access for owners, accountants, and CAs.",
      },
      { property: "og:title", content: "Workspace & Team — Wealth Catalyst" },
      {
        property: "og:description",
        content: "Configure organization settings and role-based ledger access.",
      },
    ],
  }),
  component: SettingsPage,
});

const FISCAL_MONTHS = [
  { value: 1, label: "January (Calendar FY)" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April (India FY Apr–Mar)" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

const ROLE_LABELS: Record<AppRole, string> = {
  owner: "Owner",
  accountant: "Accountant",
  ca: "Chartered Accountant (CA)",
};

function SettingsPage() {
  const { data: snapshot } = useSnapshot();
  const { mode, organizationId, userId, role, canManage, activeOrg } = useWorkspace();
  const upsert = useUpsertRow("business_profiles");
  const queryClient = useQueryClient();

  const membersQuery = useOrganizationMembers(organizationId);
  const invitationsQuery = useOrganizationInvitations(organizationId);
  const inviteMutation = useInviteOrganizationMember(organizationId);
  const updateRoleMutation = useUpdateMemberRole(organizationId);
  const removeMemberMutation = useRemoveMember(organizationId);
  const revokeInviteMutation = useRevokeInvitation(organizationId);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<AppRole>("accountant");
  const [clearing, setClearing] = useState(false);

  const [form, setForm] = useState({
    name: "",
    industry: "Manufacturing",
    gstin: "",
    currency: "INR",
    fiscal_year_start: 4,
    opening_cash_balance: 0,
    address: "",
  });

  useEffect(() => {
    if (snapshot?.business) {
      setForm({
        name: snapshot.business.name ?? "",
        industry: snapshot.business.industry ?? "Manufacturing",
        gstin: snapshot.business.gstin ?? "",
        currency: snapshot.business.currency ?? "INR",
        fiscal_year_start: Number(snapshot.business.fiscal_year_start ?? 4),
        opening_cash_balance: Number(snapshot.business.opening_cash_balance ?? 0),
        address: snapshot.business.address ?? "",
      });
    }
  }, [snapshot?.business]);

  async function save() {
    try {
      const payload: Record<string, unknown> = {
        ...form,
        fiscal_year_start: Number(form.fiscal_year_start) || 4,
        opening_cash_balance: Number(form.opening_cash_balance) || 0,
      };
      if (snapshot?.business?.id) payload["id"] = snapshot.business.id;
      await upsert.mutateAsync(payload);
      toast.success("Business profile saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save profile");
    }
  }

  async function reset() {
    setClearing(true);
    try {
      await clearAllData({ mode, organizationId, userId, role });
      await queryClient.invalidateQueries();
      toast.success("All financial data cleared");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not clear data");
    } finally {
      setClearing(false);
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    const email = inviteEmail.trim();
    if (!email) {
      toast.error("Enter a collaborator email address");
      return;
    }
    try {
      const res = await inviteMutation.mutateAsync({ email, role: inviteRole });
      setInviteEmail("");
      toast.success(
        res.status === "added"
          ? `${res.email} added to workspace as ${ROLE_LABELS[res.role]}`
          : `Invitation recorded for ${res.email} (${ROLE_LABELS[res.role]}). They will join automatically upon signing up.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not invite member");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspace & business profile"
        description="Configure company settings and collaborate with your Accountant or Chartered Accountant."
      />

      <GlassPanel
        title="Company details"
        subtitle={
          canManage
            ? "Used across dashboards, reports and AI answers"
            : "Read-only view — only workspace owners can edit company settings"
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5 block text-xs">Business name</Label>
            <Input
              value={form.name}
              disabled={!canManage}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Industry</Label>
            <Select
              value={form.industry}
              disabled={!canManage}
              onValueChange={(industry) => setForm({ ...form, industry })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BUSINESS_INDUSTRIES.map((i) => (
                  <SelectItem key={i} value={i}>
                    {i}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">GSTIN</Label>
            <Input
              value={form.gstin}
              disabled={!canManage}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
            />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Reporting currency</Label>
            <Select
              value={form.currency}
              disabled={!canManage}
              onValueChange={(currency) => setForm({ ...form, currency })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["INR", "USD", "EUR", "GBP", "AED", "SGD"].map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Fiscal year start month</Label>
            <Select
              value={String(form.fiscal_year_start)}
              disabled={!canManage}
              onValueChange={(value) => setForm({ ...form, fiscal_year_start: Number(value) || 4 })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FISCAL_MONTHS.map((m) => (
                  <SelectItem key={m.value} value={String(m.value)}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Opening cash balance ({form.currency})</Label>
            <Input
              type="number"
              value={form.opening_cash_balance}
              disabled={!canManage}
              onChange={(e) =>
                setForm({
                  ...form,
                  opening_cash_balance: e.target.value === "" ? 0 : Number(e.target.value),
                })
              }
              placeholder="0"
            />
          </div>
          <div className="sm:col-span-2">
            <Label className="mb-1.5 block text-xs">Address</Label>
            <Input
              value={form.address}
              disabled={!canManage}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
        </div>
        {canManage && (
          <Button className="mt-5" onClick={save} disabled={upsert.isPending}>
            {upsert.isPending ? "Saving…" : "Save profile"}
          </Button>
        )}
      </GlassPanel>

      {mode === "authenticated" && activeOrg && (
        <GlassPanel
          title="Team & multi-role access"
          subtitle={`Shared workspace "${activeOrg.organization.name}" · enforced via Supabase RLS`}
          action={
            <Badge variant="outline" className="gap-1.5">
              <Shield className="size-3 text-primary" />
              {ROLE_LABELS[activeOrg.role]}
            </Badge>
          }
        >
          {canManage && (
            <form
              onSubmit={handleInvite}
              className="mb-5 flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/30 p-4 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <Label htmlFor="invite-email" className="mb-1.5 block text-xs">
                  Invite Accountant or CA by email
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="invite-email"
                    type="email"
                    placeholder="ca@firm.in"
                    className="pl-9"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="w-full sm:w-52">
                <Label className="mb-1.5 block text-xs">Workspace role</Label>
                <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as AppRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="accountant">Accountant (Read + Write)</SelectItem>
                    <SelectItem value="ca">CA (Read-only Audit)</SelectItem>
                    <SelectItem value="owner">Co-Owner (Full Admin)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button type="submit" className="gap-2" disabled={inviteMutation.isPending}>
                <UserPlus className="size-4" />
                {inviteMutation.isPending ? "Inviting…" : "Grant Access"}
              </Button>
            </form>
          )}

          <div className="space-y-2.5">
            {(membersQuery.data ?? []).map((member) => {
              const isSelf = member.user_id === userId;
              return (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/60 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      {member.full_name || member.email || member.user_id}
                      {isSelf && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          (You)
                        </span>
                      )}
                    </p>
                    {member.email && (
                      <p className="text-xs text-muted-foreground">{member.email}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {canManage && !isSelf ? (
                      <>
                        <Select
                          value={member.role}
                          onValueChange={(nextRole) =>
                            void updateRoleMutation
                              .mutateAsync({ memberId: member.id, role: nextRole as AppRole })
                              .then(() => toast.success("Role updated"))
                              .catch((err) =>
                                toast.error(
                                  err instanceof Error ? err.message : "Could not update role",
                                ),
                              )
                          }
                        >
                          <SelectTrigger className="h-8 w-44 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="owner">Owner</SelectItem>
                            <SelectItem value="accountant">Accountant</SelectItem>
                            <SelectItem value="ca">CA (Audit)</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive"
                          onClick={() =>
                            void removeMemberMutation
                              .mutateAsync(member.id)
                              .then(() => toast.success("Member removed"))
                              .catch((err) =>
                                toast.error(
                                  err instanceof Error ? err.message : "Could not remove member",
                                ),
                              )
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    ) : (
                      <Badge variant="secondary">{ROLE_LABELS[member.role]}</Badge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {canManage && (invitationsQuery.data ?? []).length > 0 && (
            <div className="mt-5 space-y-2 border-t border-border/70 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Pending Invitations
              </p>
              {(invitationsQuery.data ?? []).map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-medium text-foreground">{inv.email}</span>
                    <span className="ml-2 text-muted-foreground">· {ROLE_LABELS[inv.role]}</span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={() =>
                      void revokeInviteMutation
                        .mutateAsync(inv.id)
                        .then(() => toast.success("Invitation revoked"))
                    }
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>
      )}

      {canManage && (
        <GlassPanel title="Danger zone" subtitle="Remove all financial records from this workspace">
          <Button variant="destructive" className="gap-2" onClick={reset} disabled={clearing}>
            <Trash2 className="size-4" /> {clearing ? "Clearing…" : "Clear all financial data"}
          </Button>
        </GlassPanel>
      )}
    </div>
  );
}
