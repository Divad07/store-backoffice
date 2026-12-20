"use client";

import { Download, ImageIcon, Plus, Upload } from "lucide-react";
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
import { formatPrice, groupTree, imageUrl, type Group } from "@/lib/catalog";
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

const FILTERS = ["q", "status", "stock", "group"] as const;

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
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-control bg-canvas shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)]">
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

export function ProductList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";
  const list = useList<Item>({ path: "/catalog", endpoint: "/catalog/products", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [groups, setGroups] = useState<Group[]>([]);
  const cols = useMemo(() => columns(me.currency), [me.currency]);

  useEffect(() => {
    if (allowed) api<Group[]>("/catalog/groups").then(setGroups).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;

  const collections = groups.filter((g) => g.kind === "collection");
  const select = "w-auto min-w-[130px] max-sm:flex-1 sm:max-w-[170px]";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Products"
        description={!canEdit && "You can look at products but not change them."}
        actions={
          <>
            <Button variant="secondary" asChild><a href="/api/catalog/export" download><Download aria-hidden />Export</a></Button>
            {canEdit && <Button variant="secondary" asChild><Link href="/catalog/import"><Upload aria-hidden />Import</Link></Button>}
            {canEdit && <Button asChild><Link href="/catalog/new"><Plus aria-hidden />Add product</Link></Button>}
          </>
        }
      />

      {error != null && <Alert tone="error">The products couldn&apos;t load: {error instanceof Error ? error.message : "try again."}</Alert>}

      <DataTable
        list={list}
        columns={cols}
        defaultSort="updated"
        noun="product"
        searchLabel="Search by title or SKU"
        views={VIEWS}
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
            <Select aria-label="Category or collection" value={value("group")} onChange={(e) => go({ group: e.target.value })} className={select}>
              <option value="">All categories</option>
              {groupTree(groups).map(({ group, depth }) => <option key={group.id} value={group.id}>{"   ".repeat(depth)}{group.name}</option>)}
              {collections.length > 0 && (
                <optgroup label="Collections">{collections.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>
              )}
            </Select>
          </>
        }
        empty={
          <EmptyState
            title="No products yet"
            action={canEdit && (
              <>
                <Button variant="secondary" asChild><Link href="/catalog/new">New product</Link></Button>
                <Button variant="secondary" asChild><Link href="/catalog/import">Import a spreadsheet</Link></Button>
              </>
            )}
          >
            {canEdit ? "Add your first product, or import a whole list from a spreadsheet." : "Products will show here once someone adds them."}
          </EmptyState>
        }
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
