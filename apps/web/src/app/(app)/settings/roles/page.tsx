"use client";

import { Lock, MoreHorizontal, Plus, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader, SaveBar, Skeleton } from "@/components/ui/page";
import { Badge, Panel } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { ALL_NAV, type Access, type ModuleKey, type Permissions, type StaffRole } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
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
const ACCESS_TONE: Record<Access, string> = { none: "text-muted", view: "text-ink-soft", edit: "text-ink font-medium" };
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Try again.");

export default function RolesPage() {
  const { me } = useSession();
  const [data, setData] = useState<RolesResponse | null>(null);
  const [draft, setDraft] = useState<Record<string, Permissions>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<RoleForm | null>(null);
  const confirm = useConfirm();
  const toast = useToast();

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

  useUnsavedWarning(changedRoles.length > 0);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  const label = (m: ModuleKey) => ALL_NAV.find((n) => n.key === m)?.label ?? m;
  const set = (role: StaffRole, m: ModuleKey, a: Access) => { setError(null); setDraft((d) => ({ ...d, [role]: { ...d[role], [m]: a } })); };
  const resetToPlan = () => {
    setError(null);
    setDraft((d) => ({ ...d, ...Object.fromEntries(data!.roles.filter((r) => r.defaults).map((r) => [r.role, { ...r.defaults! }])) }));
  };
  const discard = () => { setError(null); setDraft(Object.fromEntries(data!.roles.map((r) => [r.role, { ...r.permissions }]))); };
  const differsFromPlan = data?.roles.some((r) => r.defaults && data.modules.some((m) => draft[r.role]?.[m] !== r.defaults![m]));
  const atLimit = data ? data.roles.length >= data.maxRoles : false;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      for (const r of changedRoles) await api(`/roles/${r.role}`, { method: "PUT", json: { permissions: draft[r.role] } });
      toast(`Saved. ${changedRoles.map((r) => r.label).join(", ")} ${changedRoles.length === 1 ? "has" : "have"} the new access from their next click.`);
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeRole(r: RoleRow) {
    setError(null);
    if (!(await confirm({ title: `Delete the role ${r.label}?`, text: "This can't be undone.", confirm: "Delete role", danger: true }))) return;
    try {
      await api(`/roles/${r.role}`, { method: "DELETE" });
      await load(true);
      toast(`${r.label} was deleted.`);
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roles and permissions"
        description={<>Choose what each role can do in every module. Everyone with that role gets the change straight away. To change one person&apos;s role, use <Link href="/settings/staff" className="font-medium text-primary hover:underline">Staff</Link>.</>}
        actions={data && (
          <>
            {differsFromPlan && <Button variant="secondary" onClick={resetToPlan}><RotateCcw aria-hidden />Reset to defaults</Button>}
            <Button onClick={() => { setError(null); setForm({ mode: "create" }); }} disabled={atLimit} title={atLimit ? `Up to ${data.maxRoles} roles` : undefined}>
              <Plus aria-hidden />New role
            </Button>
          </>
        )}
      />

      {error && <Alert tone="error">{error}</Alert>}

      {form && data && (
        <RoleDialog
          form={form}
          roles={data.roles}
          onClose={() => setForm(null)}
          onDone={async (text) => { await load(true); setForm(null); toast(text); }}
        />
      )}

      <Panel className="overflow-x-auto">
        {!data ? (
          !error && <div role="status" aria-label="Loading roles" className="space-y-3 p-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-sm" style={{ minWidth: 150 + data.roles.length * 150 }}>
            <thead>
              <tr className="text-left align-top">
                <th scope="col" className="sticky left-0 z-10 w-[130px] rounded-tl-panel border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium leading-5 text-muted">Module</th>
                {data.roles.map((r) => (
                  <th key={r.role} scope="col" className="border-b border-line bg-canvas px-3 py-2.5 last:rounded-tr-panel">
                    <div className="flex items-start gap-1">
                      <div className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium text-ink">
                          <span className="truncate">{r.label}</span>
                          {r.locked && <Lock className="size-3.5 shrink-0 text-faint" aria-label="Locked" />}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-normal text-muted">
                          {r.staffCount} {r.staffCount === 1 ? "person" : "people"}
                          {!r.builtIn && <Badge className="h-[18px] px-1 text-[11px]">Custom</Badge>}
                        </span>
                      </div>
                      {!r.builtIn && (
                        <Menu trigger={<Button variant="ghost" size="icon" className="-mt-1 size-7 shrink-0" aria-label={`Options for ${r.label}`}><MoreHorizontal aria-hidden /></Button>}>
                          <MenuItem onSelect={() => { setError(null); setForm({ mode: "rename", role: r }); }}>Rename</MenuItem>
                          <MenuItem danger onSelect={() => void removeRole(r)}>Delete role</MenuItem>
                        </Menu>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.modules.map((m) => (
                <tr key={m} className="[&:first-child>*]:border-t-0">
                  <th scope="row" className="sticky left-0 z-10 border-t border-line-soft bg-surface rounded-bl-panel px-5 py-2 text-left font-medium">{label(m)}</th>
                  {data.roles.map((r) => {
                    const value = draft[r.role]?.[m] ?? r.permissions[m];
                    const options = r.allowed[m];
                    const unsaved = value !== r.permissions[m];
                    const custom = r.defaults !== null && value !== r.defaults[m];
                    return (
                      <td key={r.role} className={cn("border-t border-line-soft px-3 py-2", unsaved && "bg-warning-tint")}>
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
                              className={cn("h-8 w-[116px] pl-2.5 pr-7", ACCESS_TONE[value])}
                            >
                              {options.map((o) => <option key={o} value={o}>{ACCESS_LABEL[o]}</option>)}
                            </Select>
                            {custom && <span className="size-1.5 shrink-0 rounded-full bg-primary" title={`Default: ${ACCESS_LABEL[r.defaults![m]]}`} />}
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

      <ul className="space-y-1 text-note text-muted">
        <li><strong className="font-medium text-ink">View</strong> lets people open a module and read it; <strong className="font-medium text-ink">Edit</strong> also lets them change things.</li>
        <li>The Owner always has full access, and Settings (staff, roles, payments, tax) stays Owner only.</li>
        <li>Built-in roles can&apos;t be renamed or deleted. Custom roles can be renamed, or deleted once nobody has them.</li>
        <li><span className="mr-1 inline-block size-1.5 rounded-full bg-primary align-middle" /> marks access that differs from the default. Every change is recorded in the audit log.</li>
      </ul>

      {changedRoles.length > 0 && (
        <SaveBar dirty unsaved={`Unsaved changes for ${changedRoles.map((r) => r.label).join(", ")}`}>
          <Button variant="ghost" onClick={discard} disabled={busy}>Discard</Button>
          <Button onClick={() => void save()} loading={busy}>Save changes</Button>
        </SaveBar>
      )}
    </div>
  );
}

function RoleDialog({ form, roles, onClose, onDone }: { form: RoleForm; roles: RoleRow[]; onClose: () => void; onDone: (notice: string) => Promise<void> }) {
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
    <Dialog
      title={renaming ? `Rename ${renaming.label}` : "New role"}
      description={renaming ? "People with this role keep it; only the name changes." : "For example Warehouse, Accountant or Content writer."}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="role-form" loading={busy} disabled={name.trim().length < 2 || (renaming !== null && name.trim() === renaming.label)}>
            {renaming ? "Rename role" : "Create role"}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Role name" htmlFor="role-name" required>
          <Input id="role-name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!renaming && (
          <Field label="Start with the access of" htmlFor="role-copy">
            <Select id="role-copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Nothing (dashboard only)</option>
              {copyable.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
            </Select>
          </Field>
        )}
      </form>
    </Dialog>
  );
}
