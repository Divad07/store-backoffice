"use client";

import { formatPrice } from "@/lib/catalog";
import type { Address } from "@/lib/customers";
import type { Payment } from "@/lib/orders";
import { formatDate } from "@/lib/utils";
import { A4_SHEET, addressLines, Lines, PrintToolbar, SheetFooter, storeLines, usePrintData, type PrintStore } from "../print-kit";

interface Invoice {
  id: string;
  number: number;
  createdAt: string;
  channel: string;
  customerName: string;
  email: string | null;
  phone: string | null;
  shippingAddress: Address | null;
  /** Already falls back to the shipping address. */
  billingAddress: Address | null;
  shippingMethod: string | null;
  currency: string;
  items: { title: string; sku: string; optionValues: string[]; quantity: number; unitPrice: string; lineTotal: string }[];
  subtotal: string;
  shippingCost: string;
  discount: string;
  discountCodes: string[];
  tax: { name: string; rate: string; amount: string } | null;
  total: string;
  payment: Payment;
  paymentMethod: string | null;
  paidAt: string | null;
  cancelled: boolean;
  refunds: { amount: string; reason: string | null; createdAt: string }[];
  refundedTotal: string;
}

const STAMP: Record<Payment | "cancelled", { label: string; className: string }> = {
  paid: { label: "Paid", className: "border-success text-success-ink" },
  pending: { label: "Unpaid", className: "border-ink text-ink" },
  partially_refunded: { label: "Partly refunded", className: "border-ink text-ink" },
  refunded: { label: "Refunded", className: "border-ink text-ink" },
  cancelled: { label: "Cancelled", className: "border-danger text-danger" },
};

