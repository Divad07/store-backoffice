"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Activity, type ActivityEvent } from "@/components/activity";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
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
  const toast = useToast();

  useEffect(() => {
    if (!allowed) return;
    api<Order>(`/orders/${orderId}`)
      .then(setOrder)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: orderError(e, "The order couldn't load. Try again."), reload: true })));
  }, [orderId, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="orders" />;
  if (missing) return <PageMessage title="This order doesn't exist" href="/orders" link="Back to orders">Check the link, or look for the order in the list.</PageMessage>;

  async function run(action: Action, body: object = {}) {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await api<Order>(`/orders/${order.id}/${action}`, { method: "POST", json: { ...body, updatedAt: order.updatedAt } }));
      setOpen(null);
      toast(DONE[action]);
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && err.code === "ORDER_CHANGED" });
    }
    setBusy(false);
  }

  const actions = order && canEdit ? actionsFor(order) : [];
  // One button stands out: what usually happens next.
  const next = actions.find((a) => a.main)?.action;


  // An open dialog shows the message itself: the page is behind it.
  const problem = error && (
    <Alert tone="error">
      {error.text}
      {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
    </Alert>
  );

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title={order ? `Order #${order.number}` : "Order"}
        badges={order && <><PaymentBadge value={order.payment} /><FulfilmentBadge value={order.fulfilment} />{!canEdit && <Badge>View only</Badge>}</>}
        description={order && `Placed ${formatDateTime(order.createdAt)}`}
        actions={actions.length > 0 && [...actions].reverse().map(({ action, label, main }) => (
          <Button
            key={action}
            type="button"
            variant={main && action === next ? "primary" : action === "cancelled" ? "danger" : "secondary"}
            disabled={busy}
            loading={busy && !open && action === "delivered"}
            // Delivered needs no details, so it happens straight away.
            onClick={() => { setError(null); if (action === "delivered") void run(action); else setOpen(action); }}
          >
            {label}
          </Button>
        ))}
      />

      {!open && problem}

      {!order ? (
        !error && <RecordSkeleton label="Loading order" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            <Items order={order} linkProducts={canView(me.permissions, "catalog")} />
            <Activity path={`/orders/${order.id}/notes`} initial={order.notes} events={eventsOf(order)} canEdit={canEdit} placeholder="Add a note, for example: asked for gift wrapping" />
          </div>

          <Rail>
            <RailSection title="Customer">
              <div className="space-y-0.5 break-words">
                <p className="font-medium">
                  {order.customerId && canView(me.permissions, "customers")
                    ? <Link href={`/customers/${order.customerId}`} className="text-primary hover:underline">{order.customerName}</Link>
                    : order.customerName}
                </p>
                {order.email && <p><a href={`mailto:${order.email}`} className="hover:underline">{order.email}</a></p>}
                {order.phone && <p><a href={`tel:${order.phone}`} className="hover:underline">{order.phone}</a></p>}
              </div>
            </RailSection>
            <RailSection title="Delivery">
              <div className="space-y-2 break-words">
                <Address order={order} />
                {(order.carrier || order.trackingNumber) && (
                  <dl className="space-y-0.5 text-note">
                    {order.carrier && <div className="flex gap-2"><dt className="text-muted">Carrier</dt><dd className="min-w-0 break-words">{order.carrier}</dd></div>}
                    {order.trackingNumber && <div className="flex gap-2"><dt className="text-muted">Tracking</dt><dd className="min-w-0 break-all">{order.trackingNumber}</dd></div>}
                  </dl>
                )}
              </div>
            </RailSection>
            <RailSection title="Payment">
              {order.paidAt
                ? <p>{order.paymentMethod ?? "Paid"}<span className="block text-note text-muted">{formatDateTime(order.paidAt)}</span></p>
                : <p className="text-muted">Not paid yet.</p>}
            </RailSection>
            {order.affiliate && (
              <RailSection title="Affiliate">
                {!order.affiliate.code
                  ? <p className="text-muted">Deleted affiliate</p>
                  : canView(me.permissions, "marketing")
                    ? <Link href={`/marketing/affiliates/${order.affiliate.id}`} className="font-medium text-primary hover:underline">{order.affiliate.code}</Link>
                    : <p className="font-medium">{order.affiliate.code}</p>}
              </RailSection>
            )}
            <OrderEmails orderId={order.id} version={order.updatedAt} hasAddress={Boolean(order.email)} />
          </Rail>
        </div>
      )}

      {order && open && <ActionDialog key={open} action={open} order={order} busy={busy} problem={problem} onRun={(body) => run(open, body)} onClose={() => { if (!busy) { setOpen(null); setError(null); } }} />}
    </div>
  );
}

