"use client";

import { KeyRound, MoreHorizontal, UserPlus, X } from "lucide-react";
import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { BackLink } from "@/components/ui/back-link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Badge, Panel } from "@/components/ui/panel";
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
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = useCallback(
    () =>
      Promise.all([api<Staff[]>("/staff"), api<{ roles: { role: StaffRole; label: string }[] }>("/roles")])
        .then(([s, r]) => { setStaff(s); setRoles(r.roles.map((x) => ({ value: x.role, label: x.label }))); })
        .catch((e: Error) => setNotice({ tone: "error", text: e.message })),
    [],
  );
  useEffect(() => {
    if (me.permissions.settings === "edit") void load();
  }, [load, me.permissions.settings]);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  async function act(fn: () => Promise<unknown>, success: string) {
    setNotice(null);
    try {
      await fn();
      setNotice({ tone: "success", text: success });
      await load();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof ApiError ? e.message : "Something went wrong. Try again." });
    }
  }

  return (
    <div className="mx-auto max-w-[1080px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <BackLink href="/settings">Back to Settings</BackLink>
          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Staff</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" asChild><Link href="/settings/roles"><KeyRound aria-hidden />Roles and permissions</Link></Button>
          <Button onClick={() => setInviting(true)}><UserPlus aria-hidden />Invite staff</Button>
        </div>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {inviting && (
        <InviteForm
          roles={roles}
          onClose={() => setInviting(false)}
          onInvited={(email) => { setInviting(false); setNotice({ tone: "success", text: `Invite sent to ${email}. The link works for 72 hours.` }); void load(); }}
        />
      )}

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th className="px-5 py-3 font-medium">Name</th>
              <th className="px-3 py-3 font-medium">Role</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 font-medium">Two-step</th>
              <th className="px-3 py-3 font-medium">Last sign-in</th>
              <th className="px-3 py-3 font-medium">Sessions</th>
              <th className="w-12 px-5 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {staff === null && <tr><td colSpan={7} className="px-5 py-6 text-muted">Loading staff…</td></tr>}
            {staff?.map((s) => {
              const isMe = s.id === me.user.id;
              return (
                <tr key={s.id} className="border-t border-line-soft">
                  <td className="px-5 py-3">
                    <span className="font-semibold">{s.name}</span>{isMe && <span className="text-muted"> (you)</span>}
                    <span className="block text-[13px] text-muted">{s.email}</span>
                  </td>
                  <td className="px-3 py-3">
                    <label className="sr-only" htmlFor={`role-${s.id}`}>Role for {s.name}</label>
                    <Select
                      id={`role-${s.id}`}
                      value={s.role}
                      disabled={isMe || s.status === "DISABLED"}
                      className="h-8 w-[170px] text-sm"
                      onChange={(e) => void act(() => api(`/staff/${s.id}`, { method: "PATCH", json: { role: e.target.value } }), `${s.name} is now ${roles.find((r) => r.value === e.target.value)?.label ?? "in a new role"}.`)}
                    >
                      {roles.length === 0 && <option value={s.role}>{s.roleLabel}</option>}
                      {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </Select>
                  </td>
                  <td className="px-3 py-3"><Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge></td>
                  <td className="px-3 py-3 text-ink-soft">{!s.twoFactorEnabled ? "Not set up" : s.twoFactorMethod === "email" ? "Email code" : s.twoFactorMethod === "sms" ? "Text message" : "Authenticator app"}</td>
                  <td className="px-3 py-3 text-ink-soft">{s.lastSignInAt ? formatDateTime(s.lastSignInAt) : "Never"}</td>
                  <td className="px-3 py-3 text-ink-soft">{s.activeSessions}</td>
                  <td className="px-5 py-3 text-right">
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <Button variant="ghost" size="icon" aria-label={`Actions for ${s.name}`}><MoreHorizontal /></Button>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content align="end" sideOffset={4} className="z-50 w-56 rounded-[var(--radius-panel)] border border-line bg-surface p-1.5 text-sm shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]">
                          {s.status === "INVITED" && (
                            <MenuItem onSelect={() => act(() => api(`/staff/${s.id}/resend-invite`, { method: "POST" }), `Invite sent again to ${s.email}.`)}>Send invite again</MenuItem>
                          )}
                          <MenuItem disabled={s.activeSessions === 0} onSelect={() => act(() => api(`/staff/${s.id}/sessions`, { method: "DELETE" }), `${s.name} is signed out on every device.`)}>End all sessions</MenuItem>
                          {s.status === "DISABLED" ? (
                            <MenuItem onSelect={() => act(() => api(`/staff/${s.id}/enable`, { method: "POST" }), `${s.name} can sign in again.`)}>Enable account</MenuItem>
                          ) : (
                            <MenuItem danger disabled={isMe} onSelect={() => act(() => api(`/staff/${s.id}/disable`, { method: "POST" }), `${s.name} is disabled and signed out everywhere.`)}>Disable account</MenuItem>
                          )}
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
      <p className="text-[13px] text-muted">Disabling an account signs that person out immediately. Their history stays in the audit log.</p>
    </div>
  );
}

function MenuItem({ children, onSelect, danger, disabled }: { children: React.ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={`cursor-pointer rounded px-2.5 py-2 outline-none data-[disabled]:cursor-default data-[disabled]:opacity-45 ${danger ? "text-danger data-[highlighted]:bg-danger-tint" : "data-[highlighted]:bg-canvas"}`}
    >
      {children}
    </DropdownMenu.Item>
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
    <Panel className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-semibold">Invite a staff member</h2>
            <p className="text-sm text-muted">They get an email to choose a password, then set up two-step sign-in.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X /></Button>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name" htmlFor="invite-name"><Input id="invite-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email" htmlFor="invite-email"><Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Role" htmlFor="invite-role">
            <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
              {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </Select>
          </Field>
        </div>
        <Button type="submit" loading={busy} disabled={!name || !email.includes("@")}>Send invite</Button>
      </form>
    </Panel>
  );
}
