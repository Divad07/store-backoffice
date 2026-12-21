"use client";

import { Archive, ChevronDown, Inbox } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column, type View } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import type { Tag } from "@/lib/customers";
import { CHANNELS, FULFILMENTS, orderError, PAYMENTS, type OrderSummary } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatWhen } from "@/lib/utils";
import { TagsField } from "../customers/tags-field";
import { FulfilmentBadge, PaymentBadge } from "./order-badges";

const FILTERS = ["q", "payment", "fulfilment", "channel", "status", "tag"] as const;

const VIEWS: View[] = [
  { label: "All", filters: {} },
  { label: "Unfulfilled", filters: { fulfilment: "unfulfilled" } },
  { label: "Unpaid", filters: { payment: "pending" } },
  { label: "Open", filters: { status: "open" } },
  { label: "Archived", filters: { status: "archived" } },
];

interface SavedView { id: string; name: string; filters: Record<string, string> }

const COLUMNS: Column<OrderSummary>[] = [
  {
    label: "Order",
    sort: { by: "number", first: "desc", asc: "lowest number first", desc: "highest number first" },
    cell: (o) => (
      <>
        <Link href={`/orders/${o.id}`} aria-label={`Order ${o.number}, ${o.customerName}`} className={rowLink}>#{o.number}</Link>
        <span className="block text-note text-muted lg:hidden">{formatWhen(o.createdAt)}</span>
      </>
    ),
  },
  {
    label: "Date",
    className: "max-lg:hidden",
    sort: { by: "placed", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (o) => <span className="text-muted">{formatWhen(o.createdAt)}</span>,
  },
  {
    label: "Customer",
    main: true,
    sort: { by: "customer", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (o) => (
      <>
        <span className="block truncate">{o.customerName}</span>
        {o.archivedAt && <span className="block text-note text-muted">Archived</span>}
        <span className="mt-1.5 flex flex-wrap gap-1 md:hidden"><PaymentBadge value={o.payment} /><FulfilmentBadge value={o.fulfilment} held={Boolean(o.heldAt)} /></span>
      </>
    ),
  },
  {
    label: "Channel",
    className: "max-xl:hidden",
    cell: (o) => <span className="text-muted">{CHANNELS[o.channel]}</span>,
  },
  {
    label: "Total",
    align: "right",
    sort: { by: "total", first: "desc", asc: "low to high", desc: "high to low" },
    cell: (o) => formatPrice(o.total, o.currency),
  },
  {
    label: "Payment status",
    className: "max-md:hidden",
    sort: { by: "payment", first: "asc", asc: "not paid first", desc: "refunded first" },
    cell: (o) => <PaymentBadge value={o.payment} />,
  },
  {
    label: "Fulfilment status",
    className: "max-md:hidden",
    sort: { by: "fulfilment", first: "asc", asc: "to fulfil first", desc: "cancelled first" },
    cell: (o) => <FulfilmentBadge value={o.fulfilment} held={Boolean(o.heldAt)} />,
  },
  {
    label: "Items",
    className: "max-sm:hidden",
    cell: (o) => <span className="text-muted">{o.itemCount.toLocaleString("en")} {o.itemCount === 1 ? "item" : "items"}</span>,
  },
];

const count = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "order" : "orders"}`;

export function OrderList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "orders");
  const canEdit = me.permissions.orders === "edit";
  const list = useList<OrderSummary>({ path: "/orders", endpoint: "/orders", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [stats, reloadStats] = useOrderStats(allowed);
  const [saved, setSaved] = useState<SavedView[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [tagging, setTagging] = useState<{ items: OrderSummary[]; done: () => void } | null>(null);

  const loadTags = useCallback(() => api<Tag[]>("/orders/tags").then(setTags).catch(() => undefined), []);
  useEffect(() => {
    if (!allowed) return;
    api<SavedView[]>("/saved-views?list=orders").then(setSaved).catch(() => undefined);
    void loadTags();
  }, [allowed, loadTags]);

  if (!allowed) return <ModulePlaceholder moduleKey="orders" />;

  const current = Object.fromEntries(FILTERS.flatMap((k) => (value(k) ? [[k, value(k)]] : [])));
  // The export follows what the list shows: the same search, filters and order.
  const exportQuery = new URLSearchParams({ ...current, ...(value("sort") && { sort: value("sort") }), ...(value("dir") && { dir: value("dir") }) }).toString();
  const filterTo = (filters: { payment?: string; fulfilment?: string }) => ({
    current: value("payment") === (filters.payment ?? "") && value("fulfilment") === (filters.fulfilment ?? "") && FILTERS.every((k) => k === "payment" || k === "fulfilment" || !value(k)),
    onClick: () => go({ ...Object.fromEntries(FILTERS.map((k) => [k, ""])), payment: filters.payment ?? "", fulfilment: filters.fulfilment ?? "" }),
  });
  const shown = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en"));
  const refresh = () => { list.reload(); reloadStats(); };

  /** Runs one bulk step and reports it; `done` clears the selection. */
  async function bulk(name: string, done: () => void, run: () => Promise<string>) {
    setBusy(name);
    setBulkError(null);
    try {
      toast(await run());
      done();
    } catch (err) {
      setBulkError(orderError(err, "That didn't work. Try again."));
    }
    setBusy(null);
    refresh();
  }

  /** Unfulfilled orders move on one step: shipped, or picked up when there is no address. Orders on hold stay where they are. */
  async function markFulfilled(items: OrderSummary[], done: () => void) {
    const due = items.filter((o) => o.fulfilment === "unfulfilled" && !o.heldAt);
    const one = due.length === 1;
    const ok = await confirm({
      title: one ? `Mark order #${due[0]!.number} as fulfilled?` : `Mark ${due.length} orders as fulfilled?`,
      text: "Orders with an address are marked as shipped, without a tracking number; orders for pickup are marked as picked up. Customers get the emails that are switched on for these steps.",
      confirm: one ? "Mark as fulfilled" : `Mark ${due.length} orders as fulfilled`,
    });
    if (!ok) return;
    setBusy("fulfil");
    setBulkError(null);
    const results = await Promise.allSettled(
      due.map((o) => api(`/orders/${o.id}/${o.pickup ? "delivered" : "shipped"}`, { method: "POST", json: { updatedAt: o.updatedAt } })),
    );
    const failed = due.filter((_, i) => results[i]!.status === "rejected");
    const doneCount = due.length - failed.length;
    if (failed.length) {
      const reason = (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
      setBulkError(`${doneCount ? `${count(doneCount)} marked as fulfilled. ` : ""}Couldn't mark ${failed.map((o) => `#${o.number}`).join(", ")}: ${orderError(reason, "try again.")}`);
    } else {
      toast(`${count(doneCount)} marked as fulfilled.`);
    }
    setBusy(null);
    done();
    refresh();
  }

  function setArchived(items: OrderSummary[], done: () => void, archived: boolean) {
    void bulk("archive", done, async () => {
      const { updated } = await api<{ updated: number }>("/orders/archive", { method: "POST", json: { ids: items.map((o) => o.id), archived } });
      return `${count(updated)} ${archived ? "archived" : "unarchived"}.`;
    });
  }

  async function archiveSettled() {
    const ok = await confirm({
      title: "Archive delivered and paid orders?",
      text: "Every order that is paid and delivered moves to Archived. Nothing else about them changes, and you can unarchive them at any time.",
      confirm: "Archive orders",
    });
    if (!ok) return;
    void bulk("settled", () => undefined, async () => {
      const { updated } = await api<{ updated: number }>("/orders/archive-settled", { method: "POST" });
      return updated ? `${count(updated)} archived.` : "No delivered and paid orders to archive.";
    });
  }

  async function removeView(view: SavedView) {
    const ok = await confirm({ title: `Delete the view "${view.name}"?`, text: "Only the tab goes; no orders change.", confirm: "Delete view", danger: true });
    if (!ok) return;
    try {
      await api(`/saved-views/${view.id}`, { method: "DELETE" });
      setSaved((s) => s.filter((v) => v.id !== view.id));
      go(Object.fromEntries(FILTERS.map((k) => [k, ""])));
    } catch (err) {
      setBulkError(orderError(err, "The view couldn't be deleted. Try again."));
    }
  }

  const views: View[] = [...VIEWS, ...saved.map((v) => ({ label: v.name, filters: v.filters, onRemove: () => void removeView(v) }))];
  const select = "w-auto min-w-[150px] max-sm:flex-1";

  return (
    <>
      <PageHeader
        title="Orders"
        description={!canEdit && "You can look at orders but not change them."}
        actions={
          <>
            <Button variant="secondary" asChild><a href={`/api/orders/export${exportQuery && `?${exportQuery}`}`} download>Export</a></Button>
            <Menu
              className="w-64"
              trigger={<Button type="button" variant="secondary">More actions<ChevronDown aria-hidden /></Button>}
            >
              <MenuItem onSelect={() => go({ ...Object.fromEntries(FILTERS.map((k) => [k, ""])), status: "archived" })}><Inbox aria-hidden />View archived orders</MenuItem>
              {canEdit && <MenuItem disabled={busy === "settled"} onSelect={() => void archiveSettled()}><Archive aria-hidden />Archive delivered and paid orders</MenuItem>}
            </Menu>
            {canEdit && <Button asChild><Link href="/orders/new">Create order</Link></Button>}
          </>
        }
      />

      <SummaryStrip
        label="Orders at a glance"
        items={[
          { label: "Orders, last 7 days", value: shown(stats?.last7Days.orders) },
          { label: "Items ordered", value: shown(stats?.last7Days.items) },
          { label: "To fulfil", value: shown(stats?.unfulfilled), ...filterTo({ fulfilment: "unfulfilled" }) },
          { label: "Delivered", value: shown(stats?.delivered), ...filterTo({ fulfilment: "delivered" }) },
        ]}
      />

      {error != null && <Alert tone="error">{orderError(error, "The orders couldn't load. Try again.")}</Alert>}
      {bulkError && <Alert tone="error">{bulkError}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="number"
        noun="order"
        searchLabel="Search by number, name, email or phone"
        views={views}
        onAddView={() => setNaming(true)}
        rowLabel={(o) => `order #${o.number}`}
        bulkActions={(items, done) => {
          const due = items.filter((o) => o.fulfilment === "unfulfilled" && !o.heldAt).length;
          const allArchived = items.every((o) => o.archivedAt);
          return (
            <>
              {canEdit && (
                <Button type="button" variant="secondary" size="sm" loading={busy === "fulfil"} disabled={!due || busy !== null} title={due ? undefined : "None of these orders is waiting to be fulfilled"} onClick={() => void markFulfilled(items, done)}>
                  Mark as fulfilled
                </Button>
              )}
              <Button variant="secondary" size="sm" asChild>
                <a href={`/print/packing-slips?ids=${items.map((o) => o.id).join(",")}`} target="_blank" rel="noopener">Print packing slips</a>
              </Button>
              {canEdit && <Button type="button" variant="secondary" size="sm" disabled={busy !== null} onClick={() => setTagging({ items, done })}>Add tags</Button>}
              {canEdit && (
                <Button type="button" variant="secondary" size="sm" loading={busy === "archive"} disabled={busy !== null} onClick={() => setArchived(items, done, !allArchived)}>
                  {allArchived ? "Unarchive" : "Archive"}
                </Button>
              )}
            </>
          );
        }}
        filters={
          <>
            <Select aria-label="Payment" value={value("payment")} onChange={(e) => go({ payment: e.target.value })} className={select}>
              <option value="">Any payment</option>
              {Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            <Select aria-label="Fulfilment" value={value("fulfilment")} onChange={(e) => go({ fulfilment: e.target.value })} className={select}>
              <option value="">Any fulfilment</option>
              {Object.entries(FULFILMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            <Select aria-label="Channel" value={value("channel")} onChange={(e) => go({ channel: e.target.value })} className={select}>
              <option value="">Any channel</option>
              {Object.entries(CHANNELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
            {(tags.length > 0 || value("tag")) && (
              <Select aria-label="Tag" value={value("tag")} onChange={(e) => go({ tag: e.target.value })} className={select}>
                <option value="">Any tag</option>
                {value("tag") && !tags.some((t) => t.tag === value("tag")) && <option value={value("tag")}>{value("tag")}</option>}
                {tags.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.count})</option>)}
              </Select>
            )}
          </>
        }
        empty={
          <EmptyState title="No orders yet" action={canEdit && <Button asChild variant="secondary"><Link href="/orders/new">Add the first order</Link></Button>}>
            Take an order by phone, message or in person, then follow it until it is paid and delivered.
          </EmptyState>
        }
      />

      {naming && (
        <SaveViewDialog
          filters={current}
          onClose={() => setNaming(false)}
          onSaved={(view) => { setSaved((s) => [...s, view]); setNaming(false); toast(`View "${view.name}" saved.`); }}
        />
      )}
      {tagging && (
        <AddTagsDialog
          orders={tagging.items}
          used={tags}
          onClose={() => setTagging(null)}
          onSaved={(n, added) => { tagging.done(); setTagging(null); toast(`${added.join(", ")} added to ${count(n)}.`); refresh(); void loadTags(); }}
        />
      )}
    </>
  );
}

function SaveViewDialog({ filters, onClose, onSaved }: { filters: Record<string, string>; onClose: () => void; onSaved: (view: SavedView) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const empty = Object.keys(filters).length === 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Enter a name");
    setBusy(true);
    try {
      onSaved(await api<SavedView>("/saved-views", { method: "POST", json: { list: "orders", name: name.trim(), filters } }));
    } catch (err) {
      setError(orderError(err, "The view couldn't be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Save as a view"
      description={empty ? "Search or filter the list first: a view saves the search and filters you have now." : "The search and filters you have now become a tab of their own. Only you see it."}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="save-view" loading={busy} disabled={empty}>Save view</Button>
        </>
      }
    >
      <form id="save-view" onSubmit={save}>
        <Field label="Name" htmlFor="view-name" error={error}>
          <Input id="view-name" value={name} maxLength={40} placeholder="Instagram, not paid" disabled={empty} onChange={(e) => { setName(e.target.value); setError(null); }} />
        </Field>
      </form>
    </Dialog>
  );
}

function AddTagsDialog({ orders, used, onClose, onSaved }: { orders: OrderSummary[]; used: Tag[]; onClose: () => void; onSaved: (updated: number, tags: string[]) => void }) {
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!tags.length) return setError("Add at least one tag");
    setBusy(true);
    try {
      const { updated } = await api<{ updated: number }>("/orders/tags", { method: "POST", json: { ids: orders.map((o) => o.id), tags } });
      onSaved(updated, tags);
    } catch (err) {
      setError(orderError(err, "The tags couldn't be added. Try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={orders.length === 1 ? `Add tags to order #${orders[0]!.number}` : `Add tags to ${orders.length} orders`}
      description="Tags these orders already have stay as they are."
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="add-tags" loading={busy}>Add tags</Button>
        </>
      }
    >
      <form id="add-tags" onSubmit={save} className="space-y-2">
        <TagsField tags={tags} used={used} onChange={(t) => { setTags(t); setError(null); }} listId="order-tags" placeholder="Add a tag, like Gift" disabled={busy} />
        {error && <p className="text-note text-danger" role="alert">{error}</p>}
      </form>
    </Dialog>
  );
}

interface OrderStats { last7Days: { orders: number; items: number }; unfulfilled: number; delivered: number }

function useOrderStats(enabled: boolean) {
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (enabled) api<OrderStats>("/orders/stats").then(setStats).catch(() => undefined);
  }, [enabled, version]);
  return [stats, () => setVersion((v) => v + 1)] as const;
}
