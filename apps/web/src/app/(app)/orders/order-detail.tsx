"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Notes } from "@/components/notes";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { countryName } from "@/lib/countries";
import { orderError, type Order } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { formatDateTime } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./order-badges";
import { OrderEmails } from "./order-emails";

type Action = "paid" | "shipped" | "delivered" | "returned" | "refunds" | "cancelled";
const DONE: Record<Action, string> = {
  paid: "Marked as paid.",
  shipped: "Marked as shipped.",
  delivered: "Marked as delivered.",
  returned: "Marked as returned.",
  refunds: "Refund recorded.",
  cancelled: "Order cancelled. Its products are back in stock.",
};

/** The steps that make sense now. The API checks the same rules. */
function actionsFor(o: Order): { action: Action; label: string; main?: boolean }[] {
  const gone = o.fulfilment === "shipped" || o.fulfilment === "delivered";
  const closed = o.fulfilment === "cancelled" || o.fulfilment === "returned";
  const refundable = Number(o.refundable) > 0;
  return [
    ...(o.payment === "pending" && !closed ? [{ action: "paid" as const, label: "Mark as paid", main: true }] : []),
    ...(o.fulfilment === "unfulfilled" && o.shippingAddress ? [{ action: "shipped" as const, label: "Mark as shipped", main: true }] : []),
    ...(o.fulfilment === "shipped" ? [{ action: "delivered" as const, label: "Mark as delivered", main: true }] : []),
    ...(o.fulfilment === "unfulfilled" && !o.shippingAddress ? [{ action: "delivered" as const, label: "Mark as picked up", main: true }] : []),
    ...(refundable ? [{ action: "refunds" as const, label: "Refund" }] : []),
    ...(gone ? [{ action: "returned" as const, label: "Mark as returned" }] : []),
    ...(o.fulfilment === "unfulfilled" && !refundable ? [{ action: "cancelled" as const, label: "Cancel order" }] : []),
  ];
}

