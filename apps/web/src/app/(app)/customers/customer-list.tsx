"use client";

import { Plus, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { Badge } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { customerError, type CustomerSummary, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDate, formatDateTime } from "@/lib/utils";

const FILTERS = ["q", "tag"] as const;
const SHOWN_TAGS = 2;

const COLUMNS: Column<CustomerSummary>[] = [
  {
    label: "Customer",
    main: true,
    sort: { by: "name", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (c) => (
      <>
        <Link href={`/customers/${c.id}`} className={rowLink}>{c.name}</Link>
        <span className="block truncate text-[13px] text-muted">{c.email ?? "No email"}</span>
        {c.phone && <span className="block truncate text-[13px] text-muted sm:hidden">{c.phone}</span>}
      </>
    ),
  },
  { label: "Phone", className: "max-sm:hidden", cell: (c) => <span className="text-ink-soft">{c.phone ?? "—"}</span> },
  {
    label: "Location",
    className: "max-xl:hidden",
    cell: (c) => <span className="block max-w-[170px] truncate text-ink-soft">{c.country ? `${c.city}, ${countryName(c.country)}` : "—"}</span>,
  },
  {
    label: "Tags",
    className: "max-md:hidden",
    cell: (c) => (
      <span className="flex items-center gap-1 text-ink-soft">
        {c.tags.slice(0, SHOWN_TAGS).map((t) => <Badge key={t}><span className="max-w-[80px] truncate">{t}</span></Badge>)}
        {c.tags.length > SHOWN_TAGS && <span className="text-[13px] text-muted">+{c.tags.length - SHOWN_TAGS}</span>}
        {!c.tags.length && "—"}
      </span>
    ),
  },
  {
    label: "Changed",
    className: "max-xl:hidden",
    sort: { by: "updated", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (c) => <time dateTime={c.updatedAt} className="text-ink-soft">{formatDate(c.updatedAt)}</time>,
  },
  {
    label: "Added",
    className: "max-sm:hidden",
    align: "right",
    sort: { by: "newest", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (c) => <time dateTime={c.createdAt} className="text-ink-soft">{formatDate(c.createdAt)}</time>,
  },
];

export function CustomerList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "customers");
  const canEdit = me.permissions.customers === "edit";
  const list = useList<CustomerSummary>({ path: "/customers", endpoint: "/customers", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [tags, setTags] = useState<Tag[]>([]);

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

      {error != null && <Alert tone="error">{customerError(error, "The customers couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="newest"
        noun="customer"
        searchLabel="Search by name, email or phone"
        filters={
          <Select aria-label="Tag" value={value("tag")} onChange={(e) => go({ tag: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1 sm:max-w-[200px]">
            <option value="">All tags</option>
            {tagOptions.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.count.toLocaleString("en")})</option>)}
          </Select>
        }
        empty={
          <>
            <Users className="mx-auto size-8 text-faint" aria-hidden />
            <p className="mt-3 text-base font-semibold text-ink">No customers yet</p>
            <p className="mx-auto mt-1 max-w-[46ch]">Keep contact details, addresses and notes for the people who buy from you.</p>
            {canEdit && <Button asChild className="mt-5"><Link href="/customers/new">Add the first customer</Link></Button>}
          </>
        }
      />
    </div>
  );
}
