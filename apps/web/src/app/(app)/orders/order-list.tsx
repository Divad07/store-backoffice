"use client";

import { Plus, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { formatPrice } from "@/lib/catalog";
import { FULFILMENTS, orderError, PAYMENTS, type OrderSummary } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDate, formatDateTime } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./order-badges";

const FILTERS = ["q", "payment", "fulfilment"] as const;

const COLUMNS: Column<OrderSummary>[] = [
  {
    label: "Order",
    className: "max-sm:hidden",
    sort: { by: "number", first: "desc", asc: "lowest number first", desc: "highest number first" },
    cell: (o) => (
      <>
        <span className="font-semibold">#{o.number}</span>
        <span className="block text-[13px] text-muted xl:hidden">{formatDate(o.createdAt)}</span>
      </>
    ),
  },
  {
    label: "Customer",
    main: true,
    className: "max-sm:pl-5",
    sort: { by: "customer", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (o) => (
      <>
        <Link href={`/orders/${o.id}`} aria-label={`Order ${o.number}, ${o.customerName}`} className={rowLink}>{o.customerName}</Link>
        <span className="block truncate text-[13px] text-muted">{o.email ?? o.phone ?? "No contact details"}</span>
        <span className="block truncate text-[13px] text-muted sm:hidden">#{o.number}, {formatDate(o.createdAt)}</span>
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
    label: "Delivery",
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

  if (!allowed) return <ModulePlaceholder moduleKey="orders" />;

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Orders</h1>
          {!canEdit && <p className="mt-1 text-sm text-muted">You can look at orders but not change them.</p>}
        </div>
        {canEdit && <Button asChild><Link href="/orders/new"><Plus aria-hidden />New order</Link></Button>}
      </div>

      {error != null && <Alert tone="error">{orderError(error, "The orders couldn't load. Try again.")}</Alert>}

      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="number"
        noun="order"
        searchLabel="Search by number, name, email or phone"
        filters={
          <>
            <Select aria-label="Payment" value={value("payment")} onChange={(e) => go({ payment: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any payment</option>
              {Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            <Select aria-label="Delivery" value={value("fulfilment")} onChange={(e) => go({ fulfilment: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any delivery</option>
              {Object.entries(FULFILMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </>
        }
        empty={
          <>
            <ShoppingBag className="mx-auto size-8 text-faint" aria-hidden />
            <p className="mt-3 text-base font-semibold text-ink">No orders yet</p>
            <p className="mx-auto mt-1 max-w-[46ch]">Take an order by phone, message or in person, then follow it until it is paid and delivered.</p>
            {canEdit && <Button asChild className="mt-5"><Link href="/orders/new">Add the first order</Link></Button>}
          </>
        }
      />
    </div>
  );
}
