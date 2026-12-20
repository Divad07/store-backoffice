"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { catalogError, groupTree, type Group } from "@/lib/catalog";
import { canView } from "@/lib/permissions";

type Kind = Group["kind"];
/** The open form: a new group of one kind, or an existing group. */
type Editing = { kind: Kind; group: Group | null };

export default function CategoriesPage() {
  const { me } = useSession();
  const confirm = useConfirm();
  const toast = useToast();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () => api<Group[]>("/catalog/groups").then(setGroups).catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    if (allowed) void load();
  }, [load, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;

  async function act(action: () => Promise<unknown>, success?: string) {
    setError(null);
    try {
      await action();
      if (success) toast(success);
    } catch (err) {
      setError(catalogError(err, "Something went wrong. Try again."));
    }
    await load();
  }

  async function remove(g: Group) {
    const products = g.productCount === 1 ? "Its product stays" : `Its ${g.productCount} products stay`;
    if (!(await confirm({ title: `Delete ${g.name}?`, text: g.productCount ? `${products} in the catalog.` : "No products use it.", confirm: `Delete ${g.kind}`, danger: true }))) return;
    void act(() => api(`/catalog/groups/${g.id}`, { method: "DELETE" }), `${g.name} is deleted.`);
  }

  function section(kind: Kind, title: string, description: string) {
    const rows = kind === "category" ? groupTree(groups ?? []) : (groups ?? []).filter((g) => g.kind === kind).map((group) => ({ group, depth: 0 }));
    return (
      <Panel>
        <PanelHeader
          title={title}
          description={description}
          action={canEdit && <Button size="sm" variant="secondary" onClick={() => setEditing({ kind, group: null })}><Plus aria-hidden />New {kind}</Button>}
        />
        {groups === null && <div className="space-y-3 p-4" role="status" aria-label="Loading">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-6" />)}</div>}
        {groups !== null && rows.length === 0 && <EmptyState title={`No ${title.toLowerCase()} yet`} />}
        <ul className={rows.length ? "mt-3 divide-y divide-line-soft border-t border-line" : undefined}>
          {rows.map(({ group: g, depth }) => {
            const siblings = rows.map((r) => r.group).filter((x) => x.parentId === g.parentId);
            const at = siblings.indexOf(g);
            const move = (by: number) => {
              const ids = siblings.map((s) => s.id);
              ids.splice(at + by, 0, ...ids.splice(at, 1));
              void act(() => api("/catalog/groups/order", { method: "PUT", json: { ids } }));
            };
            return (
              <li key={g.id} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-sunken">
                <span className="min-w-0 flex-1" style={{ paddingLeft: depth * 24 }}>
                  <span className="block truncate font-medium">{g.name}</span>
                  <span className="block truncate text-note text-muted">/{g.slug}</span>
                </span>
                <Link href={`/catalog?group=${g.id}`} className="shrink-0 text-note text-muted hover:text-ink hover:underline">{g.productCount} {g.productCount === 1 ? "product" : "products"}</Link>
                {canEdit && (
                  <span className="flex shrink-0">
                    <Button variant="ghost" size="icon" disabled={at === 0} onClick={() => move(-1)} aria-label={`Move ${g.name} up`}><ArrowUp /></Button>
                    <Button variant="ghost" size="icon" disabled={at === siblings.length - 1} onClick={() => move(1)} aria-label={`Move ${g.name} down`}><ArrowDown /></Button>
                    <Button variant="ghost" size="icon" onClick={() => setEditing({ kind, group: g })} aria-label={`Edit ${g.name}`}><Pencil /></Button>
                    <Button variant="ghost" size="icon" className="hover:text-danger" onClick={() => remove(g)} aria-label={`Delete ${g.name}`}><Trash2 /></Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4">
      <PageHeader title="Categories and collections" description="How products are grouped in the store." />
      {error && <Alert tone="error">{error}</Alert>}
      {section("category", "Categories", "What a product is, like Clothing or Tees. Categories can sit inside each other.")}
      {section("collection", "Collections", "Hand-picked groups, like Summer sale or Gifts under 20.")}
      {editing && (
        <GroupForm
          key={editing.group?.id ?? "new"}
          editing={editing}
          groups={groups ?? []}
          onClose={() => setEditing(null)}
          onSaved={(name) => { setEditing(null); toast(`${name} is saved.`); void load(); }}
        />
      )}
    </div>
  );
}

function GroupForm({ editing: { kind, group }, groups, onClose, onSaved }: { editing: Editing; groups: Group[]; onClose: () => void; onSaved: (name: string) => void }) {
  const [name, setName] = useState(group?.name ?? "");
  const [slug, setSlug] = useState(group?.slug ?? "");
  const [parentId, setParentId] = useState(group?.parentId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A category can't go inside itself or anything below it.
  const below = new Set(group ? [group.id, ...groupTree(groups, group.id).map((r) => r.group.id)] : []);
  const parents = groupTree(groups).filter((r) => !below.has(r.group.id));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const json = { name, slug, parentId: parentId || null };
      if (group) await api(`/catalog/groups/${group.id}`, { method: "PUT", json });
      else await api("/catalog/groups", { method: "POST", json: { ...json, kind } });
      onSaved(name.trim());
    } catch (err) {
      setError(catalogError(err, `The ${kind} couldn't be saved.`));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={group ? `Edit ${group.name}` : `New ${kind}`}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="group-form" loading={busy} disabled={!name.trim()}>{group ? "Save" : `Add ${kind}`}</Button>
        </>
      }
    >
      <form id="group-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Name" htmlFor="group-name" required><Input id="group-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Web address" htmlFor="group-slug" hint={group ? undefined : "Leave empty to make it from the name."}><Input id="group-slug" maxLength={100} value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
        {kind === "category" && (
          <Field label="Inside" htmlFor="group-parent">
            <Select id="group-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Top level</option>
              {parents.map(({ group: g, depth }) => <option key={g.id} value={g.id}>{"   ".repeat(depth)}{g.name}</option>)}
            </Select>
          </Field>
        )}
      </form>
    </Dialog>
  );
}
