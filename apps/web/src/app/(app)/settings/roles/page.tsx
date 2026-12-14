"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Lock, MoreHorizontal, Plus, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Badge, Panel } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { ALL_NAV, type Access, type ModuleKey, type Permissions, type StaffRole } from "@/lib/permissions";
import { cn } from "@/lib/utils";

interface RoleRow {
  role: StaffRole;
  label: string;
  builtIn: boolean;
  locked: boolean;
  staffCount: number;
  permissions: Permissions;
  /** The plan's default for a built-in role; null for a custom role. */
  defaults: Permissions | null;
  allowed: Record<ModuleKey, Access[]>;
}
interface RolesResponse { modules: ModuleKey[]; maxRoles: number; roles: RoleRow[] }
type RoleForm = { mode: "create" } | { mode: "rename"; role: RoleRow };

const ACCESS_LABEL: Record<Access, string> = { none: "No access", view: "View", edit: "Edit" };
const ACCESS_TONE: Record<Access, string> = { none: "text-muted", view: "text-ink", edit: "text-shelf-strong font-semibold" };
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Try again.");

export default function RolesPage() {
  const { me } = useSession();
  const [data, setData] = useState<RolesResponse | null>(null);
  const [draft, setDraft] = useState<Record<string, Permissions>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<RoleForm | null>(null);

  /** Reload from the server. With keepDrafts, unsaved edits to existing roles survive (e.g. after adding a role). */
  async function load(keepDrafts = false) {
    try {
      const d = await api<RolesResponse>("/roles");
      setData(d);
      setDraft((prev) => {
        const fresh = Object.fromEntries(d.roles.map((r) => [r.role, { ...r.permissions }]));
        if (!keepDrafts) return fresh;
        for (const r of d.roles) if (prev[r.role]) fresh[r.role] = prev[r.role];
        return fresh;
      });
    } catch (e) {
      setError(message(e));
    }
  }
  useEffect(() => { if (me.permissions.settings === "edit") void load(); }, [me.permissions.settings]);

  const changedRoles = useMemo(
    () => (data?.roles ?? []).filter((r) => data!.modules.some((m) => draft[r.role]?.[m] !== r.permissions[m])),
    [data, draft],
  );

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  const label = (m: ModuleKey) => ALL_NAV.find((n) => n.key === m)?.label ?? m;
  const clearMessages = () => { setNotice(null); setError(null); };
  const set = (role: StaffRole, m: ModuleKey, a: Access) => { clearMessages(); setDraft((d) => ({ ...d, [role]: { ...d[role], [m]: a } })); };
  const resetToPlan = () => {
    clearMessages();
    setDraft((d) => ({ ...d, ...Object.fromEntries(data!.roles.filter((r) => r.defaults).map((r) => [r.role, { ...r.defaults! }])) }));
  };
  const discard = () => { clearMessages(); setDraft(Object.fromEntries(data!.roles.map((r) => [r.role, { ...r.permissions }]))); };
  const differsFromPlan = data?.roles.some((r) => r.defaults && data.modules.some((m) => draft[r.role]?.[m] !== r.defaults![m]));
  const atLimit = data ? data.roles.length >= data.maxRoles : false;

  async function save() {
    setBusy(true);
    clearMessages();
    try {
      for (const r of changedRoles) await api(`/roles/${r.role}`, { method: "PUT", json: { permissions: draft[r.role] } });
      setNotice(`Saved. ${changedRoles.map((r) => r.label).join(", ")} ${changedRoles.length === 1 ? "has" : "have"} the new access from their next click.`);
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeRole(r: RoleRow) {
    clearMessages();
    if (!window.confirm(`Delete the role "${r.label}"? This can't be undone.`)) return;
    try {
      await api(`/roles/${r.role}`, { method: "DELETE" });
      await load(true);
      setNotice(`${r.label} was deleted.`);
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <BackLink href="/settings">Back to Settings</BackLink>
          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Roles and permissions</h1>
          <p className="mt-2 max-w-[640px] text-[15px] text-ink-soft">
            Choose what each role can do in every module. Everyone with that role gets the change straight away.
            To change one person&apos;s role, use <Link href="/settings/staff" className="font-semibold text-shelf hover:underline">Staff</Link>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data && differsFromPlan && (
            <Button variant="secondary" onClick={resetToPlan}><RotateCcw aria-hidden />Reset to plan defaults</Button>
          )}
          {data && (
            <Button onClick={() => { clearMessages(); setForm({ mode: "create" }); }} disabled={atLimit} title={atLimit ? `Up to ${data.maxRoles} roles` : undefined}>
              <Plus aria-hidden />New role
            </Button>
          )}
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {form && data && (
        <RoleFormPanel
          form={form}
          roles={data.roles}
          onClose={() => setForm(null)}
          onDone={async (text) => { await load(true); setForm(null); setNotice(text); }}
        />
      )}

      <Panel className="overflow-x-auto">
        {!data ? (
          <p className="px-5 py-6 text-sm text-muted">Loading roles…</p>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-sm" style={{ minWidth: 150 + data.roles.length * 150 }}>
            <thead>
              <tr className="text-left align-bottom">
                <th className="sticky left-0 z-10 w-[150px] bg-surface px-5 py-3 text-[13px] font-medium text-muted">Module</th>
                {data.roles.map((r) => (
                  <th key={r.role} className="px-3 py-3">
                    <div className="flex items-start gap-1">
                      <div className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold text-ink">
                          <span className="truncate">{r.label}</span>
                          {r.locked && <Lock className="size-3.5 shrink-0 text-faint" aria-label="Locked" />}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-normal text-muted">
                          {r.staffCount} {r.staffCount === 1 ? "person" : "people"}
                          {!r.builtIn && <Badge className="px-1.5 py-0 text-[10px]">Custom</Badge>}
                        </span>
                      </div>
                      {!r.builtIn && (
                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger asChild>
                            <Button variant="ghost" size="icon" className="-mt-1 size-7 shrink-0" aria-label={`Options for ${r.label}`}><MoreHorizontal /></Button>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.Content align="end" sideOffset={4} className="z-50 w-48 rounded-[var(--radius-panel)] border border-line bg-surface p-1.5 text-sm shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]">
                              <DropdownMenu.Item onSelect={() => { clearMessages(); setForm({ mode: "rename", role: r }); }} className="cursor-pointer rounded px-2.5 py-2 outline-none data-[highlighted]:bg-canvas">
                                Rename
                              </DropdownMenu.Item>
                              <DropdownMenu.Item onSelect={() => void removeRole(r)} className="cursor-pointer rounded px-2.5 py-2 text-danger outline-none data-[highlighted]:bg-danger-tint">
                                Delete role
                              </DropdownMenu.Item>
                            </DropdownMenu.Content>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.modules.map((m) => (
                <tr key={m}>
                  <th scope="row" className="sticky left-0 z-10 border-t border-line-soft bg-surface px-5 py-2.5 text-left font-medium">{label(m)}</th>
                  {data.roles.map((r) => {
                    const value = draft[r.role]?.[m] ?? r.permissions[m];
                    const options = r.allowed[m];
                    const unsaved = value !== r.permissions[m];
                    const custom = r.defaults !== null && value !== r.defaults[m];
                    return (
                      <td key={r.role} className={cn("border-t border-line-soft px-3 py-2", unsaved && "bg-amber-tint/60")}>
                        {options.length === 1 ? (
                          <span className={cn("inline-flex h-8 items-center text-sm", ACCESS_TONE[value])} title={r.locked ? "The Owner always has full access" : m === "settings" ? "Settings is Owner only" : undefined}>
                            {ACCESS_LABEL[value]}
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <label className="sr-only" htmlFor={`${r.role}-${m}`}>{label(m)} access for {r.label}</label>
                            <Select
                              id={`${r.role}-${m}`}
                              value={value}
                              onChange={(e) => set(r.role, m, e.target.value as Access)}
                              className={cn("h-8 w-[118px] px-2 text-sm", ACCESS_TONE[value])}
                            >
                              {options.map((o) => <option key={o} value={o}>{ACCESS_LABEL[o]}</option>)}
                            </Select>
                            {custom && <span className="size-1.5 shrink-0 rounded-full bg-shelf" title={`Plan default: ${ACCESS_LABEL[r.defaults![m]]}`} />}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <ul className="space-y-1 text-[13px] text-muted">
        <li><strong className="font-semibold text-ink-soft">View</strong> lets people open a module and read it; <strong className="font-semibold text-ink-soft">Edit</strong> also lets them change things.</li>
        <li>The Owner always has full access, and Settings (staff, roles, payments, tax) stays Owner only, as in the plan.</li>
        <li>The five built-in roles come from the plan. Custom roles can be renamed, or deleted once nobody has them.</li>
        <li><span className="mr-1 inline-block size-1.5 rounded-full bg-shelf align-middle" /> marks access that differs from the plan. Every change is recorded in the audit log.</li>
      </ul>

      {changedRoles.length > 0 && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3 shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]">
          <p className="text-sm text-ink-soft">
            Unsaved changes for {changedRoles.map((r) => r.label).join(", ")}
          </p>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={discard} disabled={busy}>Discard</Button>
            <Button onClick={() => void save()} loading={busy}>Save changes</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function RoleFormPanel({ form, roles, onClose, onDone }: { form: RoleForm; roles: RoleRow[]; onClose: () => void; onDone: (notice: string) => Promise<void> }) {
  const renaming = form.mode === "rename" ? form.role : null;
  const [name, setName] = useState(renaming?.label ?? "");
  const [copyFrom, setCopyFrom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const copyable = roles.filter((r) => !r.locked);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (renaming) {
        await api(`/roles/${renaming.role}`, { method: "PATCH", json: { name } });
        await onDone(`${renaming.label} is now called ${name.trim()}.`);
      } else {
        await api("/roles", { method: "POST", json: { name, copyFrom: copyFrom || null } });
        await onDone(`${name.trim()} was created. Set its access in the table, save, then give it to people in Staff.`);
      }
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return (
    <Panel className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold">{renaming ? `Rename ${renaming.label}` : "New role"}</h2>
            <p className="text-sm text-muted">
              {renaming ? "People with this role keep it; only the name changes." : "For example Warehouse, Accountant or Content writer."}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X /></Button>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role name" htmlFor="role-name">
            <Input id="role-name" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {!renaming && (
            <Field label="Start with the access of" htmlFor="role-copy">
              <Select id="role-copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">Nothing (dashboard only)</option>
                {copyable.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <Button type="submit" loading={busy} disabled={name.trim().length < 2 || (renaming !== null && name.trim() === renaming.label)}>
          {renaming ? "Rename role" : "Create role"}
        </Button>
      </form>
    </Panel>
  );
}
