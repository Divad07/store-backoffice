"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { orderError, type CustomerOrders } from "@/lib/orders";
import { formatDateTime } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "../orders/order-badges";

/** Order history and lifetime value. */
export function CustomerOrdersPanel({ customerId, canAdd }: { customerId: string; canAdd: boolean }) {
  const [data, setData] = useState<CustomerOrders | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<CustomerOrders>(`/orders/by-customer/${customerId}`).then(setData).catch((e) => setError(orderError(e, "The orders couldn't load. Try again.")));
  }, [customerId]);

  return (
    <Panel>
      <PanelHeader
        title="Orders"
        description={data && data.count > 0 && `${data.count.toLocaleString("en")} ${data.count === 1 ? "order" : "orders"}, ${formatPrice(data.lifetimeValue, data.currency)} paid after refunds`}
        action={canAdd && <Button variant="secondary" size="sm" asChild><Link href={`/orders/new?customer=${customerId}`}><Plus aria-hidden />New order</Link></Button>}
      />
      {!data && <p className="px-5 py-5 text-sm text-muted">{error ?? "Loading orders…"}</p>}
      {data?.count === 0 && <p className="px-5 py-5 text-sm text-muted">No orders yet.</p>}
      {data && data.count > 0 && (
        <ul>
          {data.latest.map((o) => (
            <li key={o.id} className="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft px-5 py-3 text-sm last:border-b-0 hover:bg-canvas/60">
              <span className="min-w-0 flex-1 basis-40">
                {/* The link covers the whole row. */}
                <Link href={`/orders/${o.id}`} className="font-semibold after:absolute after:inset-0">#{o.number}</Link>
                <span className="block text-[13px] text-muted">{formatDateTime(o.createdAt)}</span>
              </span>
              <PaymentBadge value={o.payment} />
              <FulfilmentBadge value={o.fulfilment} />
              <span className="min-w-[90px] text-right font-semibold">{formatPrice(o.total, o.currency)}</span>
            </li>
          ))}
          {data.count > data.latest.length && <li className="px-5 py-3 text-[13px] text-muted">Showing the latest {data.latest.length}. Search in Orders for the rest.</li>}
        </ul>
      )}
    </Panel>
  );
}
