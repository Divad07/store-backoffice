"use client";

import { KeyRound, MoreHorizontal, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader, Skeleton } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import type { StaffRole } from "@/lib/permissions";
import { formatDateTime } from "@/lib/utils";

interface RoleOption { value: StaffRole; label: string }

interface Staff {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  roleLabel: string;
  status: "INVITED" | "ACTIVE" | "DISABLED";
  twoFactorEnabled: boolean;
  twoFactorMethod: "totp" | "email" | "sms" | null;
  lastSignInAt: string | null;
  activeSessions: number;
}

const STATUS: Record<Staff["status"], { label: string; tone: "good" | "warn" | "neutral" }> = {
  ACTIVE: { label: "Active", tone: "good" },
  INVITED: { label: "Invited", tone: "warn" },
  DISABLED: { label: "Disabled", tone: "neutral" },
};

export default function StaffPage() {
  const { me } = useSession();
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [inviting, setInviting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const toast = useToast();

  const load = useCallback(
    () =>
      Promise.all([api<Staff[]>("/staff"), api<{ roles: { role: StaffRole; label: string }[] }>("/roles")])
        .then(([s, r]) => { setStaff(s); setRoles(r.roles.map((x) => ({ value: x.role, label: x.label }))); })
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    if (me.permissions.settings === "edit") void load();
  }, [load, me.permissions.settings]);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  async function act(fn: () => Promise<unknown>, success: string) {
    setError(null);
    try {
      await fn();
      toast(success);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
    }
  }

  async function disable(s: Staff) {
    if (!(await confirm({ title: `Disable ${s.name}?`, text: "They are signed out everywhere and can't sign in until you enable the account again. Their history stays in the audit log.", confirm: "Disable account", danger: true }))) return;
    await act(() => api(`/staff/${s.id}/disable`, { method: "POST" }), `${s.name} is disabled and signed out everywhere.`);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Staff"
        description="Who can sign in, and what their role lets them do."
        actions={
          <>
            <Button variant="secondary" asChild><Link href="/settings/roles"><KeyRound aria-hidden />Roles and permissions</Link></Button>
            <Button onClick={() => setInviting(true)}><UserPlus aria-hidden />Invite staff</Button>
          </>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}
      {inviting && (
        <InviteForm
          roles={roles}
          onClose={() => setInviting(false)}
          onInvited={(email) => { setInviting(false); toast(`Invite sent to ${email}. The link works for 72 hours.`); void load(); }}
        />
      )}

      <section className="page-bleed border-y border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="border-b border-line-soft bg-canvas text-left text-xs text-muted">
            <tr>
              <th scope="col" className="h-9 pl-[var(--page-x)] pr-3 font-medium">Name</th>
              <th scope="col" className="px-3 font-medium">Role</th>
              <th scope="col" className="px-3 font-medium max-sm:hidden">Status</th>
              <th scope="col" className="whitespace-nowrap px-3 font-medium max-lg:hidden">Two-step sign-in</th>
              <th scope="col" className="px-3 font-medium max-md:hidden">Last sign-in</th>
              <th scope="col" className="px-3 text-right font-medium max-lg:hidden">Sessions</th>
              <th scope="col" className="w-12 pr-[var(--page-x)]"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {staff === null && !error && Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={7} className="page-x py-4"><Skeleton className="h-5" /></td></tr>)}
            {staff?.map((s) => {
              const isMe = s.id === me.user.id;
              return (
                <tr key={s.id} className="hover:bg-canvas">
                  <td className="w-full max-w-0 py-2.5 pl-[var(--page-x)] pr-3">
                    <span className="block truncate"><span className="font-medium">{s.name}</span>{isMe && <span className="text-muted"> (you)</span>}</span>
                    <span className="block truncate text-note text-muted">{s.email}</span>
                    <Badge dot tone={STATUS[s.status].tone} className="mt-1 sm:hidden">{STATUS[s.status].label}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <label className="sr-only" htmlFor={`role-${s.id}`}>Role for {s.name}</label>
                    <Select
                      id={`role-${s.id}`}
                      value={s.role}
                      disabled={isMe || s.status === "DISABLED"}
                      className="h-8 w-[150px] sm:w-[176px]"
                      onChange={(e) => void act(() => api(`/staff/${s.id}`, { method: "PATCH", json: { role: e.target.value } }), `${s.name} is now ${roles.find((r) => r.value === e.target.value)?.label ?? "in a new role"}.`)}
                    >
                      {roles.length === 0 && <option value={s.role}>{s.roleLabel}</option>}
                      {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </Select>
                  </td>
                  <td className="px-3 py-2.5 max-sm:hidden"><Badge dot tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge></td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-ink-soft max-lg:hidden">{!s.twoFactorEnabled ? "Not set up" : s.twoFactorMethod === "email" ? "Email code" : s.twoFactorMethod === "sms" ? "Text message" : "Authenticator app"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-ink-soft max-md:hidden">{s.lastSignInAt ? formatDateTime(s.lastSignInAt) : "Never"}</td>
                  <td className="px-3 py-2.5 text-right text-ink-soft max-lg:hidden">{s.activeSessions}</td>
                  <td className="py-2.5 pr-[var(--page-x)] text-right">
                    <Menu className="w-56" trigger={<Button variant="ghost" size="icon" aria-label={`Actions for ${s.name}`}><MoreHorizontal aria-hidden /></Button>}>
                          {s.status === "INVITED" && (
                            <MenuItem onSelect={() => act(() => api(`/staff/${s.id}/resend-invite`, { method: "POST" }), `Invite sent again to ${s.email}.`)}>Send invite again</MenuItem>
                          )}
                          <MenuItem disabled={s.activeSessions === 0} onSelect={() => act(() => api(`/staff/${s.id}/sessions`, { method: "DELETE" }), `${s.name} is signed out on every device.`)}>End all sessions</MenuItem>
                          {s.status === "DISABLED" ? (
                            <MenuItem onSelect={() => act(() => api(`/staff/${s.id}/enable`, { method: "POST" }), `${s.name} can sign in again.`)}>Enable account</MenuItem>
                          ) : (
                            <MenuItem danger disabled={isMe} onSelect={() => void disable(s)}>Disable account</MenuItem>
                          )}
                    </Menu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <p className="text-note text-muted">Disabling an account signs that person out immediately. Their history stays in the audit log.</p>
    </div>
  );
}

function InviteForm({ roles, onClose, onInvited }: { roles: RoleOption[]; onClose: () => void; onInvited: (email: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("SUPPORT_AGENT");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/staff/invite", { method: "POST", json: { name, email, role } });
      onInvited(email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The invite couldn't be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Invite a staff member"
      description="They get an email to choose a password, then set up two-step sign-in."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="invite-form" loading={busy} disabled={!name || !email.includes("@")}>Send invite</Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Name" htmlFor="invite-name" required><Input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email" htmlFor="invite-email" required><Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Role" htmlFor="invite-role" hint="You can change it later.">
          <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
            {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </Select>
        </Field>
      </form>
    </Dialog>
  );
}
