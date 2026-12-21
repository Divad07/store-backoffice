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
import type { Tag } from "@/lib/customers";
import { CHANNELS, orderError, type Order } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./order-badges";
import { TagsField } from "../customers/tags-field";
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

  /** Archiving changes nothing else, so it needs no dialog. */
  async function setArchived(archived: boolean) {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      await api("/orders/archive", { method: "POST", json: { ids: [order.id], archived } });
      setOrder(await api<Order>(`/orders/${order.id}`));
      toast(archived ? "Order archived." : "Order unarchived.");
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again.") });
    }
    setBusy(false);
  }

  const actions = order && canEdit ? actionsFor(order) : [];
  // Each step sits where it belongs: delivery steps under the products, payment under the totals,
  // and the rest (refund, return, cancel) at the top of the page.
  const fulfilSteps = actions.filter((a) => a.action === "shipped" || a.action === "delivered");
  const paySteps = actions.filter((a) => a.action === "paid");
  const otherSteps = actions.filter((a) => !fulfilSteps.includes(a) && !paySteps.includes(a));
  const step = ({ action, label, main }: (typeof actions)[number]) => (
    <Button
      key={action}
      type="button"
      variant={main ? "primary" : action === "cancelled" ? "danger" : "secondary"}
      disabled={busy}
      loading={busy && !open && action === "delivered"}
      // Delivered needs no details, so it happens straight away.
      onClick={() => { setError(null); if (action === "delivered") void run(action); else setOpen(action); }}
    >
      {label}
    </Button>
  );

  // An open dialog shows the message itself: the page is behind it.
  const problem = error && (
    <Alert tone="error">
      {error.text}
      {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
    </Alert>
  );

  return (
    <>
      <PageHeader
        title={order ? `#${order.number}` : "Order"}
        badges={order && <><PaymentBadge value={order.payment} /><FulfilmentBadge value={order.fulfilment} />{order.archivedAt && <Badge tone="subdued">Archived</Badge>}{!canEdit && <Badge>View only</Badge>}</>}
        description={order && `${formatDateTime(order.createdAt)} · ${CHANNELS[order.channel]}`}
        actions={order && (
          <>
            {otherSteps.map((a) => step({ ...a, main: false }))}
            <Button variant="secondary" asChild><a href={`/print/packing-slips?ids=${order.id}`} target="_blank" rel="noopener">Print packing slip</a></Button>
            {canEdit && <Button type="button" variant="secondary" disabled={busy} onClick={() => void setArchived(!order.archivedAt)}>{order.archivedAt ? "Unarchive" : "Archive"}</Button>}
          </>
        )}
      />

      {!open && problem}

      {!order ? (
        !error && <RecordSkeleton label="Loading order" />
      ) : (
        <div className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            <Items order={order} linkProducts={canView(me.permissions, "catalog")} steps={fulfilSteps.map(step)} />
            <Totals order={order} steps={paySteps.map(step)} />
            <Activity path={`/orders/${order.id}/notes`} initial={order.notes} events={eventsOf(order)} canEdit={canEdit} placeholder="Add a note, for example: asked for gift wrapping" />
          </div>

          <Rail>
            <RailSection title="Customer">
              <div className="space-y-0.5 break-words">
                <p>
                  {order.customerId && canView(me.permissions, "customers")
                    ? <Link href={`/customers/${order.customerId}`} className="text-primary hover:underline">{order.customerName}</Link>
                    : order.customerName}
                </p>
                <h3 className="pb-1 pt-3 text-sm font-semibold">Contact information</h3>
                {order.email ? <p><a href={`mailto:${order.email}`} className="text-primary hover:underline">{order.email}</a></p> : !order.phone && <p className="text-muted">No contact details</p>}
                {order.phone && <p><a href={`tel:${order.phone}`} className="hover:underline">{order.phone}</a></p>}
                <h3 className="pb-1 pt-3 text-sm font-semibold">Shipping address</h3>
                <Address order={order} />
              </div>
            </RailSection>
            <RailSection title="Shipping">
              <div className="space-y-2 break-words">
                {!order.carrier && !order.trackingNumber && <p className="text-muted">{order.shippingAddress ? "Not shipped yet." : "Picked up by the customer."}</p>}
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
            <OrderTags order={order} canEdit={canEdit} onSaved={setOrder} />
            <OrderEmails orderId={order.id} version={order.updatedAt} hasAddress={Boolean(order.email)} />
          </Rail>
        </div>
      )}

      {order && open && <ActionDialog key={open} action={open} order={order} busy={busy} problem={problem} onRun={(body) => run(open, body)} onClose={() => { if (!busy) { setOpen(null); setError(null); } }} />}
    </>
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

/** The products, under a strip that says where the order stands. Delivery steps sit at the foot. */
function Items({ order, linkProducts, steps }: { order: Order; linkProducts: boolean; steps: React.ReactNode[] }) {
  const money = (value: string) => formatPrice(value, order.currency);
  const count = order.items.reduce((n, i) => n + i.quantity, 0);
  const waiting = order.fulfilment === "unfulfilled";
  return (
    <Panel className="overflow-hidden">
      <header className={cn("flex flex-wrap items-center gap-2 border-b px-4 py-3", waiting ? "border-[#f5e6a3] bg-warning-tint" : "border-line-soft")}>
        <FulfilmentBadge value={order.fulfilment} />
        <h2 className="text-sm font-semibold">{count.toLocaleString("en")} {count === 1 ? "item" : "items"}</h2>
        <span className="ml-auto text-sm text-muted">{order.shippingAddress ? "Delivery" : "Pickup"}</span>
      </header>
      <ul className="divide-y divide-line-soft px-4 py-1.5">
        {order.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {i.productId && linkProducts ? <Link href={`/catalog/${i.productId}`} className="font-medium text-primary [overflow-wrap:anywhere] hover:underline">{i.title}</Link> : <span className="font-medium [overflow-wrap:anywhere]">{i.title}</span>}
              <span className="break-all text-muted">{[i.optionValues.join(" / "), `SKU ${i.sku}`].filter(Boolean).join(" · ")}</span>
            </div>
            <span className="whitespace-nowrap text-muted tabular-nums">{money(i.unitPrice)} × {i.quantity}</span>
            <span className="w-20 whitespace-nowrap text-right tabular-nums">{money(i.lineTotal)}</span>
          </li>
        ))}
      </ul>
      {steps.length > 0 && <footer className="flex flex-wrap justify-end gap-2 border-t border-line-soft px-4 py-3">{steps}</footer>}
    </Panel>
  );
}

