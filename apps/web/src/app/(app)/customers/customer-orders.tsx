import Link from "next/link";
import { EmptyState, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { formatPrice } from "@/lib/catalog";
import type { CustomerOrders } from "@/lib/orders";
import { formatDate } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "../orders/order-badges";

/** What a customer spent and their latest orders. `search` finds all of them in the order list. */
export function CustomerOrdersPanel({ data, error, search }: { data: CustomerOrders | null; error: string | null; search: string }) {
  if (!data) {
    return (
      <Panel>
        <PanelHeader title="Orders" />
        {error ? <p className="p-4 pt-3 text-sm text-muted">{error}</p> : <div className="space-y-3 p-4 pt-3" role="status" aria-label="Loading orders"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>}
      </Panel>
    );
  }
  const last = data.latest[0];
  return (
    <Panel>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-b border-line px-4 py-4 sm:grid-cols-3">
        <div><dt className="text-note text-muted">Paid after refunds</dt><dd className="mt-0.5 text-lg font-semibold">{formatPrice(data.lifetimeValue, data.currency)}</dd></div>
        <div><dt className="text-note text-muted">Orders</dt><dd className="mt-0.5 text-lg font-semibold">{data.count.toLocaleString("en")}</dd></div>
        <div><dt className="text-note text-muted">Last order</dt><dd className="mt-0.5 text-lg font-semibold">{last ? formatDate(last.createdAt) : "—"}</dd></div>
      </dl>
      <PanelHeader title="Orders" action={data.count > data.latest.length && <Link href={`/orders?q=${encodeURIComponent(search)}`} className="text-note font-medium leading-6 text-primary hover:underline">Find all {data.count.toLocaleString("en")}</Link>} />
      {!last ? <EmptyState title="No orders yet" /> : (
        <table className="mt-2 w-full text-sm">
          <thead className="border-y border-line-soft bg-sunken text-left text-xs text-muted">
            <tr>
              <th scope="col" className="h-8 pl-4 pr-3 font-medium">Order</th>
              <th scope="col" className="px-3 font-medium max-sm:hidden">Placed</th>
              <th scope="col" className="px-3 font-medium">Payment</th>
              <th scope="col" className="px-3 font-medium max-sm:hidden">Delivery</th>
              <th scope="col" className="pl-3 pr-4 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {data.latest.map((o) => (
              <tr key={o.id} className="relative h-11 whitespace-nowrap hover:bg-sunken">
                {/* The link covers the whole row. */}
                <td className="pl-4 pr-3"><Link href={`/orders/${o.id}`} className="font-medium after:absolute after:inset-0">#{o.number}</Link></td>
                <td className="w-full px-3 text-ink-soft max-sm:hidden">{formatDate(o.createdAt)}</td>
                <td className="px-3"><PaymentBadge value={o.payment} /></td>
                <td className="px-3 max-sm:hidden"><FulfilmentBadge value={o.fulfilment} held={Boolean(o.heldAt)} /></td>
                <td className="pl-3 pr-4 text-right">{formatPrice(o.total, o.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