export function OrderDetail({ orderId }: { orderId: string }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "orders");
  const canEdit = me.permissions.orders === "edit";

  const [order, setOrder] = useState<Order | null>(null);
  const [open, setOpen] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const messages = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!allowed) return;
    api<Order>(`/orders/${orderId}`)
      .then(setOrder)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: orderError(e, "The order couldn't load. Try again."), reload: true })));
  }, [orderId, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="orders" />;
  if (missing) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold">This order doesn&apos;t exist</h1>
        <p className="mt-2 text-muted">Check the link, or look for the order in the list.</p>
        <Button asChild className="mt-6"><Link href="/orders">Back to orders</Link></Button>
      </div>
    );
  }

  async function run(action: Action, body: object = {}) {
    if (!order) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setOrder(await api<Order>(`/orders/${order.id}/${action}`, { method: "POST", json: { ...body, updatedAt: order.updatedAt } }));
      setOpen(null);
      setNotice(DONE[action]);
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && err.code === "ORDER_CHANGED" });
    }
    setBusy(false);
    messages.current?.scrollIntoView({ block: "nearest" });
  }

  const actions = order && canEdit ? actionsFor(order) : [];

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div>
        <BackLink href="/orders">Back to orders</BackLink>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{order ? `Order #${order.number}` : "Order"}</h1>
          {order && <><PaymentBadge value={order.payment} /><FulfilmentBadge value={order.fulfilment} /></>}
          {!canEdit && <Badge>View only</Badge>}
        </div>
        {order && <p className="mt-1 text-sm text-muted">Placed {formatDateTime(order.createdAt)}</p>}
      </div>

      <div ref={messages} className="space-y-3 empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-semibold underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        {notice && <Alert tone="success">{notice}</Alert>}
      </div>

      {!order ? (
        !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading order…</p></Panel>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            {actions.length > 0 && (
              <Panel className="p-5">
                {open ? (
                  <ActionForm key={open} action={open} order={order} busy={busy} onRun={(body) => run(open, body)} onClose={() => setOpen(null)} />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {actions.map(({ action, label, main }) => (
                      <Button
                        key={action}
                        type="button"
                        variant={main ? "primary" : action === "cancelled" ? "danger" : "secondary"}
                        disabled={busy}
                        // Delivered needs no details, so it happens straight away.
                        onClick={() => { setNotice(null); if (action === "delivered") void run(action); else setOpen(action); }}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                )}
              </Panel>
            )}

            <Items order={order} linkProducts={canView(me.permissions, "catalog")} />
            <Notes path={`/orders/${order.id}/notes`} initial={order.notes} canEdit={canEdit} placeholder="Asked for gift wrapping" description="Only staff see these, but they are part of the customer's data export." />
          </div>

          <div className="space-y-6">
            <Panel>
              <PanelHeader title="Customer" />
              <div className="space-y-1 break-words p-5 text-sm">
                <p className="font-semibold">
                  {order.customerId && canView(me.permissions, "customers")
                    ? <Link href={`/customers/${order.customerId}`} className="text-shelf hover:underline">{order.customerName}</Link>
                    : order.customerName}
                </p>
                {order.email && <p><a href={`mailto:${order.email}`} className="hover:underline">{order.email}</a></p>}
                {order.phone && <p><a href={`tel:${order.phone}`} className="hover:underline">{order.phone}</a></p>}
              </div>
            </Panel>
            <Panel>
              <PanelHeader title="Delivery" />
              <div className="break-words p-5 text-sm"><Address order={order} /></div>
            </Panel>
            <History order={order} />
            <OrderEmails orderId={order.id} version={order.updatedAt} hasAddress={Boolean(order.email)} />
          </div>
        </div>
      )}
    </div>
  );
}

function ActionForm({ action, order, busy, onRun, onClose }: { action: Action; order: Order; busy: boolean; onRun: (body: object) => void; onClose: () => void }) {
  const [text, setText] = useState({ method: "", carrier: "", trackingNumber: "", amount: order.refundable, reason: "" });
  const [restock, setRestock] = useState(true);
  const input = (f: keyof typeof text, maxLength: number) => ({ id: f, value: text[f], maxLength, autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setText({ ...text, [f]: e.target.value }) });

  const views: Partial<Record<Action, { title: string; button: string; body: object; fields: React.ReactNode }>> = {
    paid: {
      title: `Mark ${formatPrice(order.total, order.currency)} as paid`,
      button: "Mark as paid",
      body: { method: text.method },
      fields: (
        <Field label="Payment method" htmlFor="method" hint="Optional, for example cash or bank transfer.">
          <Input {...input("method", 60)} list="payment-methods" autoFocus />
          <datalist id="payment-methods">{["Cash", "Cash on delivery", "Bank transfer", "Card"].map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
      ),
    },
    shipped: {
      title: "Mark as shipped",
      button: "Mark as shipped",
      body: { carrier: text.carrier, trackingNumber: text.trackingNumber },
      fields: (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Carrier" htmlFor="carrier" hint="Optional"><Input {...input("carrier", 60)} autoFocus /></Field>
          <Field label="Tracking number" htmlFor="trackingNumber" hint="Optional"><Input {...input("trackingNumber", 100)} /></Field>
        </div>
      ),
    },
    refunds: {
      title: "Record a refund",
      button: "Record refund",
      body: { amount: text.amount, reason: text.reason },
      fields: (
        <>
          <Alert tone="warning">This only records the refund. Send the money back to the customer yourself.</Alert>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount (${order.currency})`} htmlFor="amount" hint={`Up to ${formatPrice(order.refundable, order.currency)}`}><Input {...input("amount", 14)} inputMode="decimal" autoFocus /></Field>
            <Field label="Reason" htmlFor="reason" hint="Optional"><Input {...input("reason", 500)} /></Field>
          </div>
        </>
      ),
    },
    returned: {
      title: "Mark as returned",
      button: "Mark as returned",
      body: { restock },
      fields: (
        <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />Put all products back in stock</label>
          {Number(order.refundable) > 0 && <p className="text-sm text-muted">This doesn&apos;t refund the money. You can record a refund before or after.</p>}
        </>
      ),
    },
    cancelled: {
      title: `Cancel order #${order.number}?`,
      button: "Cancel order",
      body: {},
      fields: <p className="text-sm text-ink-soft">Its products go back in stock. A cancelled order can&apos;t be opened again.</p>,
    },
  };
  const view = views[action];
  if (!view) return null;

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onRun(view.body); }} noValidate>
      <h2 className="text-[15px] font-semibold">{view.title}</h2>
      {view.fields}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={action === "cancelled" ? "danger" : "primary"} loading={busy}>{view.button}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{action === "cancelled" ? "Keep it" : "Back"}</Button>
      </div>
    </form>
  );
}

