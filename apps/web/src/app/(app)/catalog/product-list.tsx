"use client";

import { Download, FolderTree, ImageIcon, Plus, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { Badge, Panel } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice, groupTree, imageUrl, type Group } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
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
interface Page { items: Item[]; total: number; page: number; pages: number }

const FILTERS = ["q", "status", "stock", "group", "sort", "page"] as const;
type Filter = (typeof FILTERS)[number];

/** Filters live in the address, so Back returns to the same list and a link can open a filtered one. */
export function ProductList() {
  const { me } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";

  const [data, setData] = useState<Page | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(search.get("q") ?? "");

  const value = (f: Filter) => search.get(f) ?? "";
  const filtered = Boolean(value("q") || value("status") || value("stock") || value("group"));
  const key = search.toString();

  function go(changes: Partial<Record<Filter, string>>) {
    const next = new URLSearchParams(key);
    if (!("page" in changes)) next.delete("page");
    for (const [f, v] of Object.entries(changes)) if (v) next.set(f, v); else next.delete(f);
    router.push(next.size ? `/catalog?${next}` : "/catalog", { scroll: false });
  }

  useEffect(() => {
    if (!allowed) return;
    const from = new URLSearchParams(key);
    const params = new URLSearchParams();
    for (const f of FILTERS) if (from.get(f)) params.set(f, from.get(f)!);
    setQuery(from.get("q") ?? "");
    // A slow answer to an earlier filter must not replace a newer one.
    let current = true;
    api<Page>(`/catalog/products?${params}`)
      .then((page) => { if (current) { setData(page); setError(null); } })
      .catch((e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [key, allowed]);

  useEffect(() => {
    if (allowed) api<Group[]>("/catalog/groups").then(setGroups).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;

  const collections = groups.filter((g) => g.kind === "collection");

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Products</h1>
          {!canEdit && <p className="mt-1 text-sm text-muted">You can look at products but not change them.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" asChild><Link href="/catalog/categories"><FolderTree aria-hidden />Categories</Link></Button>
          <Button variant="secondary" asChild><a href="/api/catalog/export" download><Download aria-hidden />Export</a></Button>
          {canEdit && <Button variant="secondary" asChild><Link href="/catalog/import"><Upload aria-hidden />Import</Link></Button>}
          {canEdit && <Button asChild><Link href="/catalog/new"><Plus aria-hidden />New product</Link></Button>}
        </div>
      </div>

      <form className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-[minmax(0,1fr)_repeat(4,150px)_auto]" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
                <Input aria-label="Search by title or SKU" type="search" placeholder="Search by title or SKU" value={query} onChange={(e) => setQuery(e.target.value)} className="col-span-2 sm:col-span-3 xl:col-span-1" />
        <FilterSelect label="Status" value={value("status")} onChange={(v) => go({ status: v })}>
          <option value="">Any status</option>
          <option value="live">Live</option>
          <option value="draft">Draft</option>
        </FilterSelect>
        <FilterSelect label="Stock" value={value("stock")} onChange={(v) => go({ stock: v })}>
          <option value="">Any stock</option>
          <option value="low">Low or out of stock</option>
          <option value="out">Out of stock</option>
        </FilterSelect>
        <FilterSelect label="Category or collection" value={value("group")} onChange={(v) => go({ group: v })}>
          <option value="">All categories</option>
          {groupTree(groups).map(({ group, depth }) => <option key={group.id} value={group.id}>{"   ".repeat(depth)}{group.name}</option>)}
          {collections.length > 0 && (
            <optgroup label="Collections">{collections.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>
          )}
        </FilterSelect>
        <FilterSelect label="Sort by" value={value("sort")} onChange={(v) => go({ sort: v })}>
          <option value="">Last changed</option>
          <option value="newest">Newest</option>
          <option value="title">Title A–Z</option>
        </FilterSelect>
        <Button type="submit" className="col-span-2 sm:col-span-1">Search</Button>
      </form>

      {error && <Alert tone="error">The products couldn&apos;t load: {error}</Alert>}

      {data && data.total === 0 && !filtered ? (
        <Panel className="px-6 py-14 text-center">
          <h2 className="text-lg font-semibold">No products yet</h2>
          <p className="mx-auto mt-2 max-w-[48ch] text-sm text-muted">
            {canEdit ? "Add your first product, or import a whole list from a spreadsheet." : "Products will show here once someone adds them."}
          </p>
          {canEdit && (
            <div className="mt-6 flex justify-center gap-2">
              <Button asChild><Link href="/catalog/new">New product</Link></Button>
              <Button variant="secondary" asChild><Link href="/catalog/import">Import a spreadsheet</Link></Button>
            </div>
          )}
        </Panel>
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-[13px] text-muted">
                <th className="px-5 py-3 font-medium">Product</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Category</th>
                <th className="px-3 py-3 text-right font-medium">Price</th>
                <th className="px-3 py-3 text-right font-medium">Stock</th>
                <th className="px-5 py-3 text-right font-medium">Changed</th>
              </tr>
            </thead>
            <tbody>
              {!data && !error && <tr><td colSpan={6} className="px-5 py-6 text-muted">Loading products…</td></tr>}
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-muted">
                    No products match. <button type="button" className="font-semibold text-shelf hover:underline" onClick={() => router.push("/catalog")}>Clear filters</button>
                  </td>
                </tr>
              )}
              {data?.items.map((p) => (
                <tr key={p.id} className="relative border-t border-line-soft hover:bg-canvas/60">
                  <td className="px-5 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-control)] border border-line-soft bg-canvas">
                        {p.image ? <img src={imageUrl(p.image.id)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
                      </span>
                      <span className="min-w-0">
                        {/* The link covers the whole row. */}
                        <Link href={`/catalog/${p.id}`} className="font-semibold after:absolute after:inset-0">{p.title}</Link>
                        <span className="block text-[13px] text-muted">{p.sku ?? `${p.variantCount} variants`}</span>
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5"><Badge tone={p.status === "live" ? "good" : "neutral"}>{p.status === "live" ? "Live" : "Draft"}</Badge></td>
                  <td className="px-3 py-2.5 text-ink-soft">{p.categories.join(", ") || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    {formatPrice(p.priceFrom, me.currency)}
                    {p.priceTo !== p.priceFrom && <> – {formatPrice(p.priceTo, me.currency)}</>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <span className={cn("font-semibold", (p.outOfStock > 0 || p.lowStock > 0) && "text-amber")}>{p.stock.toLocaleString("en")}</span>
                    <StockNote item={p} />
                  </td>
                  <td className="whitespace-nowrap px-5 py-2.5 text-right text-ink-soft">{timeAgo(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {data && data.total > 0 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">
            {data.total.toLocaleString("en")} {data.total === 1 ? "product" : "products"}{data.pages > 1 && `, page ${data.page} of ${data.pages}`}
          </span>
          {data.pages > 1 && (
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={data.page <= 1} onClick={() => go({ page: String(data.page - 1) })}>Previous</Button>
              <Button variant="secondary" size="sm" disabled={data.page >= data.pages} onClick={() => go({ page: String(data.page + 1) })}>Next</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StockNote({ item }: { item: Item }) {
  const note =
    item.stock === 0 ? "Out of stock"
    : item.outOfStock ? `${item.outOfStock} of ${item.variantCount} out`
    : item.lowStock ? (item.variantCount === 1 ? "Running low" : `${item.lowStock} of ${item.variantCount} low`)
    : null;
  return note && <span className="block text-[12px] text-amber">{note}</span>;
}

function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 sm:max-xl:order-last">
      {children}
    </Select>
  );
}
