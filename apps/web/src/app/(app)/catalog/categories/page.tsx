"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { catalogError, groupTree, type Group } from "@/lib/catalog";
import { canView } from "@/lib/permissions";

type Kind = Group["kind"];
/** The open form: a new group of one kind, or an existing group. */
type Editing = { kind: Kind; group: Group | null };

export default function CategoriesPage() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = useCallback(
    () => api<Group[]>("/catalog/groups").then(setGroups).catch((e: Error) => setNotice({ tone: "error", text: e.message })),
    [],
  );
  useEffect(() => {
    if (allowed) void load();
  }, [load, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;

  async function act(action: () => Promise<unknown>, success?: string) {
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ tone: "success", text: success });
    } catch (err) {
      setNotice({ tone: "error", text: catalogError(err, "Something went wrong. Try again.") });
    }
    await load();
  }

  function remove(g: Group) {
    const products = g.productCount === 1 ? "Its product stays" : `Its ${g.productCount} products stay`;
    if (!window.confirm(`Delete ${g.name}?${g.productCount ? ` ${products} in the catalog.` : ""}`)) return;
    void act(() => api(`/catalog/groups/${g.id}`, { method: "DELETE" }), `${g.name} is deleted.`);
  }

  function section(kind: Kind, title: string, description: string) {
    const rows = kind === "category" ? groupTree(groups ?? []) : (groups ?? []).filter((g) => g.kind === kind).map((group) => ({ group, depth: 0 }));
    const form = (e: Editing) => (
      <GroupForm
        key={e.group?.id ?? "new"}
        editing={e}
        groups={groups ?? []}
        onClose={() => setEditing(null)}
        onSaved={(name) => { setEditing(null); setNotice({ tone: "success", text: `${name} is saved.` }); void load(); }}
      />
    );
    return (
      <Panel>
        <PanelHeader
          title={title}
          description={description}
          action={canEdit && <Button size="sm" variant="secondary" onClick={() => setEditing({ kind, group: null })}><Plus aria-hidden />New {kind}</Button>}
        />
        {editing?.kind === kind && !editing.group && form(editing)}
        {groups === null && <p className="px-5 py-5 text-sm text-muted">Loading…</p>}
        {groups !== null && rows.length === 0 && <p className="px-5 py-5 text-sm text-muted">None yet.</p>}
        <ul>
          {rows.map(({ group: g, depth }) => {
            if (editing?.group?.id === g.id) return <li key={g.id}>{form(editing)}</li>;
            const siblings = rows.map((r) => r.group).filter((x) => x.parentId === g.parentId);
            const at = siblings.indexOf(g);
            const move = (by: number) => {
              const ids = siblings.map((s) => s.id);
              ids.splice(at + by, 0, ...ids.splice(at, 1));
              void act(() => api("/catalog/groups/order", { method: "PUT", json: { ids } }));
            };
            return (
              <li key={g.id} className="flex items-center gap-3 border-t border-line-soft px-5 py-2 text-sm first:border-t-0">
                <span className="min-w-0 flex-1" style={{ paddingLeft: depth * 24 }}>
                  <span className="block truncate font-medium">{g.name}</span>
                  <span className="block truncate text-[13px] text-muted">/{g.slug}</span>
                </span>
                <Link href={`/catalog?group=${g.id}`} className="shrink-0 text-ink-soft hover:underline">{g.productCount} {g.productCount === 1 ? "product" : "products"}</Link>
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
    <div className="mx-auto max-w-[860px] space-y-6">
      <div>
        <BackLink href="/catalog">Back to products</BackLink>
        <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Categories and collections</h1>
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {section("category", "Categories", "What a product is, like Clothing or Tees. Categories can sit inside each other.")}
      {section("collection", "Collections", "Hand-picked groups, like Summer sale or Gifts under 20.")}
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
    <form onSubmit={submit} className="space-y-4 border-t border-line-soft bg-canvas/50 p-5 first:border-t-0" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <div className={kind === "category" ? "grid gap-4 sm:grid-cols-3" : "grid gap-4 sm:grid-cols-2"}>
        <Field label="Name" htmlFor="group-name"><Input id="group-name" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Web address" htmlFor="group-slug" hint={group ? undefined : "Leave empty to make it from the name."}><Input id="group-slug" maxLength={100} value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
        {kind === "category" && (
          <Field label="Inside" htmlFor="group-parent">
            <Select id="group-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Top level</option>
              {parents.map(({ group: g, depth }) => <option key={g.id} value={g.id}>{"   ".repeat(depth)}{g.name}</option>)}
            </Select>
          </Field>
        )}
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={!name.trim()}>{group ? "Save" : `Add ${kind}`}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
