"use client";

import { Printer } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { api } from "@/lib/api";
import { countryName } from "@/lib/countries";
import type { Address } from "@/lib/customers";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";

interface Slips {
  store: { name: string; address: string[]; country: string | null; email: string | null; phone: string | null };
  orders: {
    id: string;
    number: number;
    createdAt: string;
    customerName: string;
    email: string | null;
    phone: string | null;
    shippingAddress: Address | null;
    channel: string;
    items: { title: string; sku: string; optionValues: string[]; quantity: number }[];
  }[];
}

/** One A4 page per order: who it goes to and what goes in the box, without prices. */
export function PackingSlips() {
  const { me } = useSession();
  const ids = useSearchParams().get("ids") ?? "";
  const [data, setData] = useState<Slips | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = canView(me.permissions, "orders");

  useEffect(() => {
    if (!allowed || !ids) return;
    api<Slips>(`/orders/packing-slips?ids=${encodeURIComponent(ids)}`)
      .then((d) => {
        setData(d);
        // Open the print dialog once the slips are on the page.
        requestAnimationFrame(() => window.print());
      })
      .catch((e) => setError(orderError(e, "The packing slips couldn't load. Try again.")));
  }, [ids, allowed]);

  const shell = (children: React.ReactNode) => <main className="mx-auto max-w-[210mm] p-6">{children}</main>;
  if (!allowed) return shell(<Alert tone="error">You don&apos;t have access to orders.</Alert>);
  if (!ids) return shell(<Alert tone="error">No orders were chosen. Pick some in the orders list and print again.</Alert>);
  if (error) return shell(<Alert tone="error">{error}</Alert>);
  if (!data) return shell(<div className="space-y-3" role="status" aria-label="Loading packing slips"><Skeleton className="h-8 w-56" /><Skeleton className="h-96" /></div>);

  const { store } = data;
  return (
    <>
      <div className="flex items-center gap-3 border-b border-line-soft bg-surface px-6 py-3 print:hidden">
        <p className="text-sm text-muted">{data.orders.length} {data.orders.length === 1 ? "packing slip" : "packing slips"}</p>
        <Button type="button" className="ml-auto" onClick={() => window.print()}><Printer aria-hidden />Print</Button>
      </div>
      <div className="bg-canvas py-6 print:bg-white print:py-0">
        {data.orders.map((o) => {
          const a = o.shippingAddress;
          const units = o.items.reduce((n, i) => n + i.quantity, 0);
          return (
            <article
              key={o.id}
              className="mx-auto mb-6 min-h-[297mm] w-[210mm] max-w-full break-after-page bg-white p-[16mm] text-[13px] text-ink shadow-overlay last:mb-0 last:break-after-auto print:mb-0 print:min-h-0 print:shadow-none"
              aria-label={`Packing slip for order ${o.number}`}
            >
              <header className="flex items-start justify-between gap-6 border-b border-ink pb-4">
                <div>
                  <p className="text-lg font-bold">{store.name}</p>
                  <address className="mt-1 not-italic leading-relaxed text-muted">
                    {[...store.address, store.country && countryName(store.country), store.email, store.phone].filter(Boolean).map((line, i) => <span key={i} className="block">{line}</span>)}
                  </address>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold">Order #{o.number}</p>
                  <p className="text-muted">{formatDate(o.createdAt)} · {o.channel}</p>
                </div>
              </header>

              <section className="grid grid-cols-2 gap-6 py-5">
                <div>
                  <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{a ? "Ship to" : "Pickup by"}</h2>
                  <address className="not-italic leading-relaxed">
                    {(a
                      ? [a.recipient ?? o.customerName, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, countryName(a.country)]
                      : [o.customerName]
                    ).filter(Boolean).map((line, i) => <span key={i} className="block">{line}</span>)}
                  </address>
                </div>
                <div>
                  <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Contact</h2>
                  {[o.email, o.phone].filter(Boolean).map((line) => <span key={line} className="block">{line}</span>)}
                  {!o.email && !o.phone && <span className="text-muted">None given</span>}
                </div>
              </section>

              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-ink text-left text-xs uppercase tracking-wide text-muted">
                    <th className="w-8 py-2 font-semibold"><span className="sr-only">Packed</span></th>
                    <th className="py-2 font-semibold">Item</th>
                    <th className="py-2 font-semibold">SKU</th>
                    <th className="py-2 text-right font-semibold">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i, n) => (
                    <tr key={n} className="border-b border-line">
                      <td className="py-2.5 align-top"><span className="block size-4 rounded-sm border border-ink" aria-hidden /></td>
                      <td className="py-2.5 pr-4 align-top">
                        <span className="font-medium">{i.title}</span>
                        {i.optionValues.length > 0 && <span className="block text-muted">{i.optionValues.join(" / ")}</span>}
                      </td>
                      <td className="py-2.5 pr-4 align-top text-muted">{i.sku}</td>
                      <td className="py-2.5 text-right align-top font-semibold">{i.quantity}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={3} className="pt-3 text-right text-muted">Items</td><td className="pt-3 text-right font-semibold">{units}</td></tr>
                </tfoot>
              </table>

              <p className="mt-10 text-center text-muted">Thank you for shopping with {store.name}.</p>
            </article>
          );
        })}
      </div>
    </>
  );
}
