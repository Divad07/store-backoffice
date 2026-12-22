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
import { TICKET_STATUSES, ticketName, type TicketStats, type TicketStatus, type TicketSummary } from "@/lib/tickets";
import { useList } from "@/lib/use-list";
import { formatWhen } from "@/lib/utils";

const FILTERS = ["q", "status", "reply"] as const;

const VIEWS: View[] = [
  { label: "All", filters: {} },
  { label: "Needs reply", filters: { status: "open", reply: "needed" } },
  { label: "Open", filters: { status: "open" } },
  { label: "Closed", filters: { status: "closed" } },
];

export const TicketBadge = ({ value }: { value: TicketStatus }) => <Badge tone={TICKET_STATUSES[value].tone} dot>{TICKET_STATUSES[value].label}</Badge>;
/** The customer spoke last. */
export const NeedsReplyBadge = () => <Badge tone="warn">Needs reply</Badge>;

const COLUMNS: Column<TicketSummary>[] = [
  {
    label: "Ticket",
    sort: { by: "number", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (t) => <Link href={`/support/${t.id}`} aria-label={`Ticket ${ticketName(t)}, ${t.subject}`} className={rowLink}>{ticketName(t)}</Link>,
  },
  {
    label: "Subject",
    main: true,
    cell: (t) => (
      <>
        <span className="block truncate">{t.subject}</span>
        <span className="block truncate text-note text-muted md:hidden">{t.customer.name}, {formatWhen(t.createdAt)}</span>
      </>
    ),
  },
  {
    label: "Customer",
    className: "max-md:hidden",
    sort: { by: "customer", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (t) => <span className="block max-w-48 truncate">{t.customer.name}</span>,
  },
  {
    label: "Order",
    className: "max-lg:hidden",
    cell: (t) => <span className="text-muted">{t.order ? `#${t.order.number}` : "—"}</span>,
  },
  {
    label: "Opened",
    className: "max-md:hidden",
    cell: (t) => <span className="whitespace-nowrap text-muted">{formatWhen(t.createdAt)}</span>,
  },
  {
    label: "Status",
    sort: { by: "status", first: "asc", asc: "open first", desc: "closed first" },
    cell: (t) => <span className="flex flex-wrap gap-1"><TicketBadge value={t.status} />{t.status === "open" && t.needsReply && <NeedsReplyBadge />}</span>,
  },
];

export function TicketList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "support");
  const canEdit = me.permissions.support === "edit";
  const list = useList<TicketSummary>({ path: "/support", endpoint: "/support/tickets", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [stats, setStats] = useState<TicketStats | null>(null);

  useEffect(() => {
    if (allowed) api<TicketStats>("/support/tickets/stats").then(setStats).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="support" />;

  const shown = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en"));

  return (
    <>
      <PageHeader
        title="Support"
        description={!canEdit && "You can look at tickets but not change them."}
        actions={
          <>
            <Button asChild variant="secondary"><Link href="/support/inbox">Open inbox</Link></Button>
            {canEdit && <Button asChild><Link href="/support/new">Create ticket</Link></Button>}
          </>
        }
      />

      <SummaryStrip
        label="Tickets at a glance"
        items={[
          { label: "Needs reply", value: shown(stats?.needsReply), current: value("status") === "open" && value("reply") === "needed" && !value("q"), onClick: () => go({ q: "", status: "open", reply: "needed" }) },
          { label: "Open", value: shown(stats?.open), current: value("status") === "open" && !value("reply") && !value("q"), onClick: () => go({ q: "", status: "open", reply: "" }) },
          { label: "Opened, last 7 days", value: shown(stats?.last7Days.opened) },
          { label: "Closed, last 7 days", value: shown(stats?.last7Days.closed) },
        ]}
      />

      {error != null && <Alert tone="error">{orderError(error, "The tickets couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="status"
        noun="ticket"
        searchLabel="Search by number, subject, customer or email"
        views={VIEWS}
        filters={
          <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
            <option value="">Any status</option>
            {Object.entries(TICKET_STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        }
        empty={
          <EmptyState title="No tickets yet" action={canEdit && <Button asChild variant="secondary"><Link href="/support/new">Add the first ticket</Link></Button>}>
            When a customer calls, writes or messages with a question, add a ticket and keep it open until it is sorted out.
          </EmptyState>
        }
      />
    </>
  );
}