/** One A4 page per order: what was sold, at what price, and what was paid. */
export function Invoices() {
  const { data, screen } = usePrintData<{ store: PrintStore; orders: Invoice[] }>("/orders/invoices", "invoices");
  if (!data) return screen;

  const { store } = data;
  return (
    <>
      <PrintToolbar>{data.orders.length} {data.orders.length === 1 ? "invoice" : "invoices"}</PrintToolbar>
      <div className="bg-canvas py-6 print:bg-white print:py-0">
        {data.orders.map((o) => {
          const money = (v: string) => formatPrice(v, o.currency, store.locale);
          const date = (v: string) => formatDate(v, store.locale);
          const stamp = STAMP[o.cancelled ? "cancelled" : o.payment];
          const due = !o.cancelled && o.payment === "pending";
          const head = "mb-1 text-xs font-semibold uppercase tracking-wide text-muted";
          const row = (label: string, value: string, detail?: string | null, strong = false) => (
            <div className={`flex justify-between gap-6 py-1 ${strong ? "border-t border-ink pt-2 text-[15px] font-bold" : ""}`}>
              <dt className={strong ? "" : "text-muted"}>{label}{detail && <span className="ml-2 font-normal text-muted">{detail}</span>}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          );
          return (
            <article key={o.id} className={A4_SHEET} aria-label={`Invoice for order ${o.number}`}>
              <header className="flex items-start justify-between gap-6 border-b border-ink pb-4">
                <div>
                  <p className="text-lg font-bold">{store.name}</p>
                  <Lines className="mt-1 text-muted" lines={storeLines(store)} />
                  {store.taxId && <p className="mt-1">Tax ID: <span className="font-semibold">{store.taxId}</span></p>}
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold tracking-tight">Invoice</p>
                  <dl className="mt-1 grid grid-cols-[auto_auto] justify-end gap-x-3 text-muted">
                    <dt>Invoice no.</dt><dd className="font-semibold text-ink">#{o.number}</dd>
                    <dt>Date</dt><dd className="text-ink">{date(o.createdAt)}</dd>
                    <dt>Channel</dt><dd className="text-ink">{o.channel}</dd>
                  </dl>
                  <p className={`mt-3 inline-block rounded-sm border-2 px-2 py-0.5 text-xs font-bold uppercase tracking-widest ${stamp.className}`}>{stamp.label}</p>
                </div>
              </header>

              <section className="grid grid-cols-3 gap-6 py-5">
                <div>
                  <h2 className={head}>Bill to</h2>
                  <Lines lines={[...(o.billingAddress ? addressLines(o.billingAddress, o.customerName) : [o.customerName]), ...[o.email, o.phone].filter((l): l is string => Boolean(l))]} />
                </div>
                <div>
                  <h2 className={head}>{o.shippingAddress ? "Ship to" : "Delivery"}</h2>
                  <Lines lines={o.shippingAddress ? addressLines(o.shippingAddress, o.customerName) : ["Picked up by the customer"]} />
                </div>
                <div>
                  <h2 className={head}>Payment</h2>
                  <Lines
                    lines={
                      o.paidAt
                        ? [`Paid ${date(o.paidAt)}`, ...(o.paymentMethod ? [o.paymentMethod] : [])]
                        : [o.cancelled ? "Not paid; order cancelled" : "Not paid yet"]
                    }
                  />
                </div>
              </section>

              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-ink text-left text-xs uppercase tracking-wide text-muted">
                    <th className="py-2 font-semibold">Item</th>
                    <th className="py-2 font-semibold">SKU</th>
                    <th className="py-2 text-right font-semibold">Qty</th>
                    <th className="py-2 text-right font-semibold">Unit price</th>
                    <th className="py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i, n) => (
                    <tr key={n} className="border-b border-line">
                      <td className="py-2.5 pr-4 align-top">
                        <span className="font-medium">{i.title}</span>
                        {i.optionValues.length > 0 && <span className="block text-muted">{i.optionValues.join(" / ")}</span>}
                      </td>
                      <td className="py-2.5 pr-4 align-top text-muted">{i.sku}</td>
                      <td className="py-2.5 pl-4 text-right align-top tabular-nums">{i.quantity}</td>
                      <td className="py-2.5 pl-4 text-right align-top tabular-nums">{money(i.unitPrice)}</td>
                      <td className="py-2.5 pl-4 text-right align-top font-medium tabular-nums">{money(i.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <dl className="ml-auto mt-4 w-[85mm] max-w-full">
                {row("Subtotal", money(o.subtotal))}
                {row("Shipping", money(o.shippingCost), o.shippingAddress ? o.shippingMethod : "Pickup")}
                {Number(o.discount) > 0 && row("Discount", `−${money(o.discount)}`, o.discountCodes.join(", ") || null)}
                {row("Total", money(o.total), null, true)}
                {o.tax && <p className="pb-1 text-right text-muted">Includes {o.tax.name} {o.tax.rate}%: {money(o.tax.amount)}</p>}
                {o.paidAt && row("Paid", money(o.total))}
                {o.refunds.map((r, n) => (
                  <div key={n}>{row(`Refunded ${date(r.createdAt)}`, `−${money(r.amount)}`, r.reason)}</div>
                ))}
                {o.refunds.length > 0 && row("Net paid", money(String(Number(o.total) - Number(o.refundedTotal))), null, true)}
                {due && row("Amount due", money(o.total), null, true)}
              </dl>

              {due && store.paymentInstructions.length > 0 && (
                <section className="mt-8 break-inside-avoid rounded-sm border border-line p-4" aria-label="How to pay">
                  <h2 className={head}>How to pay</h2>
                  <div className="mt-2 grid grid-cols-2 gap-x-8 gap-y-3">
                    {store.paymentInstructions.map((m) => (
                      <div key={m.name}>
                        <p className="font-semibold">{m.name}</p>
                        <p className="whitespace-pre-line text-ink-soft">{m.instructions}</p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-muted">Please mention invoice #{o.number} with your payment.</p>
                </section>
              )}

              <p className="mt-12 text-center text-muted">Thank you for shopping with {store.name}.</p>
              <SheetFooter store={store} policies />
            </article>
          );
        })}
      </div>
    </>
  );
}
