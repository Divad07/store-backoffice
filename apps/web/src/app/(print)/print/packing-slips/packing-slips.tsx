"use client";

import type { Address } from "@/lib/customers";
import { formatDate } from "@/lib/utils";
import { A4_SHEET, addressLines, Lines, PrintToolbar, SheetFooter, storeLines, usePrintData, type PrintStore } from "../print-kit";

interface Slips {
  store: PrintStore;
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
  const { data, screen } = usePrintData<Slips>("/orders/packing-slips", "packing slips");
  if (!data) return screen;

  const { store } = data;
  return (
    <>
      <PrintToolbar>{data.orders.length} {data.orders.length === 1 ? "packing slip" : "packing slips"}</PrintToolbar>
      <div className="bg-canvas py-6 print:bg-white print:py-0">
        {data.orders.map((o) => {
          const a = o.shippingAddress;
          const units = o.items.reduce((n, i) => n + i.quantity, 0);
          return (
            <article
              key={o.id}
              className={A4_SHEET}
              aria-label={`Packing slip for order ${o.number}`}
            >
              <header className="flex items-start justify-between gap-6 border-b border-ink pb-4">
                <div>
                  <p className="text-lg font-bold">{store.name}</p>
                  <Lines className="mt-1 text-muted" lines={storeLines(store)} />
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold">Order #{o.number}</p>
                  <p className="text-muted">{formatDate(o.createdAt, store.locale)} · {o.channel}</p>
                </div>
              </header>

              <section className="grid grid-cols-2 gap-6 py-5">
                <div>
                  <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{a ? "Ship to" : "Pickup by"}</h2>
                  <Lines lines={a ? addressLines(a, o.customerName) : [o.customerName]} />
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
              <SheetFooter store={store} />
            </article>
          );
        })}
      </div>
    </>
  );
}
