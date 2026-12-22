"use client";

import { Image as ImageIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Activity, type ActivityEvent } from "@/components/activity";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Textarea } from "@/components/ui/form";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Panel, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { formatPrice, imageUrl } from "@/lib/catalog";
import { countryName } from "@/lib/countries";
import type { Tag } from "@/lib/customers";
import type { EmailSummary } from "@/lib/emails";
import { FROM, orderError, type Channel, type CustomerOrders, type Order } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { RETURN_STATUSES } from "@/lib/returns";
import type { ShippingOptions } from "@/lib/shipping";
import { cn, formatPlaced } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./order-badges";
import { AddressFields, emptyAddress, toDraft, toJson } from "../customers/addresses-editor";
import { TagsField } from "../customers/tags-field";
import { OrderEdit } from "./order-edit";
import { OrderEmails } from "./order-emails";

type Editing = "note" | "contact" | "contents";
const SAVED: Record<Editing, string> = { note: "Note saved.", contact: "Customer details saved.", contents: "Order saved." };

type Action = "hold" | "release" | "paid" | "shipped" | "delivered" | "returned" | "refunds" | "cancelled";
const DONE: Record<Action, string> = {
  hold: "Order put on hold.",
  release: "Hold released.",
  paid: "Marked as paid.",
  shipped: "Marked as fulfilled.",
  delivered: "Marked as delivered.",
  returned: "Marked as returned.",
  refunds: "Refund recorded.",
  cancelled: "Order cancelled. Its products are back in stock.",
};

