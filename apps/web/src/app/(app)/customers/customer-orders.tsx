import { Image as ImageIcon } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { formatPrice, imageUrl } from "@/lib/catalog";
import { FROM, type CustomerOrders } from "@/lib/orders";
import { formatPlaced } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "../orders/order-badges";

/** Pictures that fit on one line of a phone. */
const SHOWN = 6;

/** The newest order of a customer. `search` finds all of them in the order list. */
export function LastOrder({ data, error, search, showImages }: { data: CustomerOrders | null; error: string | null; search: string; showImages: boolean }) {
  const last = data?.latest[0];
  const more = data ? data.lastItems.length - SHOWN : 0;
  return (
    <Panel>
      <PanelHeader
        title="Last order placed"
        action={last && <Link href={`/orders?q=${encodeURIComponent(search)}`} className="shrink-0 text-sm text-primary underline hover:text-primary-strong">View all orders</Link>}
      />
      <div className="p-4 pt-3 text-sm">
        {!data ? (
          error ? <p className="text-muted">{error}</p> : <div className="space-y-2" role="status" aria-label="Loading orders"><Skeleton className="h-5" /><Skeleton className="h-5 w-2/3" /><Skeleton className="h-10 w-32" /></div>
        ) : !last ? (
          <p className="text-muted">No orders yet.</p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Link href={`/orders/${last.id}`} className="font-semibold text-primary underline hover:text-primary-strong">#{last.number}</Link>
                <PaymentBadge value={last.payment} />
                <FulfilmentBadge value={last.fulfilment} held={Boolean(last.heldAt)} />
              </div>
              <span className="whitespace-nowrap font-semibold tabular-nums">{formatPrice(last.total, last.currency)}</span>
            </div>
            <p className="mt-1.5 text-muted">{formatPlaced(last.createdAt)} {FROM[last.channel]}</p>
            <ul className="mt-1.5 flex flex-wrap items-center gap-2">
              {data.lastItems.slice(0, SHOWN).map((i) => (
                <li key={i.id} title={i.title} className="grid size-10 place-items-center overflow-hidden rounded-control bg-canvas shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]">
                  {i.imageId && showImages
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={imageUrl(i.imageId)} alt={i.title} loading="lazy" className="size-full object-cover" />
                    : <><ImageIcon className="size-4 text-faint" aria-hidden /><span className="sr-only">{i.title}</span></>}
                </li>
              ))}
              {more > 0 && <li className="text-muted">+{more} more</li>}
            </ul>
          </>
        )}
      </div>
    </Panel>
  );
}
