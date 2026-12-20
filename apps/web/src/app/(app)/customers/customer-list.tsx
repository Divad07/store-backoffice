"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { Badge, SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { customerError, type CustomerPage, type CustomerSummary, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDate, formatDateTime } from "@/lib/utils";

const FILTERS = ["q", "tag", "subscribed"] as const;
const SHOWN_TAGS = 2;

const COLUMNS: Column<CustomerSummary>[] = [
  {
    label: "Customer",
    main: true,
    sort: { by: "name", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (c) => (
      <>
        <Link href={`/customers/${c.id}`} className={rowLink}>{c.name}</Link>
        <span className="block truncate text-note text-muted">{c.email ?? "No email"}</span>
        {c.phone && <span className="block truncate text-note text-muted sm:hidden">{c.phone}</span>}
      </>
    ),
  },
  { label: "Phone", className: "max-sm:hidden", cell: (c) => <span className="text-muted">{c.phone ?? "—"}</span> },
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
        {c.tags.length > SHOWN_TAGS && <span className="text-note text-muted">+{c.tags.length - SHOWN_TAGS}</span>}
        {!c.tags.length && "—"}
      </span>
    ),
  },
  {
    label: "Changed",
    className: "max-xl:hidden",
    sort: { by: "updated", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (c) => <time dateTime={c.updatedAt} className="text-muted">{formatDate(c.updatedAt)}</time>,
  },
  {
    label: "Added",
    className: "max-sm:hidden",
    align: "right",
    sort: { by: "newest", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (c) => <time dateTime={c.createdAt} className="text-muted">{formatDate(c.createdAt)}</time>,
  },
];

export function CustomerList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "customers");
  const canEdit = me.permissions.customers === "edit";
  const list = useList<CustomerSummary>({ path: "/customers", endpoint: "/customers", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [tags, setTags] = useState<Tag[]>([]);
  const [counts, setCounts] = useState<{ all: number; subscribed: number } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined);
    // The list's own totals, so each number is what the list shows after clicking it.
    const total = (filters: string) => api<CustomerPage>(`/customers?pageSize=1${filters}`).then((p) => p.total);
    Promise.all([total(""), total("&subscribed=yes")]).then(([all, subscribed]) => setCounts({ all: all!, subscribed: subscribed! })).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="customers" />;

  // A tag from the address stays selectable even if nobody has it any more.
  const tagOptions = value("tag") && !tags.some((t) => t.tag === value("tag")) ? [...tags, { tag: value("tag"), count: 0 }] : tags;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Customers"
        description={!canEdit && "You can look at customers but not change them."}
        actions={canEdit && <Button asChild><Link href="/customers/new"><Plus aria-hidden />Add customer</Link></Button>}
      />

      <SummaryStrip
        label="Customers at a glance"
        items={[
          { label: "Customers", value: counts ? counts.all.toLocaleString("en") : "—", current: !value("subscribed"), onClick: () => go({ subscribed: "" }) },
          { label: "Email subscribers", value: counts ? (counts.all ? `${Math.round((counts.subscribed / counts.all) * 100)}%` : "0%") : "—", current: value("subscribed") === "yes", onClick: () => go({ subscribed: "yes" }) },
          { label: "Not subscribed", value: counts ? (counts.all - counts.subscribed).toLocaleString("en") : "—", current: value("subscribed") === "no", onClick: () => go({ subscribed: "no" }) },
        ]}
      />

      {error != null && <Alert tone="error">{customerError(error, "The customers couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="newest"
        noun="customer"
        searchLabel="Search by name, email or phone"
        filters={
          <>
            <Select aria-label="Tag" value={value("tag")} onChange={(e) => go({ tag: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1 sm:max-w-[200px]">
              <option value="">All tags</option>
              {tagOptions.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.count.toLocaleString("en")})</option>)}
            </Select>
            <Select aria-label="Marketing emails" value={value("subscribed")} onChange={(e) => go({ subscribed: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1">
              <option value="">Subscribed or not</option>
              <option value="yes">Subscribed</option>
              <option value="no">Not subscribed</option>
            </Select>
          </>
        }
        empty={
          <EmptyState title="No customers yet" action={canEdit && <Button asChild variant="secondary"><Link href="/customers/new">Add the first customer</Link></Button>}>
            Keep contact details, addresses and notes for the people who buy from you.
          </EmptyState>
        }
      />
    </div>
  );
}
