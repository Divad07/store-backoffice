"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column, type View } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { FULFILMENTS, orderError, PAYMENTS, type OrderSummary } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { useList, type ListPage } from "@/lib/use-list";
import { formatDate, formatDateTime } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./order-badges";

const FILTERS = ["q", "payment", "fulfilment"] as const;

const VIEWS: View[] = [
  { label: "All", filters: {} },
  { label: "Unfulfilled", filters: { fulfilment: "unfulfilled" } },
  { label: "Unpaid", filters: { payment: "pending" } },
  { label: "Delivered, not paid", filters: { payment: "pending", fulfilment: "delivered" } },
  { label: "In transit", filters: { fulfilment: "shipped" } },
];

const COLUMNS: Column<OrderSummary>[] = [
  {
    label: "Order",
    className: "max-sm:hidden",
    sort: { by: "number", first: "desc", asc: "lowest number first", desc: "highest number first" },
    cell: (o) => (
      <>
        <span className="font-semibold">#{o.number}</span>
        <span className="block text-note text-muted xl:hidden">{formatDate(o.createdAt)}</span>
      </>
    ),
  },
  {
    label: "Customer",
    main: true,
    className: "max-sm:pl-[var(--page-x)]",
    sort: { by: "customer", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (o) => (
      <>
        <Link href={`/orders/${o.id}`} aria-label={`Order ${o.number}, ${o.customerName}`} className={rowLink}>{o.customerName}</Link>
        <span className="block truncate text-note text-muted">{o.email ?? o.phone ?? "No contact details"}</span>
        <span className="block truncate text-note text-muted sm:hidden">#{o.number}, {formatDate(o.createdAt)}</span>
        <span className="mt-1.5 flex flex-wrap gap-1 md:hidden"><PaymentBadge value={o.payment} /><FulfilmentBadge value={o.fulfilment} /></span>
      </>
    ),
  },
  {
    label: "Placed",
    className: "max-xl:hidden",
    sort: { by: "placed", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (o) => <span className="text-ink-soft">{formatDateTime(o.createdAt)}</span>,
  },
  {
    label: "Payment",
    className: "max-md:hidden",
    sort: { by: "payment", first: "asc", asc: "not paid first", desc: "refunded first" },
    cell: (o) => <PaymentBadge value={o.payment} />,
  },
  {
    label: "Fulfilment",
    className: "max-md:hidden",
    sort: { by: "fulfilment", first: "asc", asc: "to fulfil first", desc: "cancelled first" },
    cell: (o) => <FulfilmentBadge value={o.fulfilment} />,
  },
  {
    label: "Total",
    align: "right",
    sort: { by: "total", first: "desc", asc: "low to high", desc: "high to low" },
    cell: (o) => <span className="font-semibold">{formatPrice(o.total, o.currency)}</span>,
  },
];

export function OrderList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "orders");
  const canEdit = me.permissions.orders === "edit";
  const list = useList<OrderSummary>({ path: "/orders", endpoint: "/orders", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const counts = useOrderCounts(allowed);

  if (!allowed) return <ModulePlaceholder moduleKey="orders" />;

  const figure = (label: string, n: number | undefined, filters: { payment?: string; fulfilment?: string }) => ({
    label,
    value: n === undefined ? "—" : n.toLocaleString("en"),
    current: value("payment") === (filters.payment ?? "") && value("fulfilment") === (filters.fulfilment ?? ""),
    onClick: () => go({ payment: filters.payment ?? "", fulfilment: filters.fulfilment ?? "" }),
  });

  return (
    <>
      <PageHeader
        title="Orders"
        description={!canEdit && "You can look at orders but not change them."}
        actions={canEdit && <Button asChild><Link href="/orders/new"><Plus aria-hidden />Create order</Link></Button>}
      />

      <SummaryStrip
        label="Orders at a glance"
        items={[
          figure("All orders", counts?.all, {}),
          figure("To fulfil", counts?.unfulfilled, { fulfilment: "unfulfilled" }),
          figure("In transit", counts?.shipped, { fulfilment: "shipped" }),
          figure("Delivered, not paid", counts?.deliveredUnpaid, { payment: "pending", fulfilment: "delivered" }),
        ]}
      />

      {error != null && <Alert tone="error">{orderError(error, "The orders couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="number"
        noun="order"
        searchLabel="Search by number, name, email or phone"
        views={VIEWS}
        filters={
          <>
            <Select aria-label="Payment" value={value("payment")} onChange={(e) => go({ payment: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any payment</option>
              {Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            <Select aria-label="Fulfilment" value={value("fulfilment")} onChange={(e) => go({ fulfilment: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any fulfilment</option>
              {Object.entries(FULFILMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </>
        }
        empty={
          <EmptyState title="No orders yet" action={canEdit && <Button asChild variant="secondary"><Link href="/orders/new">Add the first order</Link></Button>}>
            Take an order by phone, message or in person, then follow it until it is paid and delivered.
          </EmptyState>
        }
      />
    </>
  );
}

/** The list's own totals, so each number is what the list shows after clicking it. */
function useOrderCounts(enabled: boolean) {
  const [counts, setCounts] = useState<{ all: number; unfulfilled: number; shipped: number; deliveredUnpaid: number } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const total = (filters: string) => api<ListPage<OrderSummary>>(`/orders?pageSize=1${filters}`).then((p) => p.total);
    Promise.all([total(""), total("&fulfilment=unfulfilled"), total("&fulfilment=shipped"), total("&fulfilment=delivered&payment=pending")])
      .then(([all, unfulfilled, shipped, deliveredUnpaid]) => setCounts({ all: all!, unfulfilled: unfulfilled!, shipped: shipped!, deliveredUnpaid: deliveredUnpaid! }))
      .catch(() => undefined);
  }, [enabled]);
  return counts;
}
