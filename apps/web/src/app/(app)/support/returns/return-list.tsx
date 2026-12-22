"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column, type View } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { Badge, SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { RESOLUTIONS, RETURN_REASONS, RETURN_STATUSES, returnName, type ReturnStats, type ReturnStatus, type ReturnSummary } from "@/lib/returns";
import { useList } from "@/lib/use-list";
import { formatWhen } from "@/lib/utils";

const FILTERS = ["q", "status"] as const;

const VIEWS: View[] = [
  { label: "All", filters: {} },
  { label: "Open", filters: { status: "open" } },
  { label: "To decide", filters: { status: "requested" } },
  { label: "Awaiting parcel", filters: { status: "approved" } },
  { label: "To settle", filters: { status: "received" } },
];

export const ReturnBadge = ({ value }: { value: ReturnStatus }) => <Badge tone={RETURN_STATUSES[value].tone} dot>{RETURN_STATUSES[value].label}</Badge>;
const units = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "item" : "items"}`;

const COLUMNS: Column<ReturnSummary>[] = [
  {
    label: "Return",
    sort: { by: "number", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (r) => <Link href={`/support/returns/${r.id}`} aria-label={`Return ${returnName(r)}, order #${r.order.number}`} className={rowLink}>{returnName(r)}</Link>,
  },
  {
    label: "Customer",
    main: true,
    sort: { by: "customer", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (r) => (
      <>
        <span className="block truncate">{r.order.customerName}</span>
        <span className="block truncate text-note text-muted md:hidden">Order #{r.order.number}, {formatWhen(r.createdAt)}</span>
      </>
    ),
  },
  {
    label: "Order",
    className: "max-md:hidden",
    cell: (r) => <span className="text-muted">#{r.order.number}</span>,
  },
  {
    label: "Why",
    className: "max-lg:hidden",
    cell: (r) => <span className="block max-w-56 truncate text-muted">{units(r.itemCount)}: {r.reasons.map((x) => RETURN_REASONS[x]).join(", ")}</span>,
  },
  {
    label: "Requested",
    className: "max-md:hidden",
    sort: { by: "created", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (r) => <span className="whitespace-nowrap text-muted">{formatWhen(r.createdAt)}</span>,
  },
  {
    label: "Status",
    sort: { by: "status", first: "asc", asc: "to do first", desc: "settled first" },
    cell: (r) => <span className="flex flex-wrap gap-1"><ReturnBadge value={r.status} />{r.resolution && r.resolution !== "none" && <Badge>{RESOLUTIONS[r.resolution].label}</Badge>}</span>,
  },
];

export function ReturnList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "support");
  const canEdit = me.permissions.support === "edit" && canView(me.permissions, "orders");
  const list = useList<ReturnSummary>({ path: "/support/returns", endpoint: "/support/returns", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [stats, setStats] = useState<ReturnStats | null>(null);

  useEffect(() => {
    if (allowed) api<ReturnStats>("/support/returns/stats").then(setStats).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="support" />;

  const shown = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en"));
  const filter = (status: string) => ({ current: value("status") === status && !value("q"), onClick: () => go({ q: "", status }) });
  const top = stats?.reasons90Days[0];

  return (
    <>
      <PageHeader
        title="Returns"
        description={me.permissions.support !== "edit" ? "You can look at returns but not change them." : "Products customers send back, from the request to the refund, exchange or store credit."}
        actions={canEdit && <Button asChild><Link href="/support/returns/new">Create return</Link></Button>}
      />

      <SummaryStrip
        label="Returns at a glance"
        items={[
          { label: "To decide", value: shown(stats?.requested), ...filter("requested") },
          { label: "Awaiting parcel", value: shown(stats?.approved), ...filter("approved") },
          { label: "To settle", value: shown(stats?.received), ...filter("received") },
          { label: "Closed, last 30 days", value: shown(stats?.last30Days.closed) },
          { label: "Top reason, last 90 days", value: stats ? (top ? RETURN_REASONS[top.reason] : "None yet") : "—" },
        ]}
      />

      {error != null && <Alert tone="error">{orderError(error, "The returns couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="status"
        noun="return"
        searchLabel="Search by return number, order number, customer or email"
        views={VIEWS}
        filters={
          <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
            <option value="">Any status</option>
            <option value="open">Open</option>
            {Object.entries(RETURN_STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        }
        empty={
          <EmptyState title="No returns yet" action={canEdit && <Button asChild variant="secondary"><Link href="/support/returns/new">Start the first return</Link></Button>}>
            When a customer wants to send something back, start a return from their order. It stays open until the products are back and the customer is refunded, exchanged or credited.
          </EmptyState>
        }
      />
    </>
  );
}