function ActionDialog({ action, order, busy, problem, onRun, onClose }: { action: Action; order: Order; busy: boolean; problem: React.ReactNode; onRun: (body: object) => void; onClose: () => void }) {
  const [text, setText] = useState({ method: "", carrier: "", trackingNumber: "", amount: order.refundable, reason: "" });
  const [restock, setRestock] = useState(true);
  const input = (f: keyof typeof text, maxLength: number) => ({ id: f, value: text[f], maxLength, autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setText({ ...text, [f]: e.target.value }) });

  const views: Partial<Record<Action, { title: string; button: string; body: object; fields: React.ReactNode }>> = {
    paid: {
      title: `Mark ${formatPrice(order.total, order.currency)} as paid`,
      button: "Mark as paid",
      body: { method: text.method },
      fields: (
        <Field label="Payment method" htmlFor="method" optional hint="For example cash or bank transfer.">
          <Input {...input("method", 60)} list="payment-methods" />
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
          <Field label="Carrier" htmlFor="carrier" optional><Input {...input("carrier", 60)} /></Field>
          <Field label="Tracking number" htmlFor="trackingNumber" optional><Input {...input("trackingNumber", 100)} /></Field>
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
            <Field label={`Amount (${order.currency})`} htmlFor="amount" hint={`Up to ${formatPrice(order.refundable, order.currency)}`}><Input {...input("amount", 14)} inputMode="decimal" /></Field>
            <Field label="Reason" htmlFor="reason" optional><Input {...input("reason", 500)} /></Field>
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
    <Dialog
      title={view.title}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} data-autofocus={action === "cancelled" || undefined} onClick={onClose}>{action === "cancelled" ? "Keep it" : "Cancel"}</Button>
          <Button type="submit" form="order-action" variant={action === "cancelled" ? "danger-solid" : "primary"} loading={busy}>{view.button}</Button>
        </>
      }
    >
      <form id="order-action" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onRun(view.body); }} noValidate>
        {problem}
        {view.fields}
      </form>
    </Dialog>
  );
}

function Items({ order, linkProducts }: { order: Order; linkProducts: boolean }) {
  const money = (value: string) => formatPrice(value, order.currency);
  const count = order.items.reduce((n, i) => n + i.quantity, 0);
  const rows: [string, string][] = [
    ["Products", money(order.subtotal)],
    ["Shipping", money(order.shippingCost)],
    ...(Number(order.discount) ? [["Discount", `−${money(order.discount)}`] as [string, string]] : []),
  ];
  return (
    <Panel>
      <PanelHeader title="Products" action={<span className="text-note leading-6 text-muted">{count.toLocaleString("en")} {count === 1 ? "item" : "items"}</span>} />
      <table className="mt-2 w-full text-sm">
        <thead className="border-y border-line-soft bg-canvas text-xs text-muted">
          <tr>
            <th scope="col" className="h-8 pl-5 pr-3 text-left font-medium">Product</th>
            <th scope="col" className="px-3 text-right font-medium max-sm:hidden">Price</th>
            <th scope="col" className="px-3 text-right font-medium">Qty</th>
            <th scope="col" className="pl-3 pr-5 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft align-top">
          {order.items.map((i) => {
            const name = [i.title, i.optionValues.join(" / ")].filter(Boolean).join(", ");
            return (
              <tr key={i.id}>
                <td className="w-full py-2.5 pl-5 pr-3">
                  {i.productId && linkProducts ? <Link href={`/catalog/${i.productId}`} className="font-medium [overflow-wrap:anywhere] hover:underline">{name}</Link> : <span className="font-medium [overflow-wrap:anywhere]">{name}</span>}
                  <span className="block break-all text-note text-muted">{i.sku}<span className="sm:hidden">, {money(i.unitPrice)} each</span></span>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right text-ink-soft max-sm:hidden">{money(i.unitPrice)}</td>
                <td className="px-3 py-2.5 text-right">{i.quantity}</td>
                <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-medium">{money(i.lineTotal)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="border-t border-line-soft px-5 py-4">
        <dl className="ml-auto max-w-[280px] space-y-1.5 text-sm tabular-nums">
          {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd>{value}</dd></div>)}
          <div className="flex justify-between gap-4 border-t border-line pt-2 font-semibold"><dt>Total</dt><dd>{money(order.total)}</dd></div>
          {order.refunds.length > 0 && <div className="flex justify-between gap-4"><dt className="text-muted">Refunded</dt><dd>−{money(order.refundedTotal)}</dd></div>}
        </dl>
      </div>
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
function eventsOf(o: Order): ActivityEvent[] {
  return [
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
}
