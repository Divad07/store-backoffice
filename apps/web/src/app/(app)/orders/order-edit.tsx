"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Field, Input } from "@/components/ui/form";
import { formatPrice } from "@/lib/catalog";
import type { Order, OrderProduct } from "@/lib/orders";
import { amount, nameOf, useResults } from "./order-form";

/** A line being edited: one the order has (`id`), or a product being added (`variantId`). */
interface Line { key: string; id?: string; variantId?: string; sku: string; name: string; unitPrice: string; quantity: string }

const quantityOf = (l: Line) => (/^\d+$/.test(l.quantity) ? Number(l.quantity) : 0);

/** Products, shipping and discount of an order that hasn't left. Once it is paid, only the shipping method can change. */
export function OrderEdit({ order, busy, problem, onSave, onClose }: { order: Order; busy: boolean; problem: React.ReactNode; onSave: (body: object) => void; onClose: () => void }) {
  const open = order.payment === "pending";
  const [lines, setLines] = useState<Line[]>(() => order.items.map((i) => ({ key: i.id, id: i.id, sku: i.sku, name: nameOf(i), unitPrice: i.unitPrice, quantity: String(i.quantity) })));
  const [shippingMethod, setShippingMethod] = useState(order.shippingMethod ?? "");
  const [shippingCost, setShippingCost] = useState(order.shippingCost);
  const [discount, setDiscount] = useState(order.discount);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const products = useResults<OrderProduct[]>(open && query.trim() ? `/orders/products?q=${encodeURIComponent(query.trim())}` : null);

  const money = (value: number) => formatPrice(String(value), order.currency);
  const extra = amount(shippingCost);
  const less = amount(discount);
  const total = extra === null || less === null ? null : lines.reduce((sum, l) => sum + Number(l.unitPrice) * quantityOf(l), 0) + extra - less;

  function add(p: OrderProduct) {
    setError(null);
    // SKUs are unique, so the same SKU is the same product.
    setLines((list) =>
      list.some((l) => l.sku === p.sku)
        ? list.map((l) => (l.sku === p.sku ? { ...l, quantity: String(quantityOf(l) + 1) } : l))
        : [...list, { key: p.variantId, variantId: p.variantId, sku: p.sku, name: nameOf(p), unitPrice: p.price, quantity: "1" }],
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!open) return onSave({ shippingMethod });
    const line = lines.find((l) => quantityOf(l) < 1);
    const wrong = !lines.length ? "Keep at least one product, or cancel the order instead."
      : line ? `Enter how many of ${line.name}.`
      : total === null ? "Enter the shipping cost and discount as plain numbers."
      : total < 0 ? "The discount is more than the order costs."
      : null;
    setError(wrong);
    if (wrong) return;
    onSave({
      shippingMethod,
      contents: {
        items: lines.map((l) => (l.id ? { id: l.id, quantity: quantityOf(l) } : { variantId: l.variantId, quantity: quantityOf(l), unitPrice: l.unitPrice })),
        shippingCost,
        discount,
      },
    });
  }

  return (
    <Dialog
      title={`Edit order #${order.number}`}
      description={open ? "Stock follows the change. The customer isn't emailed about it." : undefined}
      size="md"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="order-contents" loading={busy}>Save</Button>
        </>
      }
    >
      <form id="order-contents" className="space-y-4" onSubmit={submit} noValidate>
        {error ? <Alert tone="error">{error}</Alert> : problem}
        {!open && <Alert tone="info">This order is paid, so its products and amounts can&apos;t change.</Alert>}
        {open && (
          <>
            <ul className="divide-y divide-line-soft rounded-control border border-line">
              {lines.map((l) => (
                <li key={l.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium [overflow-wrap:anywhere]">{l.name}</span>
                    <span className="block text-muted [overflow-wrap:anywhere]">{l.sku}, {formatPrice(l.unitPrice, order.currency)} each</span>
                  </span>
                  <Input
                    aria-label={`Quantity of ${l.name}`}
                    inputMode="numeric"
                    maxLength={5}
                    value={l.quantity}
                    onChange={(e) => setLines(lines.map((other) => (other === l ? { ...l, quantity: e.target.value.trim() } : other)))}
                    className="w-16 text-right"
                  />
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((other) => other !== l))}><Trash2 aria-hidden /></Button>
                </li>
              ))}
              {!lines.length && <li className="px-3 py-2 text-sm text-muted">No products left.</li>}
            </ul>
            <div className="space-y-2">
              <Input
                type="search"
                aria-label="Add a product"
                placeholder="Add a product by name or SKU"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                // Enter in a search box shouldn't save the order.
                onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
              />
              {products.error && <Alert tone="error">{products.error}</Alert>}
              {products.results?.length === 0 && <p className="text-sm text-muted">No live products match.</p>}
              {products.results && products.results.length > 0 && (
                <ul className="max-h-48 divide-y divide-line-soft overflow-y-auto rounded-control border border-line">
                  {products.results.map((p) => (
                    <li key={p.variantId} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{nameOf(p)}</span>
                        <span className="block truncate text-muted">{p.sku}, {p.stock > 0 ? `${p.stock.toLocaleString("en")} in stock` : "out of stock"}</span>
                      </span>
                      <span className="whitespace-nowrap">{formatPrice(p.price, order.currency)}</span>
                      <Button type="button" variant="secondary" size="sm" aria-label={`Add ${nameOf(p)}`} disabled={p.stock <= 0} onClick={() => add(p)}><Plus aria-hidden />Add</Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {order.shippingAddress && (
            <Field label="Shipping method" htmlFor="edit-method" optional className="sm:col-span-2">
              <Input id="edit-method" maxLength={80} autoComplete="off" placeholder="Courier (2–3 days)" value={shippingMethod} onChange={(e) => setShippingMethod(e.target.value)} />
            </Field>
          )}
          {open && (
            <>
              <Field label="Shipping cost" htmlFor="edit-shipping"><Input id="edit-shipping" inputMode="decimal" value={shippingCost} onChange={(e) => setShippingCost(e.target.value)} /></Field>
              <Field label="Discount" htmlFor="edit-discount" hint={order.affiliate || order.discountCode ? `Includes what ${[order.affiliate && "the affiliate's code", order.discountCode && `the code ${order.discountCode.code}`].filter(Boolean).join(" and ")} gave. It doesn't change by itself.` : undefined}>
                <Input id="edit-discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </Field>
            </>
          )}
        </div>
        {open && (
          <p className="flex justify-between gap-4 border-t border-line-soft pt-3 text-sm font-semibold tabular-nums"><span>New total</span><span>{total === null ? "—" : money(total)}</span></p>
        )}
      </form>
    </Dialog>
  );
}