/** Where the order came from, as the end of a sentence. */
const PLACED: Record<Channel, string> = { online_store: "on the Online store", instagram: "on Instagram", phone: "by phone", in_person: "in person" };
const itemsText = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "item" : "items"}`;

/** The steps that make sense now. The API checks the same rules. */
function actionsFor(o: Order): { action: Action; label: string; main?: boolean }[] {
  const gone = o.fulfilment === "shipped" || o.fulfilment === "delivered";
  // Products that came back with a return go back in stock there: marking the whole order would do it twice.
  const inReturn = o.returns.some((r) => r.status !== "rejected" && r.status !== "cancelled");
  const closed = o.fulfilment === "cancelled" || o.fulfilment === "returned";
  const refundable = Number(o.refundable) > 0;
  const waiting = o.fulfilment === "unfulfilled" && !o.heldAt;
  return [
    ...(o.payment === "pending" && !closed ? [{ action: "paid" as const, label: "Mark as paid", main: true }] : []),
    ...(o.heldAt ? [{ action: "release" as const, label: "Release hold", main: true }] : []),
    ...(waiting ? [{ action: "hold" as const, label: "Hold fulfillment" }] : []),
    ...(waiting && o.shippingAddress ? [{ action: "shipped" as const, label: "Mark as fulfilled", main: true }] : []),
    ...(o.fulfilment === "shipped" ? [{ action: "delivered" as const, label: "Mark as delivered", main: true }] : []),
    ...(waiting && !o.shippingAddress ? [{ action: "delivered" as const, label: "Mark as picked up", main: true }] : []),
    ...(refundable ? [{ action: "refunds" as const, label: "Refund" }] : []),
    ...(gone && !inReturn ? [{ action: "returned" as const, label: "Mark as returned" }] : []),
    ...(o.fulfilment === "unfulfilled" && !refundable ? [{ action: "cancelled" as const, label: "Cancel order" }] : []),
  ];
}

export function OrderDetail({ orderId }: { orderId: string }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "orders");
  const canEdit = me.permissions.orders === "edit";

  const [order, setOrder] = useState<Order | null>(null);
  const [open, setOpen] = useState<Action | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [emails, setEmails] = useState<EmailSummary[] | null>(null);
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

  /** The note, the contact details and the contents: saved from their own dialog. */
  async function save(what: Editing, body: object) {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await api<Order>(`/orders/${order.id}/${what}`, { method: "PUT", json: { ...body, updatedAt: order.updatedAt } }));
      setEditing(null);
      toast(SAVED[what]);
    } catch (err) {
      setError({ text: orderError(err, "That couldn't be saved. Try again."), reload: err instanceof ApiError && err.code === "ORDER_CHANGED" });
    }
    setBusy(false);
  }
  const edit = (what: Editing) => { setError(null); setEditing(what); };
  const closeEdit = () => { if (!busy) { setEditing(null); setError(null); } };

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
  /** Returns live under Support. */
  const startsReturns = me.permissions.support === "edit";
  // Each step sits where it belongs: delivery steps under the products, payment under the totals,
  // refunds at the top of the page, and what is rarely needed (return, cancel) under "More actions".
  const fulfilSteps = actions.filter((a) => ["hold", "release", "shipped", "delivered"].includes(a.action));
  const paySteps = actions.filter((a) => a.action === "paid");
  const refundSteps = actions.filter((a) => a.action === "refunds");
  const rareSteps = actions.filter((a) => a.action === "returned" || a.action === "cancelled");
  const step = ({ action, label, main }: (typeof actions)[number]) => (
    <Button
      key={action}
      type="button"
      variant={main ? "primary" : "secondary"}
      disabled={busy}
      loading={busy && !open && !editing && (action === "delivered" || action === "release")}
      // These need no details, so they happen straight away.
      onClick={() => { setError(null); if (action === "delivered" || action === "release") void run(action); else setOpen(action); }}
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
        badges={order && <><PaymentBadge value={order.payment} /><FulfilmentBadge value={order.fulfilment} held={Boolean(order.heldAt)} />{order.archivedAt && <Badge tone="subdued">Archived</Badge>}{!canEdit && <Badge>View only</Badge>}</>}
        description={order && `${formatPlaced(order.createdAt)} ${FROM[order.channel]}`}
        actions={order && (
          <>
            {refundSteps.map(step)}
            {canEdit && order.fulfilment === "unfulfilled" && <Button type="button" variant="secondary" disabled={busy} onClick={() => edit("contents")}>Edit</Button>}
            <Menu trigger={<Button type="button" variant="secondary" disabled={busy}>More actions</Button>}>
              <MenuItem asChild><a href={`/print/packing-slips?ids=${order.id}`} target="_blank" rel="noopener">Print packing slip</a></MenuItem>
              <MenuItem asChild><a href={`/print/invoices?ids=${order.id}`} target="_blank" rel="noopener">Print invoice</a></MenuItem>
              {order.shippingAddress && order.fulfilment !== "cancelled" && (
                <MenuItem asChild><a href={`/print/shipping-labels?ids=${order.id}`} target="_blank" rel="noopener">Print shipping label</a></MenuItem>
              )}
              {canEdit && <MenuItem onSelect={() => void setArchived(!order.archivedAt)}>{order.archivedAt ? "Unarchive" : "Archive"}</MenuItem>}
              {startsReturns && (order.fulfilment === "shipped" || order.fulfilment === "delivered") && <MenuItem asChild><Link href={`/support/returns/new?order=${order.id}`}>Start a return</Link></MenuItem>}
              {rareSteps.length > 0 && <MenuSeparator />}
              {rareSteps.map((a) => <MenuItem key={a.action} danger={a.action === "cancelled"} onSelect={() => { setError(null); setOpen(a.action); }}>{a.label}</MenuItem>)}
            </Menu>
          </>
        )}
      />

      {!open && !editing && problem}

      {!order ? (
        !error && <RecordSkeleton label="Loading order" />
      ) : (
        <div className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            <Items order={order} linkProducts={canView(me.permissions, "catalog")} steps={fulfilSteps.map(step)} />
            <Totals order={order} steps={paySteps.map(step)} />
            <Activity path={`/orders/${order.id}/notes`} initial={order.notes} events={eventsOf(order, emails)} canEdit={canEdit} />
          </div>

          <Rail>
            <RailSection title="Notes" action={canEdit && <EditButton label="Edit note" onClick={() => edit("note")} />}>
              {order.note ? <p className="whitespace-pre-wrap break-words text-muted">{order.note}</p> : <p className="text-muted">No notes.</p>}
            </RailSection>
            <CustomerCard order={order} onEdit={canEdit ? () => edit("contact") : undefined} />
            <OrderTags order={order} canEdit={canEdit} onSaved={setOrder} />
            {(order.returns.length > 0 || (startsReturns && (order.fulfilment === "shipped" || order.fulfilment === "delivered"))) && (
              <RailSection title="Returns" action={startsReturns && (order.fulfilment === "shipped" || order.fulfilment === "delivered") && <Button asChild variant="plain"><Link href={`/support/returns/new?order=${order.id}`}>Start a return</Link></Button>}>
                {order.returns.length ? (
                  <ul className="space-y-1.5">
                    {order.returns.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2">
                        {canView(me.permissions, "support") ? <Link href={`/support/returns/${r.id}`} className="text-primary underline hover:text-primary-strong">RMA-{r.number}</Link> : <span>RMA-{r.number}</span>}
                        <Badge tone={RETURN_STATUSES[r.status].tone} dot>{RETURN_STATUSES[r.status].label}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-muted">No returns.</p>}
              </RailSection>
            )}
            {(order.carrier || order.trackingNumber) && (
              <RailSection title="Shipping">
                <dl className="space-y-0.5">
                  {order.carrier && <div className="flex gap-2"><dt className="text-muted">Carrier</dt><dd className="min-w-0 break-words">{order.carrier}</dd></div>}
                  {order.trackingNumber && <div className="flex gap-2"><dt className="text-muted">Tracking</dt><dd className="min-w-0 break-all">{order.trackingNumber}</dd></div>}
                </dl>
              </RailSection>
            )}
            {order.affiliate && (
              <RailSection title="Affiliate">
                {!order.affiliate.code
                  ? <p className="text-muted">Deleted affiliate</p>
                  : canView(me.permissions, "marketing")
                    ? <Link href={`/marketing/affiliates/${order.affiliate.id}`} className="font-medium text-primary hover:underline">{order.affiliate.code}</Link>
                    : <p className="font-medium">{order.affiliate.code}</p>}
              </RailSection>
            )}
            <OrderEmails orderId={order.id} version={order.updatedAt} hasAddress={Boolean(order.email)} emails={emails} onLoaded={setEmails} />
          </Rail>
        </div>
      )}

      {order && editing === "note" && <NoteDialog order={order} busy={busy} problem={problem} onSave={(body) => save("note", body)} onClose={closeEdit} />}
      {order && editing === "contact" && <ContactDialog order={order} busy={busy} problem={problem} onSave={(body) => save("contact", body)} onClose={closeEdit} />}
      {order && editing === "contents" && <OrderEdit order={order} busy={busy} problem={problem} onSave={(body) => save("contents", body)} onClose={closeEdit} />}
      {order && open && <ActionDialog key={open} action={open} order={order} busy={busy} problem={problem} onRun={(body) => run(open, body)} onClose={() => { if (!busy) { setOpen(null); setError(null); } }} />}
    </>
  );
}

function ActionDialog({ action, order, busy, problem, onRun, onClose }: { action: Action; order: Order; busy: boolean; problem: React.ReactNode; onRun: (body: object) => void; onClose: () => void }) {
  const [text, setText] = useState({ method: "", carrier: "", trackingNumber: "", amount: order.refundable, reason: "" });
  const [restock, setRestock] = useState(true);
  // The carriers from Settings → Shipping, offered as the person types.
  const [carriers, setCarriers] = useState<string[]>([]);
  useEffect(() => {
    if (action === "shipped") api<ShippingOptions>("/shipping/options").then((o) => setCarriers(o.carriers)).catch(() => setCarriers([]));
  }, [action]);
  // The payment methods from Settings → Payments, offered the same way.
  const [methods, setMethods] = useState<string[]>([]);
  useEffect(() => {
    if (action === "paid") api<{ paymentMethods: string[] }>("/store-settings/order-options").then((o) => setMethods(o.paymentMethods)).catch(() => setMethods([]));
  }, [action]);
  const input = (f: keyof typeof text, maxLength: number) => ({ id: f, value: text[f], maxLength, autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setText({ ...text, [f]: e.target.value }) });

  const views: Partial<Record<Action, { title: string; button: string; body: object; fields: React.ReactNode }>> = {
    paid: {
      title: `Mark ${formatPrice(order.total, order.currency)} as paid`,
      button: "Mark as paid",
      body: { method: text.method },
      fields: (
        <Field label="Payment method" htmlFor="method" optional hint={methods.length ? `For example ${methods.slice(0, 2).join(" or ").toLowerCase()}. You can type another.` : "For example cash or bank transfer."}>
          <Input {...input("method", 60)} list="payment-methods" />
          <datalist id="payment-methods">{methods.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
      ),
    },
    hold: {
      title: "Hold fulfillment",
      button: "Hold fulfillment",
      body: { reason: text.reason },
      fields: (
        <>
          <p className="text-sm text-ink-soft">The order can&apos;t be fulfilled until someone releases the hold. Its products stay reserved.</p>
          <Field label="Reason" htmlFor="reason" optional hint="Only staff see it."><Input {...input("reason", 200)} /></Field>
        </>
      ),
    },
    shipped: {
      title: "Mark as fulfilled",
      button: "Mark as fulfilled",
      body: { carrier: text.carrier, trackingNumber: text.trackingNumber },
      fields: (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Carrier" htmlFor="carrier" optional>
            <Input {...input("carrier", 60)} list="carriers" />
            <datalist id="carriers">{carriers.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Tracking number" htmlFor="trackingNumber" optional><Input {...input("trackingNumber", 100)} /></Field>
          <p className="text-sm text-muted sm:col-span-2">The order moves to In transit. Mark it as delivered when it arrives.</p>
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

const EditButton = ({ label, onClick, children = "Edit" }: { label: string; onClick: () => void; children?: string }) => (
  <Button type="button" variant="plain" aria-label={label} onClick={onClick}>{children}</Button>
);

/** Who bought it and where it goes. */
function CustomerCard({ order, onEdit }: { order: Order; onEdit?: () => void }) {
  const { me } = useSession();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    setCount(null);
    if (!order.customerId) return;
    let current = true;
    // Only an extra: without it the card is still complete.
    api<CustomerOrders>(`/orders/by-customer/${order.customerId}`).then((c) => { if (current) setCount(c.count); }).catch(() => undefined);
    return () => { current = false; };
  }, [order.customerId]);

  return (
    <RailSection title="Customer" action={onEdit && <EditButton label="Edit customer details" onClick={onEdit} />}>
      <div className="space-y-0.5 break-words">
        <p>
          {order.customerId && canView(me.permissions, "customers")
            ? <Link href={`/customers/${order.customerId}`} className="text-primary underline hover:text-primary-strong">{order.customerName}</Link>
            : order.customerName}
        </p>
        {count !== null && <p className="text-muted">{count.toLocaleString("en")} {count === 1 ? "order" : "orders"}</p>}
        <h3 className="pb-0.5 pt-2.5 text-sm font-semibold">Contact information</h3>
        {order.email ? <p><a href={`mailto:${order.email}`} className="text-primary underline hover:text-primary-strong">{order.email}</a></p> : !order.phone && <p className="text-muted">No contact details</p>}
        {order.phone && <p><a href={`tel:${order.phone}`} className="hover:underline">{order.phone}</a></p>}
        <h3 className="pb-0.5 pt-2.5 text-sm font-semibold">Shipping address</h3>
        <Address order={order} />
        <h3 className="pb-0.5 pt-2.5 text-sm font-semibold">Billing address</h3>
        {order.billingAddress
          ? <AddressLines address={order.billingAddress} name={order.customerName} />
          : <p className="text-muted">{order.shippingAddress ? "Same as shipping address" : "None"}</p>}
      </div>
    </RailSection>
  );
}

interface EditProps { order: Order; busy: boolean; problem: React.ReactNode; onSave: (body: object) => void; onClose: () => void }

const EditFooter = ({ busy, onClose }: { busy: boolean; onClose: () => void }) => (
  <>
    <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
    <Button type="submit" form="order-edit" loading={busy}>Save</Button>
  </>
);

function NoteDialog({ order, busy, problem, onSave, onClose }: EditProps) {
  const [note, setNote] = useState(order.note ?? "");
  return (
    <Dialog title="Edit note" onClose={onClose} footer={<EditFooter busy={busy} onClose={onClose} />}>
      <form id="order-edit" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ note }); }} noValidate>
        {problem}
        <Field label="Note" htmlFor="order-note" hint="Only staff see it. It is part of the customer's data export.">
          <Textarea id="order-note" rows={4} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function ContactDialog({ order, busy, problem, onSave, onClose }: EditProps) {
  const [contact, setContact] = useState({ name: order.customerName, email: order.email ?? "", phone: order.phone ?? "" });
  // Fixed once the order has left; a pickup has none.
  const [address, setAddress] = useState(() => (order.shippingAddress && order.fulfilment === "unfulfilled" ? toDraft(order.shippingAddress) : null));
  const [billing, setBilling] = useState(() => (order.billingAddress ? toDraft(order.billingAddress) : null));
  const input = (f: keyof typeof contact, maxLength: number) => ({ id: `contact-${f}`, value: contact[f], maxLength, autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setContact({ ...contact, [f]: e.target.value }) });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    onSave({ ...contact, ...(address && { shippingAddress: toJson(address) }), billingAddress: billing && toJson(billing) });
  }

  return (
    <Dialog title="Edit customer details" description="Changes this order only, not the customer's own record." size="md" onClose={onClose} footer={<EditFooter busy={busy} onClose={onClose} />}>
      <form id="order-edit" className="space-y-4" onSubmit={submit} noValidate>
        {problem}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="contact-name" required className="sm:col-span-2"><Input {...input("name", 120)} /></Field>
          <Field label="Email" htmlFor="contact-email"><Input {...input("email", 254)} type="email" /></Field>
          <Field label="Phone" htmlFor="contact-phone"><Input {...input("phone", 40)} type="tel" /></Field>
        </div>
        {address ? (
          <>
            <h3 className="border-t border-line-soft pt-4 text-section">Shipping address</h3>
            <AddressFields address={address} onChange={(patch) => setAddress({ ...address, ...patch })} />
          </>
        ) : order.shippingAddress && <p className="text-sm text-muted">The shipping address can&apos;t change any more: the order is no longer waiting to be shipped.</p>}
        <h3 className="border-t border-line-soft pt-4 text-section">Billing address</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={billing !== null} onChange={(e) => setBilling(e.target.checked ? emptyAddress(order.shippingAddress?.country) : null)} />
          {order.shippingAddress ? "Different from the shipping address" : "Add a billing address"}
        </label>
        {billing && <AddressFields address={billing} onChange={(patch) => setBilling({ ...billing, ...patch })} />}
      </form>
    </Dialog>
  );
}

/** The products, under a strip that says where the order stands. Delivery steps sit at the foot. */
function Items({ order, linkProducts, steps }: { order: Order; linkProducts: boolean; steps: React.ReactNode[] }) {
  const { me } = useSession();
  const money = (value: string) => formatPrice(value, order.currency);
  const waiting = order.fulfilment === "unfulfilled";
  return (
    <Panel className="overflow-hidden">
      <header className={cn("flex flex-wrap items-center gap-2 border-b px-4 py-3", waiting ? "border-[#f5e6a3] bg-warning-tint" : "border-line-soft")}>
        <FulfilmentBadge value={order.fulfilment} held={Boolean(order.heldAt)} />
        <h2 className="text-sm font-semibold">{itemsText(order.itemCount)}</h2>
        <span className="ml-auto text-sm text-muted">{!order.shippingAddress ? "Pickup" : me.shipsFrom ? `Ships from: ${me.shipsFrom}` : "Delivery"}</span>
      </header>
      {order.heldAt && order.holdReason && <p className="break-words border-b border-line-soft px-4 py-2.5 text-sm"><span className="font-semibold">On hold:</span> {order.holdReason}</p>}
      <ul className="divide-y divide-line-soft px-4 py-1.5">
        {order.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-control bg-canvas shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {i.imageId && linkProducts ? <img src={imageUrl(i.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              {i.productId && linkProducts ? <Link href={`/catalog/${i.productId}`} className="font-medium text-primary underline [overflow-wrap:anywhere] hover:text-primary-strong">{i.title}</Link> : <span className="font-medium [overflow-wrap:anywhere]">{i.title}</span>}
              <span className="text-muted [overflow-wrap:anywhere]">{[i.optionValues.join(" / "), `SKU ${i.sku}`].filter(Boolean).join(" · ")}</span>
              <span className="text-muted tabular-nums sm:hidden">{money(i.unitPrice)} × {i.quantity}</span>
            </div>
            <span className="whitespace-nowrap text-muted tabular-nums max-sm:hidden">{money(i.unitPrice)} × {i.quantity}</span>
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
  const row = (label: string, value: string, detail?: string | null) => (
    <div key={label} className="flex justify-between gap-3 py-1">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right tabular-nums">{detail && <span className="mr-3">{detail}</span>}{value}</dd>
    </div>
  );
  return (
    <Panel className="overflow-hidden">
      <div className="p-4">
        <h2 className="mb-3"><PaymentBadge value={order.payment} /></h2>
        <dl className="text-sm">
          {row("Subtotal", money(order.subtotal), itemsText(order.itemCount))}
          {row("Shipping", money(order.shippingCost), order.shippingAddress ? order.shippingMethod : "Pickup")}
          {Number(order.discount) > 0 && row("Discount", `−${money(order.discount)}`, [order.affiliate?.code, order.discountCode?.code].filter(Boolean).join(", "))}
          {order.tax && row("Taxes", money(order.tax.amount), `${order.tax.name} ${order.tax.rate}%, included`)}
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
  return <AddressLines address={a} name={order.customerName} />;
}

function AddressLines({ address: a, name }: { address: NonNullable<Order["shippingAddress"]>; name: string }) {
  return (
    <address className="not-italic leading-relaxed">
      {[a.recipient ?? name, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, countryName(a.country)]
        .filter(Boolean)
        .map((line, i) => <span key={i} className="block">{line}</span>)}
    </address>
  );
}

/** What happened so far, oldest first. */
function eventsOf(o: Order, emails: EmailSummary[] | null): ActivityEvent[] {
  return [
    { at: o.createdAt, label: `${o.customerName} placed this order ${PLACED[o.channel]}.` },
    { at: o.paidAt, label: `Payment of ${formatPrice(o.total, o.currency)} was recorded.`, detail: o.paymentMethod },
    ...(emails ?? []).map((e) => ({ at: e.sentAt, label: `“${e.name}” email sent to ${e.toEmail ?? "the customer"}.` })),
    { at: o.heldAt, label: "The order was put on hold.", detail: o.holdReason },
    { at: o.shippedAt, label: "The order was shipped.", detail: [o.carrier, o.trackingNumber].filter(Boolean).join(", ") },
    { at: o.deliveredAt, label: o.shippedAt ? "The order was delivered." : "The order was picked up." },
    { at: o.returnedAt, label: o.returns.some((r) => r.status === "received" || r.status === "closed") ? "Every product came back: the order was returned." : "The order was returned." },
    { at: o.cancelledAt, label: "The order was cancelled." },
    ...o.refunds.map((r) => ({ at: r.createdAt, label: `A refund of ${formatPrice(r.amount, o.currency)} was recorded.`, detail: [r.reason, r.by && `by ${r.by}`].filter(Boolean).join(", ") })),
  ]
    .filter((e): e is { at: string; label: string; detail?: string | null } => Boolean(e.at))
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Tags save as soon as one is added or removed. */
function OrderTags({ order, canEdit, onSaved }: { order: Order; canEdit: boolean; onSaved: (order: Order) => void }) {
  const [used, setUsed] = useState<Tag[]>([]);
  const [managing, setManaging] = useState(false);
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
    <RailSection title="Tags" action={canEdit && <EditButton label={managing ? "Finish managing tags" : "Manage tags"} onClick={() => setManaging(!managing)}>{managing ? "Done" : "Manage"}</EditButton>}>
      {managing ? (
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
