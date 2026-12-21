"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { Badge, SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { countryName } from "@/lib/countries";
import { customerError, type CustomerStats, type CustomerSummary, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { cn } from "@/lib/utils";
import { AddTagsDialog } from "./add-tags-dialog";

const FILTERS = ["q", "tag", "subscribed"] as const;

const SEGMENTS = [
  { label: "All customers", subscribed: "" },
  { label: "Email subscribers", subscribed: "yes" },
  { label: "Not subscribed", subscribed: "no" },
];

/** Orders the columns don't show. */
const SORTS = [
  { label: "Added", by: "newest", first: "desc" as const, asc: "oldest first", desc: "newest first" },
  { label: "Changed", by: "updated", first: "desc" as const, asc: "oldest first", desc: "newest first" },
];

const count = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "customer" : "customers"}`;
const orderCount = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "order" : "orders"}`;
const percent = (part: number, all: number) => `${all ? Math.round((part / all) * 100) : 0}%`;

const Subscription = ({ customer }: { customer: CustomerSummary }) =>
  customer.subscribedAt ? <Badge tone="good" dot>Active</Badge> : <Badge>Not subscribed</Badge>;

/** Orders and the amount spent are only for roles that see orders. */
const columns = (currency: string, seesOrders: boolean): Column<CustomerSummary>[] => [
  {
    label: "Customer",
    main: true,
    sort: { by: "name", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (c) => (
      <>
        <Link href={`/customers/${c.id}`} className={rowLink}>{c.name}</Link>
        <span className="block truncate text-xs text-muted">{c.email ?? c.phone}</span>
        <span className="mt-1 block md:hidden"><Subscription customer={c} /></span>
      </>
    ),
  },
  { label: "Email subscription", className: "max-md:hidden xl:pr-14", cell: (c) => <Subscription customer={c} /> },
  {
    label: "Location",
    className: "max-lg:hidden xl:pr-20",
    cell: (c) => <span className="block max-w-[170px] truncate text-muted" title={c.country ? `${c.city}, ${countryName(c.country)}` : undefined}>{c.city ?? "—"}</span>,
  },
  ...(seesOrders
    ? ([
        {
          label: "Orders",
          className: "max-sm:hidden xl:pr-24",
          sort: { by: "orders", first: "desc", asc: "fewest first", desc: "most first" },
          cell: (c) => orderCount(c.orders ?? 0),
        },
        {
          label: "Amount spent",
          align: "right",
          sort: { by: "spent", first: "desc", asc: "low to high", desc: "high to low" },
          cell: (c) => formatPrice(c.spent, currency),
        },
      ] satisfies Column<CustomerSummary>[])
    : []),
];

export function CustomerList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "customers");
  const canEdit = me.permissions.customers === "edit";
  const seesOrders = canView(me.permissions, "orders");
  const list = useList<CustomerSummary>({ path: "/customers", endpoint: "/customers", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const cols = useMemo(() => columns(me.currency, seesOrders), [me.currency, seesOrders]);
  const toast = useToast();
  const [tags, setTags] = useState<Tag[]>([]);
  const [stats, setStats] = useState<CustomerStats | null>(null);
  const [tagging, setTagging] = useState<{ items: CustomerSummary[]; done: () => void } | null>(null);

  const loadTags = useCallback(() => api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined), []);
  useEffect(() => {
    if (!allowed) return;
    void loadTags();
    api<CustomerStats>("/customers/stats").then(setStats).catch(() => undefined);
  }, [allowed, loadTags]);

  if (!allowed) return <ModulePlaceholder moduleKey="customers" />;

  // The export follows what the list shows: the same search, filters and order.
  const exportQuery = new URLSearchParams([...FILTERS, "sort", "dir"].flatMap((k) => (value(k) ? [[k, value(k)]] : []))).toString();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Customers"
        description={!canEdit && "You can look at customers but not change them."}
        actions={canEdit && (
          <>
            <Button variant="secondary" asChild><a href={`/api/customers/export${exportQuery && `?${exportQuery}`}`} download>Export</a></Button>
            <Button variant="secondary" asChild><Link href="/customers/import">Import</Link></Button>
            <Button asChild><Link href="/customers/new">Add customer</Link></Button>
          </>
        )}
      />

      <SummaryStrip
        label="Customers at a glance"
        items={[
          { label: "Customers", value: stats ? stats.customers.toLocaleString("en") : "—" },
          { label: "Email subscribers", value: stats ? percent(stats.subscribed, stats.customers) : "—" },
          // Of the customers who ever ordered, how many came back.
          ...(stats && !stats.returning ? [] : [{ label: "Returning", value: stats?.returning ? percent(stats.returning.returning, stats.returning.customers) : "—" }]),
        ]}
      />

      {error != null && <Alert tone="error">{customerError(error, "The customers couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={cols}
        defaultSort="newest"
        sorts={SORTS}
        noun="customer"
        searchLabel="Search by name, email or phone"
        wideSearch
        filters={<SegmentMenu subscribed={value("subscribed")} tag={value("tag")} tags={tags} onPick={go} />}
        rowLabel={(c) => c.name}
        bulkActions={canEdit ? (items, done) => (
          <>
            <Button type="button" variant="secondary" size="sm" onClick={() => setTagging({ items, done })}>Add tags</Button>
            <Button variant="secondary" size="sm" asChild><a href={`/api/customers/export?ids=${items.map((c) => c.id).join(",")}`} download>Export selected</a></Button>
          </>
        ) : undefined}
        empty={
          <EmptyState
            title="No customers yet"
            action={canEdit && (
              <>
                <Button asChild variant="secondary"><Link href="/customers/new">Add the first customer</Link></Button>
                <Button asChild variant="secondary"><Link href="/customers/import">Import a spreadsheet</Link></Button>
              </>
            )}
          >
            Keep contact details, addresses and notes for the people who buy from you.
          </EmptyState>
        }
      />

      {tagging && (
        <AddTagsDialog
          title={tagging.items.length === 1 ? `Add tags to ${tagging.items[0]!.name}` : `Add tags to ${count(tagging.items.length)}`}
          description="Tags these customers already have stay as they are."
          path="/customers/tags"
          ids={tagging.items.map((c) => c.id)}
          used={tags}
          onClose={() => setTagging(null)}
          onSaved={(n, added) => { tagging.done(); setTagging(null); toast(`${added.join(", ")} added to ${count(n)}.`); list.reload(); void loadTags(); }}
        />
      )}
    </div>
  );
}

/** Which customers the list shows: by subscription, and by one tag. The button names what is picked. */
function SegmentMenu({ subscribed, tag, tags, onPick }: { subscribed: string; tag: string; tags: Tag[]; onPick: (changes: Record<string, string>) => void }) {
  // A tag from the address stays selectable even if nobody has it any more.
  const options = tag && !tags.some((t) => t.tag === tag) ? [...tags, { tag, count: 0 }] : tags;
  const picked = [subscribed && SEGMENTS.find((s) => s.subscribed === subscribed)?.label, tag].filter(Boolean).join(", ");
  const item = (key: string, current: boolean, changes: Record<string, string>, label: string) => (
    <MenuItem key={key} onSelect={() => onPick(changes)}>
      <Check aria-hidden className={cn(!current && "invisible")} />
      <span className={cn("min-w-0 break-words", current && "font-semibold")}>{label}</span>
      {current && <span className="sr-only">(selected)</span>}
    </MenuItem>
  );
  return (
    <Menu
      className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto"
      trigger={<Button type="button" variant="secondary" className="max-w-60"><span className="truncate">{picked ? `Segment: ${picked}` : "Segment"}</span></Button>}
    >
      {SEGMENTS.map((s) => item(s.label, s.subscribed === subscribed, { subscribed: s.subscribed }, s.label))}
      {options.length > 0 && (
        <>
          <MenuSeparator />
          <p className="px-2.5 pb-1 pt-1 text-xs font-medium text-muted">Tag</p>
          {item("any", !tag, { tag: "" }, "Any tag")}
          {options.map((t) => item(`tag ${t.tag}`, t.tag === tag, { tag: t.tag }, `${t.tag} (${t.count.toLocaleString("en")})`))}
        </>
      )}
    </Menu>
  );
}
