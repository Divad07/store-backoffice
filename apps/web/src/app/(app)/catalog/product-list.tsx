"use client";

import { ImageIcon, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { DataTable, rowLink, type Column, type View } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { formatPrice, groupTree, imageUrl, SALES_CHANNELS, type Group, type SalesChannel } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { cn, timeAgo } from "@/lib/utils";

interface Item {
  id: string;
  title: string;
  status: "draft" | "live";
  image: { id: string; alt: string } | null;
  sku: string | null;
  variantCount: number;
  priceFrom: string | null;
  priceTo: string | null;
  stock: number;
  outOfStock: number;
  lowStock: number;
  categories: string[];
  updatedAt: string;
}

const FILTERS = ["q", "status", "stock", "group", "channel"] as const;

const VIEWS: View[] = [
  { label: "All", filters: {} },
  { label: "Active", filters: { status: "live" } },
  { label: "Draft", filters: { status: "draft" } },
  { label: "Low or out of stock", filters: { stock: "low" } },
];

const columns = (currency: string): Column<Item>[] => [
  {
    label: "Product",
    main: true,
    sort: { by: "title", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (p) => (
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-control border border-line-soft bg-sunken">
          {p.image ? <img src={imageUrl(p.image.id)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <Link href={`/catalog/${p.id}`} className={rowLink}>{p.title}</Link>
          <span className="block truncate text-note text-muted">{p.sku ?? `${p.variantCount} variants`}</span>
          <span className="block truncate text-note sm:hidden"><PriceRange item={p} currency={currency} /></span>
          <span className="block truncate text-note lg:hidden"><Inventory item={p} /></span>
          <span className="mt-1 block md:hidden"><ProductStatus value={p.status} /></span>
        </span>
      </div>
    ),
  },
  {
    label: "Status",
    className: "max-md:hidden",
    sort: { by: "status", first: "asc", asc: "drafts first", desc: "active first" },
    cell: (p) => <ProductStatus value={p.status} />,
  },
  {
    label: "Inventory",
    className: "max-lg:hidden",
    sort: { by: "stock", first: "asc", asc: "low to high", desc: "high to low" },
    cell: (p) => <Inventory item={p} />,
  },
  {
    label: "Category",
    className: "max-xl:hidden",
    cell: (p) => <span className="block max-w-[180px] truncate">{p.categories.join(", ") || "—"}</span>,
  },
  {
    label: "Price",
    align: "right",
    className: "max-sm:hidden max-xl:pr-[var(--page-x)]",
    sort: { by: "price", first: "asc", asc: "low to high", desc: "high to low" },
    cell: (p) => <PriceRange item={p} currency={currency} />,
  },
  {
    label: "Changed",
    align: "right",
    className: "max-xl:hidden",
    sort: { by: "updated", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (p) => <time dateTime={p.updatedAt} className="text-ink-soft">{timeAgo(p.updatedAt)}</time>,
  },
];

/** All products or, with `channel`, the ones that channel shows. */
export function ProductList({ channel }: { channel?: SalesChannel }) {
  const place = SALES_CHANNELS.find((c) => c.id === channel);
  const { me } = useSession();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";
  const list = useList<Item>({ path: place?.href ?? "/catalog", endpoint: "/catalog/products", filters: FILTERS, enabled: allowed, always: channel && `channel=${channel}` });
  const { value, go, error } = list;
  const [groups, setGroups] = useState<Group[]>([]);
  const cols = useMemo(() => columns(me.currency), [me.currency]);
  const confirm = useConfirm();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  useEffect(() => {
    if (allowed) api<Group[]>("/catalog/groups").then(setGroups).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;

  /** There is no bulk endpoint, so each product is deleted (with its stock history and audit entry) on its own. */
  async function removeProducts(items: Item[], done: () => void) {
    const one = items.length === 1;
    const ok = await confirm({
      title: one ? `Delete ${items[0]!.title}?` : `Delete ${items.length} products?`,
      text: "Their variants, stock and images go too. Past orders keep their lines. This can't be undone.",
      confirm: one ? "Delete product" : `Delete ${items.length} products`,
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    setBulkError(null);
    const results = await Promise.allSettled(items.map((p) => api(`/catalog/products/${p.id}`, { method: "DELETE" })));
    const failed = items.filter((_, i) => results[i]!.status === "rejected");
    const deleted = items.length - failed.length;
    const count = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "product" : "products"}`;
    if (failed.length) {
      const reason = (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
      setBulkError(`${deleted ? `${count(deleted)} deleted. ` : ""}Couldn't delete ${failed.map((p) => p.title).join(", ")}: ${reason instanceof Error ? reason.message : "try again."}`);
    } else {
      toast(`${count(deleted)} deleted.`);
    }
    setDeleting(false);
    done();
    list.reload();
  }

  async function setChannel(items: Item[], done: () => void, to: SalesChannel, listed: boolean) {
    setBulkError(null);
    try {
      const { updated } = await api<{ updated: number }>("/catalog/products/channels", { method: "POST", json: { ids: items.map((p) => p.id), channel: to, listed } });
      const name = SALES_CHANNELS.find((c) => c.id === to)!.label;
      const count = `${updated.toLocaleString("en")} ${updated === 1 ? "product" : "products"}`;
      toast(updated ? `${count} ${listed ? "added to" : "removed from"} ${name}.` : `Nothing to change: already ${listed ? "on" : "off"} ${name}.`);
      done();
      list.reload();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "The sales channel couldn't be changed. Try again.");
    }
  }

  const collections = groups.filter((g) => g.kind === "collection");
  const select = "w-auto min-w-[130px] max-sm:flex-1 sm:max-w-[170px]";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={place?.label ?? "Products"}
        description={place ? `Products listed on ${place.label}. Drafts stay hidden until they are active.` : !canEdit && "You can look at products but not change them."}
        actions={place ? canView(me.permissions, "orders") && (
          <Button variant="secondary" asChild><Link href={`/orders?channel=${place.id}`}>View orders</Link></Button>
        ) : (
          <>
            <Button variant="secondary" asChild><a href="/api/catalog/export" download>Export</a></Button>
            {canEdit && <Button variant="secondary" asChild><Link href="/catalog/import">Import</Link></Button>}
            {canEdit && <Button asChild><Link href="/catalog/new">Add product</Link></Button>}
          </>
        )}
      />

      {error != null && <Alert tone="error">The products couldn&apos;t load: {error instanceof Error ? error.message : "try again."}</Alert>}
      {bulkError && <Alert tone="error">{bulkError}</Alert>}

      <DataTable
        list={list}
        columns={cols}
        defaultSort="updated"
        noun="product"
        searchLabel="Search by title or SKU"
        views={VIEWS}
        rowLabel={(p) => p.title}
        bulkActions={canEdit ? (items, done) => (
          <>
            {place ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => setChannel(items, done, place.id, false)}>Remove from {place.label}</Button>
            ) : (
              <Menu trigger={<Button type="button" variant="secondary" size="sm">Sales channels</Button>}>
                {SALES_CHANNELS.map((c) => <MenuItem key={c.id} onSelect={() => void setChannel(items, done, c.id, true)}>Add to {c.label}</MenuItem>)}
                <MenuSeparator />
                {SALES_CHANNELS.map((c) => <MenuItem key={c.id} onSelect={() => void setChannel(items, done, c.id, false)}>Remove from {c.label}</MenuItem>)}
              </Menu>
            )}
            <Button type="button" variant="danger" size="sm" loading={deleting} onClick={() => removeProducts(items, done)}>
              {!deleting && <Trash2 aria-hidden />}Delete
            </Button>
          </>
        ) : undefined}
        filters={
          <>
            <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className={select}>
              <option value="">Any status</option>
              <option value="live">Active</option>
              <option value="draft">Draft</option>
            </Select>
            <Select aria-label="Stock" value={value("stock")} onChange={(e) => go({ stock: e.target.value })} className={select}>
              <option value="">Any stock</option>
              <option value="low">Low or out of stock</option>
              <option value="out">Out of stock</option>
            </Select>
            {!place && (
              <Select aria-label="Sales channel" value={value("channel")} onChange={(e) => go({ channel: e.target.value })} className={select}>
                <option value="">Any sales channel</option>
                {SALES_CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </Select>
            )}
            <Select aria-label="Category or collection" value={value("group")} onChange={(e) => go({ group: e.target.value })} className={select}>
              <option value="">All categories</option>
              {groupTree(groups).map(({ group, depth }) => <option key={group.id} value={group.id}>{"   ".repeat(depth)}{group.name}</option>)}
              {collections.length > 0 && (
                <optgroup label="Collections">{collections.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>
              )}
            </Select>
          </>
        }
        empty={place ? (
          <EmptyState title={`No products on ${place.label}`} action={canEdit && <Button variant="secondary" asChild><Link href="/catalog">All products</Link></Button>}>
            {canEdit ? "Select products in the product list to add them, or open a product and tick this channel." : "Products will show here once someone adds them."}
          </EmptyState>
        ) : (
          <EmptyState
            title="No products yet"
            action={canEdit && (
              <>
                <Button variant="secondary" asChild><Link href="/catalog/new">Add product</Link></Button>
                <Button variant="secondary" asChild><Link href="/catalog/import">Import a spreadsheet</Link></Button>
              </>
            )}
          >
            {canEdit ? "Add your first product, or import a whole list from a spreadsheet." : "Products will show here once someone adds them."}
          </EmptyState>
        )}
      />
    </div>
  );
}

const ProductStatus = ({ value }: { value: Item["status"] }) => <Badge dot tone={value === "live" ? "good" : "neutral"}>{value === "live" ? "Active" : "Draft"}</Badge>;

const PriceRange = ({ item, currency }: { item: Item; currency: string }) => (
  <>{formatPrice(item.priceFrom, currency)}{item.priceTo !== item.priceFrom && <> – {formatPrice(item.priceTo, currency)}</>}</>
);

/** "148 in stock for 4 variants". Anything low or sold out reads in red. */
function Inventory({ item }: { item: Item }) {
  const low = item.stock === 0 || item.outOfStock > 0 || item.lowStock > 0;
  const note = item.stock > 0 && item.outOfStock ? `, ${item.outOfStock} sold out` : "";
  return (
    <span className={cn(low ? "text-danger" : "text-muted")}>
      {item.stock.toLocaleString("en")} in stock{item.variantCount > 1 && ` for ${item.variantCount} variants`}{note}
    </span>
  );
}
