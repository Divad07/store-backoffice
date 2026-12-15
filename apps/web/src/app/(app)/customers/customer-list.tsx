"use client";

import { Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { Badge, Panel } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { customerError, type CustomerPage, type CustomerSummary, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { Pager } from "../content/content-heading";

const FILTERS = ["q", "tag", "sort", "page"] as const;
type Filter = (typeof FILTERS)[number];
const SHOWN_TAGS = 3;

/** Filters live in the address, so Back returns to the same list. */
export function CustomerList() {
  const { me } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const allowed = canView(me.permissions, "customers");
  const canEdit = me.permissions.customers === "edit";
  const key = search.toString();
  const value = (f: Filter) => search.get(f) ?? "";
  const filtered = Boolean(value("q") || value("tag"));
  const byChange = value("sort") === "updated";

  const [data, setData] = useState<CustomerPage | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(value("q"));

  const go = useCallback((changes: Partial<Record<Filter, string>>) => {
    const next = new URLSearchParams(key);
    if (!("page" in changes)) next.delete("page");
    for (const [f, v] of Object.entries(changes)) if (v) next.set(f, v); else next.delete(f);
    router.push(next.size ? `/customers?${next}` : "/customers", { scroll: false });
    if ("page" in changes) window.scrollTo({ top: 0 });
  }, [key, router]);

  useEffect(() => {
    if (!allowed) return;
    const from = new URLSearchParams(key);
    const params = new URLSearchParams();
    for (const f of FILTERS) if (from.get(f)) params.set(f, from.get(f)!);
    setQuery(from.get("q") ?? "");
    setLoading(true);
    // A slow answer to an earlier filter must not replace a newer one.
    let current = true;
    api<CustomerPage>(`/customers?${params}`)
      .then((page) => { if (current) { setData(page); setError(null); } })
      .catch((e) => { if (current) setError(customerError(e, "The customers couldn't load. Try again.")); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [key, allowed]);

  useEffect(() => {
    if (allowed) api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="customers" />;

  // A tag from the address stays selectable even if nobody has it any more.
  const tagOptions = value("tag") && !tags.some((t) => t.tag === value("tag")) ? [...tags, { tag: value("tag"), count: 0 }] : tags;

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Customers</h1>
          {!canEdit && <p className="mt-1 text-sm text-muted">You can look at customers but not change them.</p>}
        </div>
        {canEdit && <Button asChild><Link href="/customers/new"><Plus aria-hidden />New customer</Link></Button>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form className="flex min-w-0 flex-1 basis-full gap-2 md:basis-auto" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
          <Input type="search" aria-label="Search customers" placeholder="Search by name, email or phone" value={query} onChange={(e) => setQuery(e.target.value)} className="md:max-w-sm" />
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        <Select aria-label="Tag" value={value("tag")} onChange={(e) => go({ tag: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1 sm:max-w-[200px]">
          <option value="">All tags</option>
          {tagOptions.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.count.toLocaleString("en")})</option>)}
        </Select>
        <Select aria-label="Sort by" value={value("sort")} onChange={(e) => go({ sort: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1">
          <option value="">Newest</option>
          <option value="name">Name A–Z</option>
          <option value="updated">Last changed</option>
        </Select>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {(data || !error) && (
        <Panel>
          {data?.items.length === 0 ? (
            <div className="px-5 py-14 text-center text-sm text-muted">
              {data.total > 0 ? (
                <p>There is nothing on this page. <button type="button" className="font-semibold text-shelf hover:underline" onClick={() => go({ page: "" })}>Go to the first page</button></p>
              ) : filtered ? (
                <p>No customers match. <Link href="/customers" className="font-semibold text-shelf hover:underline">Clear filters</Link></p>
              ) : (
                <>
                  <Users className="mx-auto size-8 text-faint" aria-hidden />
                  <p className="mt-3 text-base font-semibold text-ink">No customers yet</p>
                  <p className="mx-auto mt-1 max-w-[46ch]">Keep contact details, addresses and notes for the people who buy from you.</p>
                  {canEdit && <Button asChild className="mt-5"><Link href="/customers/new">Add the first customer</Link></Button>}
                </>
              )}
            </div>
          ) : (
            <table className={cn("w-full text-sm transition-opacity", loading && data && "opacity-50")} aria-busy={loading}>
              <thead>
                <tr className="text-left text-[13px] text-muted">
                  <th className="px-5 py-3 font-medium">Customer</th>
                  <th className="px-3 py-3 font-medium max-sm:hidden">Phone</th>
                  <th className="px-3 py-3 font-medium max-lg:hidden">Location</th>
                  <th className="px-3 py-3 font-medium max-md:hidden">Tags</th>
                  <th className="px-5 py-3 text-right font-medium max-lg:hidden">{byChange ? "Changed" : "Added"}</th>
                </tr>
              </thead>
              <tbody>
                {!data && Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} className="border-t border-line-soft"><td colSpan={5} className="px-5 py-3"><span className="block h-10 animate-pulse rounded-[var(--radius-control)] bg-line-soft" /></td></tr>
                ))}
                {data?.items.map((c) => <Row key={c.id} customer={c} date={byChange ? c.updatedAt : c.createdAt} />)}
              </tbody>
            </table>
          )}
          {data && data.items.length > 0 && <div className="border-t border-line-soft px-5 py-3"><Pager data={data} noun="customer" onPage={(page) => go({ page: String(page) })} /></div>}
        </Panel>
      )}
    </div>
  );
}

function Row({ customer: c, date }: { customer: CustomerSummary; date: string }) {
  return (
    <tr className="relative border-t border-line-soft hover:bg-canvas/60">
      <td className="w-full max-w-0 px-5 py-3">
        {/* The link covers the whole row. */}
        <Link href={`/customers/${c.id}`} className="block truncate text-[15px] font-semibold after:absolute after:inset-0">{c.name}</Link>
        <span className="block truncate text-[13px] text-muted">{c.email ?? "No email"}</span>
        {c.phone && <span className="block truncate text-[13px] text-muted sm:hidden">{c.phone}</span>}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-ink-soft max-sm:hidden">{c.phone ?? "—"}</td>
      <td className="whitespace-nowrap px-3 py-3 text-ink-soft max-lg:hidden"><span className="block max-w-[200px] truncate">{c.country ? `${c.city}, ${countryName(c.country)}` : "—"}</span></td>
      <td className="px-3 py-3 max-md:hidden">
        <span className="flex w-max max-w-[220px] flex-wrap items-center gap-1 text-ink-soft">
          {c.tags.slice(0, SHOWN_TAGS).map((t) => <Badge key={t} className="max-w-full"><span className="truncate">{t}</span></Badge>)}
          {c.tags.length > SHOWN_TAGS && <span className="text-[13px] text-muted">+{c.tags.length - SHOWN_TAGS}</span>}
          {!c.tags.length && "—"}
        </span>
      </td>
      <td className="whitespace-nowrap px-5 py-3 text-right text-ink-soft max-lg:hidden">{formatDateTime(date)}</td>
    </tr>
  );
}