function Items({ order, linkProducts }: { order: Order; linkProducts: boolean }) {
  const money = (value: string) => formatPrice(value, order.currency);
  const rows: [string, string][] = [
    ["Products", money(order.subtotal)],
    ["Shipping", money(order.shippingCost)],
    ...(Number(order.discount) ? [["Discount", `−${money(order.discount)}`] as [string, string]] : []),
  ];
  return (
    <Panel>
      <PanelHeader title="Products" />
      <ul>
        {order.items.map((i) => {
          const name = [i.title, i.optionValues.join(" / ")].filter(Boolean).join(", ");
          return (
            <li key={i.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b border-line-soft px-5 py-3 text-sm">
              <span className="min-w-0 flex-1 basis-40">
                {i.productId && linkProducts ? <Link href={`/catalog/${i.productId}`} className="block break-words font-semibold hover:underline">{name}</Link> : <span className="block break-words font-semibold">{name}</span>}
                <span className="block break-all text-[13px] text-muted">{i.sku}</span>
              </span>
              <span className="whitespace-nowrap text-ink-soft">{i.quantity} × {money(i.unitPrice)}</span>
              <span className="min-w-[90px] whitespace-nowrap text-right font-semibold">{money(i.lineTotal)}</span>
            </li>
          );
        })}
      </ul>
      <dl className="ml-auto max-w-xs space-y-1.5 p-5 text-sm">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd>{value}</dd></div>)}
        <div className="flex justify-between gap-4 border-t border-line-soft pt-2 text-base font-semibold"><dt>Total</dt><dd>{money(order.total)}</dd></div>
        {order.refunds.length > 0 && <div className="flex justify-between gap-4"><dt className="text-muted">Refunded</dt><dd>−{money(order.refundedTotal)}</dd></div>}
      </dl>
    </Panel>
  );
}

function Address({ order }: { order: Order }) {
  const a = order.shippingAddress;
  if (!a) return <p className="text-muted">No delivery address: the customer picks it up.</p>;
  return (
    <address className="not-italic leading-relaxed">
      {[a.recipient ?? order.customerName, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, countryName(a.country)]
        .filter(Boolean)
        .map((line, i) => <span key={i} className="block">{line}</span>)}
    </address>
  );
}

/** What happened so far, oldest first. */
function History({ order: o }: { order: Order }) {
  const events = [
    { at: o.createdAt, label: "Order placed" },
    { at: o.paidAt, label: "Paid", detail: o.paymentMethod },
    { at: o.shippedAt, label: "Shipped", detail: [o.carrier, o.trackingNumber].filter(Boolean).join(", ") },
    { at: o.deliveredAt, label: o.shippedAt ? "Delivered" : "Picked up" },
    { at: o.returnedAt, label: "Returned" },
    { at: o.cancelledAt, label: "Cancelled" },
    ...o.refunds.map((r) => ({ at: r.createdAt, label: `Refunded ${formatPrice(r.amount, o.currency)}`, detail: [r.reason, r.by && `by ${r.by}`].filter(Boolean).join(", ") })),
  ]
    .filter((e): e is { at: string; label: string; detail?: string | null } => Boolean(e.at))
    .sort((a, b) => a.at.localeCompare(b.at));
  return (
    <Panel>
      <PanelHeader title="History" />
      <ol className="space-y-3 p-5 text-sm">
        {events.map((e, i) => (
          <li key={i}>
            <p className="font-medium">{e.label}</p>
            {e.detail && <p className="break-words text-ink-soft">{e.detail}</p>}
            <p className="text-[13px] text-muted">{formatDateTime(e.at)}</p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
