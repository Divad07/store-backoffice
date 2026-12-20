"use client";

import { ImageIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column, type View } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { groupTree, imageUrl, type Group } from "@/lib/catalog";
import { REASONS, signed, type InventoryItem } from "@/lib/inventory";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { cn, timeAgo } from "@/lib/utils";
import { StockDrawer } from "./stock-drawer";

const FILTERS = ["q", "status", "stock", "group"] as const;

const VIEWS: View[] = [
  { label: "All", filters: {} },
  { label: "Low or out of stock", filters: { stock: "low" } },
  { label: "Out of stock", filters: { stock: "out" } },
];

const columns = (open: (v: InventoryItem) => void): Column<InventoryItem>[] => [
  {
    label: "Product",
    main: true,
    sort: { by: "product", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (v) => (
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-control border border-line-soft bg-canvas">
          {v.imageId ? <img src={imageUrl(v.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <button type="button" onClick={() => open(v)} className={cn(rowLink, "w-full text-left")}>{[v.title, v.optionValues.join(" / ")].filter(Boolean).join(", ")}</button>
          <span className="block truncate text-note text-muted">{v.sku}{v.status === "draft" && " · Draft"}</span>
        </span>
      </div>
    ),
  },
  {
    label: "Last change",
    className: "max-lg:hidden",
    cell: (v) => v.lastChange ? (
      <>
        <span className="block text-ink-soft">{REASONS[v.lastChange.reason]}, {signed(v.lastChange.change)}</span>
        <time dateTime={v.lastChange.createdAt} className="block text-note text-muted">{timeAgo(v.lastChange.createdAt)}</time>
      </>
    ) : <span className="text-muted">—</span>,
  },
  { label: "On shelf", align: "right", className: "max-sm:hidden", cell: (v) => <span className="text-ink-soft">{v.onShelf.toLocaleString("en")}</span> },
  { label: "To ship", align: "right", className: "max-sm:hidden", cell: (v) => <span className="text-ink-soft">{v.toShip.toLocaleString("en")}</span> },
  {
    label: "Available",
    align: "right",
    sort: { by: "available", first: "asc", asc: "low to high", desc: "high to low" },
    cell: (v) => (
      <span className="inline-flex items-center gap-2">
        {v.low && <Badge dot tone={v.available === 0 ? "bad" : "warn"}>{v.available === 0 ? "Out" : "Low"}</Badge>}
        <span className="min-w-8 font-medium">{v.available.toLocaleString("en")}</span>
      </span>
    ),
  },
];

export function InventoryList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";
  const list = useList<InventoryItem>({ path: "/catalog/inventory", endpoint: "/catalog/inventory", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [groups, setGroups] = useState<Group[]>([]);
  const [open, setOpen] = useState<InventoryItem | null>(null);
  const cols = useMemo(() => columns(setOpen), []);

  useEffect(() => {
    if (allowed) api<Group[]>("/catalog/groups").then(setGroups).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;

  const collections = groups.filter((g) => g.kind === "collection");
  const select = "w-auto min-w-[130px] max-sm:flex-1 sm:max-w-[170px]";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Inventory"
        description={canEdit ? "Choose a product to change its stock or see its history." : "You can look at the stock but not change it."}
      />

      {error != null && <Alert tone="error">The stock couldn&apos;t load: {error instanceof Error ? error.message : "try again."}</Alert>}

      <DataTable
        list={list}
        columns={cols}
        defaultSort="product"
        noun="variant"
        searchLabel="Search by title or SKU"
        views={VIEWS}
        filters={
          <>
            <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className={select}>
              <option value="">Any status</option>
              <option value="live">Active</option>
              <option value="draft">Draft</option>
            </Select>
            <Select aria-label="Category or collection" value={value("group")} onChange={(e) => go({ group: e.target.value })} className={select}>
              <option value="">All categories</option>
              {groupTree(groups).map(({ group, depth }) => <option key={group.id} value={group.id}>{"   ".repeat(depth)}{group.name}</option>)}
              {collections.length > 0 && (
                <optgroup label="Collections">{collections.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>
              )}
            </Select>
          </>
        }
        empty={
          <EmptyState title="Nothing in stock yet" action={canEdit && <Button variant="secondary" asChild><Link href="/catalog/new">New product</Link></Button>}>
            Every product you add shows here with its stock.
          </EmptyState>
        }
      />

      {open && <StockDrawer key={open.id} start={open} canEdit={canEdit} seesOrders={canView(me.permissions, "orders")} onClose={() => setOpen(null)} onChanged={list.reload} />}
    </div>
  );
}