/** What the order costs and what was paid. Marking it paid happens here. */
function Totals({ order, steps }: { order: Order; steps: React.ReactNode[] }) {
  const money = (value: string) => formatPrice(value, order.currency);
  const count = order.items.reduce((n, i) => n + i.quantity, 0);
  const row = (label: string, value: string, detail?: string | null) => (
    <div key={label} className="flex justify-between gap-3 py-1">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right tabular-nums">{detail && <span className="mr-3 text-muted">{detail}</span>}{value}</dd>
    </div>
  );
  return (
    <Panel className="overflow-hidden">
      <div className="p-4">
        <h2 className="mb-3"><PaymentBadge value={order.payment} /></h2>
        <dl className="text-sm">
          {row("Subtotal", money(order.subtotal), `${count.toLocaleString("en")} ${count === 1 ? "item" : "items"}`)}
          {row("Shipping", money(order.shippingCost), order.shippingAddress ? null : "Pickup")}
          {Number(order.discount) > 0 && row("Discount", `−${money(order.discount)}`, order.affiliate?.code)}
          <div className="mt-1.5 flex justify-between border-t border-line-soft pb-1 pt-2 font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(order.total)}</dd></div>
          {row("Paid by customer", order.paidAt ? money(order.total) : money("0"), order.paidAt ? order.paymentMethod : null)}
          {order.refunds.length > 0 && row("Refunded", `−${money(order.refundedTotal)}`)}
        </dl>
      </div>
      {steps.length > 0 && <footer className="flex flex-wrap justify-end gap-2 border-t border-line-soft px-4 py-3">{steps}</footer>}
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

/** Tags save as soon as one is added or removed. */
function OrderTags({ order, canEdit, onSaved }: { order: Order; canEdit: boolean; onSaved: (order: Order) => void }) {
  const [used, setUsed] = useState<Tag[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (canEdit) api<Tag[]>("/orders/tags").then(setUsed).catch(() => undefined);
  }, [canEdit]);

  async function save(tags: string[]) {
    setSaving(true);
    setError(null);
    try {
      onSaved(await api<Order>(`/orders/${order.id}/tags`, { method: "PUT", json: { tags, updatedAt: order.updatedAt } }));
    } catch (err) {
      setError(orderError(err, "The tags couldn't be saved. Try again."));
    }
    setSaving(false);
  }

  return (
    <RailSection title="Tags">
      {canEdit ? (
        <TagsField tags={order.tags} used={used} onChange={(tags) => void save(tags)} listId="order-tags" placeholder="Add a tag, like Gift" disabled={saving} />
      ) : order.tags.length ? (
        <ul className="flex flex-wrap gap-1.5">{order.tags.map((t) => <li key={t}><Badge>{t}</Badge></li>)}</ul>
      ) : (
        <p className="text-muted">No tags.</p>
      )}
      {error && <p className="mt-2 text-note text-danger" role="alert">{error}</p>}
    </RailSection>
  );
}
