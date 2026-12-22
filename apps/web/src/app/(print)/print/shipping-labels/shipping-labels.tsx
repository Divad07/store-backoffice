"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { Address } from "@/lib/customers";
import { formatDate } from "@/lib/utils";
import { addressLines, Lines, PrintToolbar, storeLines, usePrintData, type PrintStore } from "../print-kit";

interface Label {
  id: string;
  number: number;
  createdAt: string;
  customerName: string;
  phone: string | null;
  shippingAddress: Address;
  shippingMethod: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  units: number;
}

interface Labels {
  store: PrintStore;
  orders: Label[];
  /** Numbers of the orders that were picked up or cancelled. */
  skipped: number[];
}

/** What the code on a label holds: the tracking number once there is one, else the order number. */
const codeOf = (o: Label) => o.trackingNumber ?? `#${o.number}`;

/** One 4 × 6 in label per order that ships, the size thermal label printers take. */
export function ShippingLabels() {
  const { data, screen } = usePrintData<Labels>("/orders/shipping-labels", "shipping labels", false);
  const [codes, setCodes] = useState<Record<string, string>>({});

  // Print once the codes are drawn, so none of them is missing on paper.
  useEffect(() => {
    if (!data) return;
    let live = true;
    Promise.all(data.orders.map(async (o) => [o.id, await QRCode.toDataURL(codeOf(o), { margin: 0, width: 240, color: { dark: "#000000", light: "#ffffff" } })] as const))
      .then((pairs) => live && setCodes(Object.fromEntries(pairs)))
      .catch(() => undefined)
      .finally(() => live && data.orders.length > 0 && requestAnimationFrame(() => window.print()));
    return () => { live = false; };
  }, [data]);

  if (!data) return screen;
  const { store, orders, skipped } = data;
  const from = [store.name, ...(store.shipsFrom ? [store.shipsFrom] : []), ...storeLines(store, false), ...(store.phone ? [store.phone] : [])];

  return (
    <>
      {/* Labels are their own paper size; this page is the only one that sets it. */}
      <style>{"@page { size: 4in 6in; margin: 0; }"}</style>
      <PrintToolbar>
        <p>{orders.length} {orders.length === 1 ? "shipping label" : "shipping labels"}, 4 × 6 in</p>
        {skipped.length > 0 && (
          <p className="text-warning-ink">
            No label for {skipped.map((n) => `#${n}`).join(", ")}: {skipped.length === 1 ? "it is" : "they are"} picked up or cancelled.
          </p>
        )}
      </PrintToolbar>
      {orders.length === 0 ? (
        <main className="mx-auto max-w-[210mm] p-6 text-muted">None of these orders has anything to ship.</main>
      ) : (
        <div className="flex flex-col items-center gap-6 bg-canvas py-6 print:block print:bg-white print:py-0">
          {orders.map((o) => (
            <article
              key={o.id}
              className="flex h-[6in] w-[4in] break-after-page flex-col overflow-hidden bg-white p-[0.2in] text-[11px] text-black shadow-overlay last:break-after-auto print:shadow-none"
              aria-label={`Shipping label for order ${o.number}`}
            >
              <section className="border-b-2 border-black pb-2">
                <h2 className="text-[9px] font-bold uppercase tracking-widest">From</h2>
                <Lines className="leading-snug" lines={from} />
              </section>

              <section className="flex-1 border-b-2 border-black py-3">
                <h2 className="text-[9px] font-bold uppercase tracking-widest">Ship to</h2>
                <Lines className="mt-1 text-[16px] font-semibold leading-snug" lines={addressLines(o.shippingAddress, o.customerName)} />
                {o.phone && <p className="mt-1 text-[13px]">{o.phone}</p>}
              </section>

              <section className="grid grid-cols-2 gap-x-3 gap-y-1 border-b-2 border-black py-2">
                <Fact label="Order" value={`#${o.number}`} />
                <Fact label="Date" value={formatDate(o.createdAt, store.locale)} />
                <Fact label="Carrier" value={o.carrier ?? o.shippingMethod ?? "—"} />
                <Fact label="Items" value={String(o.units)} />
              </section>

              <section className="flex items-center gap-3 pt-3">
                {codes[o.id] ? <img src={codes[o.id]} alt="" className="size-[1.25in] shrink-0" /> : <span className="size-[1.25in] shrink-0" aria-hidden />}
                <div className="min-w-0">
                  <h2 className="text-[9px] font-bold uppercase tracking-widest">{o.trackingNumber ? "Tracking number" : "Order"}</h2>
                  <p className="break-all font-mono text-[16px] font-bold">{codeOf(o)}</p>
                  {!o.trackingNumber && <p className="mt-1 text-[10px]">Add the tracking number when the order ships.</p>}
                </div>
              </section>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span className="block text-[9px] font-bold uppercase tracking-widest">{label}</span>
      <span className="block truncate text-[12px] font-semibold">{value}</span>
    </div>
  );
}
