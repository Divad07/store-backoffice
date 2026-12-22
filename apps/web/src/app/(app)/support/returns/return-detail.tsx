"use client";

import { Image as ImageIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, type ActivityEvent } from "@/components/activity";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { formatPrice, imageUrl } from "@/lib/catalog";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { isOpenReturn, RESOLUTIONS, RETURN_REASONS, returnName, type Return, type ReturnResolution } from "@/lib/returns";
import type { ShippingOptions } from "@/lib/shipping";
import { formatPlaced } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "../../orders/order-badges";
import { ReturnBadge } from "./return-list";

const link = "text-primary underline hover:text-primary-strong";

type Action = "approved" | "rejected" | "received" | "closed" | "cancelled" | "details";
const DONE: Record<Action, string> = {
  approved: "Return approved.",
  rejected: "Return rejected.",
  received: "Return received.",
  closed: "Return closed.",
  cancelled: "Return cancelled.",
  details: "Return saved.",
};

/** One return: what comes back and why, where it stands, and the next step. */
export function ReturnDetail({ returnId }: { returnId: string }) {
  const { me } = useSession();
  const toast = useToast();
  const allowed = canView(me.permissions, "support");
  const canEdit = me.permissions.support === "edit";
  /** Receiving puts products back in stock, and a refund is recorded on the order. */
  const changesOrders = me.permissions.orders === "edit";
  const [ret, setRet] = useState<Return | null>(null);
  const [open, setOpen] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<Return>(`/support/returns/${returnId}`)
      .then(setRet)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: orderError(e, "The return couldn't load. Try again."), reload: true })));
  }, [returnId, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="support" />;
  if (missing) return <PageMessage title="This return doesn't exist" href="/support/returns" link="Back to returns">Check the link, or look for the return in the list.</PageMessage>;

  async function run(action: Action, body: object = {}) {
    if (!ret) return;
    setBusy(true);
    setError(null);
    try {
      const path = action === "details" ? "" : `/${action}`;
      setRet(await api<Return>(`/support/returns/${ret.id}${path}`, { method: action === "details" ? "PUT" : "POST", json: { ...body, updatedAt: ret.updatedAt } }));
      setOpen(null);
      toast(DONE[action]);
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && (err.code === "RETURN_CHANGED" || err.code === "NOT_POSSIBLE") });
    }
    setBusy(false);
  }
  const show = (action: Action) => { setError(null); setOpen(action); };

  // An open dialog shows the message itself: the page is behind it.
  const problem = error && (
    <Alert tone="error">
      {error.text}
      {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
    </Alert>
  );

  const s = ret?.status;
  const waiting = s === "requested" || s === "approved";
  const settleLater = s === "received";

  return (
    <>
      <PageHeader
        title={ret ? returnName(ret) : "Return"}
        badges={ret && <><ReturnBadge value={ret.status} />{ret.resolution && ret.resolution !== "none" && <Badge>{RESOLUTIONS[ret.resolution].label}</Badge>}{!canEdit && <Badge>View only</Badge>}</>}
        description={ret && `Order #${ret.order.number}, requested ${formatPlaced(ret.createdAt)}`}
        actions={ret && canEdit && isOpenReturn(ret.status) && (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => show("details")}>Edit</Button>
            {waiting && (
              <Menu trigger={<Button type="button" variant="secondary" disabled={busy}>More actions</Button>}>
                <MenuItem onSelect={() => show("closed")}>Settle without the products</MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => show("rejected")}>Reject return</MenuItem>
                <MenuItem danger onSelect={() => show("cancelled")}>Cancel return</MenuItem>
              </Menu>
            )}
            {s === "requested" && <Button type="button" variant="secondary" disabled={busy || !changesOrders} title={changesOrders ? undefined : "Your role can't change orders"} onClick={() => show("received")}>Mark as received</Button>}
            {s === "requested" && <Button type="button" disabled={busy} onClick={() => show("approved")}>Approve</Button>}
            {s === "approved" && <Button type="button" disabled={busy || !changesOrders} title={changesOrders ? undefined : "Your role can't change orders"} onClick={() => show("received")}>Mark as received</Button>}
            {settleLater && <Button type="button" disabled={busy} onClick={() => show("closed")}>Close return</Button>}
          </>
        )}
      />

      {!open && problem}

      {!ret ? (
        !error && <RecordSkeleton label="Loading return" />
      ) : (
        <div className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            {canEdit && !changesOrders && (s === "approved" || s === "requested") && <Alert tone="info">Your role can&apos;t change orders, so someone else marks it as received: that puts products back in stock.</Alert>}
            <Items ret={ret} linkProducts={canView(me.permissions, "catalog")} />
            <Activity path={`/support/returns/${ret.id}/notes`} initial={ret.notes} events={eventsOf(ret)} canEdit={canEdit} />
          </div>

          <Rail>
            <RailSection title="Customer">
              <div className="space-y-0.5 break-words">
                <p>{ret.customer.id && canView(me.permissions, "customers") ? <Link href={`/customers/${ret.customer.id}`} className={link}>{ret.customer.name}</Link> : ret.customer.name}</p>
                {ret.customer.email ? <p><a href={`mailto:${ret.customer.email}?subject=${encodeURIComponent(`Your return ${returnName(ret)}`)}`} className={link}>{ret.customer.email}</a></p> : <p className="text-muted">No email address: they get no emails about it.</p>}
                {ret.customer.phone && <p><a href={`tel:${ret.customer.phone}`} className="hover:underline">{ret.customer.phone}</a></p>}
              </div>
            </RailSection>
            <RailSection title="Order">
              <p className="mb-2">{canView(me.permissions, "orders") ? <Link href={`/orders/${ret.order.id}`} className={link}>#{ret.order.number}</Link> : `#${ret.order.number}`}</p>
              <div className="flex flex-wrap gap-1"><PaymentBadge value={ret.order.payment} /><FulfilmentBadge value={ret.order.fulfilment} held={false} /></div>
            </RailSection>
            {ret.ticket && (
              <RailSection title="Ticket">
                <Link href={`/support/${ret.ticket.id}`} className={link}>T-{ret.ticket.number}</Link>
                <p className="break-words text-muted">{ret.ticket.subject}</p>
              </RailSection>
            )}
            <RailSection title="What the customer said">
              {ret.customerNote ? <p className="whitespace-pre-wrap break-words text-muted">{ret.customerNote}</p> : <p className="text-muted">Nothing written down.</p>}
            </RailSection>
            {(ret.carrier || ret.trackingNumber) && (
              <RailSection title="Coming back by">
                <dl className="space-y-0.5">
                  {ret.carrier && <div className="flex gap-2"><dt className="text-muted">Carrier</dt><dd className="min-w-0 break-words">{ret.carrier}</dd></div>}
                  {ret.trackingNumber && <div className="flex gap-2"><dt className="text-muted">Tracking</dt><dd className="min-w-0 break-all">{ret.trackingNumber}</dd></div>}
                </dl>
              </RailSection>
            )}
            {ret.decisionNote && (
              <RailSection title="Message to the customer">
                <p className="whitespace-pre-wrap break-words text-muted">{ret.decisionNote}</p>
              </RailSection>
            )}
            {ret.resolution && (
              <RailSection title="Outcome">
                <p className="font-medium">{RESOLUTIONS[ret.resolution].label}</p>
                {ret.refund && <p className="text-muted">{formatPrice(ret.refund.amount, ret.order.currency)} refunded on the order</p>}
                {ret.resolutionNote && <p className="whitespace-pre-wrap break-words text-muted">{ret.resolutionNote}</p>}
              </RailSection>
            )}
          </Rail>
        </div>
      )}

      {ret && open && <ActionDialog key={open} action={open} ret={ret} busy={busy} problem={problem} canRefund={changesOrders} onRun={(body) => void run(open, body)} onClose={() => { if (!busy) { setOpen(null); setError(null); } }} />}
    </>
  );
}

/** The products that come back, with what arrived once it is known. */
function Items({ ret, linkProducts }: { ret: Return; linkProducts: boolean }) {
  const money = (value: string) => formatPrice(value, ret.order.currency);
  const units = ret.items.reduce((n, i) => n + (i.received ?? i.quantity), 0);
  return (
    <Panel className="overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
        <ReturnBadge value={ret.status} />
        <h2 className="text-sm font-semibold">{units.toLocaleString("en")} {units === 1 ? "item" : "items"}</h2>
      </header>
      <ul className="divide-y divide-line-soft px-4 py-1.5">
        {ret.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-control bg-canvas shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {i.imageId && linkProducts ? <img src={imageUrl(i.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              {i.productId && linkProducts ? <Link href={`/catalog/${i.productId}`} className="font-medium text-primary underline [overflow-wrap:anywhere] hover:text-primary-strong">{i.title}</Link> : <span className="font-medium [overflow-wrap:anywhere]">{i.title}</span>}
              <span className="text-muted [overflow-wrap:anywhere]">{[i.optionValues.join(" / "), `SKU ${i.sku}`].filter(Boolean).join(" · ")}</span>
              <span className="text-muted">{RETURN_REASONS[i.reason]}</span>
              {i.received !== null && <span className="text-muted">{i.received} of {i.quantity} arrived, {i.restocked ?? 0} back in stock</span>}
            </div>
            <span className="whitespace-nowrap text-muted tabular-nums">{money(i.unitPrice)} × {i.quantity}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** What happened so far, oldest first. */
function eventsOf(r: Return): ActivityEvent[] {
  return [
    { at: r.createdAt, label: `${r.createdBy ?? "Former staff"} started this return.` },
    { at: r.approvedAt, label: "The return was approved.", detail: [r.carrier, r.trackingNumber].filter(Boolean).join(", ") },
    { at: r.rejectedAt, label: "The return was rejected." },
    { at: r.receivedAt, label: "The parcel arrived.", detail: `${r.items.reduce((n, i) => n + (i.received ?? 0), 0)} received, ${r.items.reduce((n, i) => n + (i.restocked ?? 0), 0)} back in stock` },
    { at: r.refund?.createdAt ?? null, label: `A refund of ${formatPrice(r.refund?.amount ?? "0", r.order.currency)} was recorded on the order.` },
    { at: r.closedAt, label: "The return was closed.", detail: r.resolution && RESOLUTIONS[r.resolution].label },
    { at: r.cancelledAt, label: "The return was cancelled." },
  ]
    .filter((e): e is { at: string; label: string; detail?: string | null } => Boolean(e.at))
    .sort((a, b) => a.at.localeCompare(b.at));
}

function ActionDialog({ action, ret, busy, problem, canRefund, onRun, onClose }: {
  action: Action; ret: Return; busy: boolean; problem: React.ReactNode; canRefund: boolean; onRun: (body: object) => void; onClose: () => void;
}) {
  const [text, setText] = useState({ note: "", carrier: ret.carrier ?? "", trackingNumber: ret.trackingNumber ?? "", customerNote: ret.customerNote ?? "", amount: ret.suggestedRefund });
  const [resolution, setResolution] = useState<ReturnResolution>(canRefund && Number(ret.order.refundable) > 0 ? "refund" : "exchange");
  const [counts, setCounts] = useState(() => Object.fromEntries(ret.items.map((i) => [i.id, { received: i.quantity, restocked: i.reason === "damaged" || i.reason === "defective" ? 0 : i.quantity }])));
  // The carriers from Settings → Shipping, offered as the person types.
  const [carriers, setCarriers] = useState<string[]>([]);
  useEffect(() => {
    if (action === "approved" || action === "details") api<ShippingOptions>("/shipping/options").then((o) => setCarriers(o.carriers)).catch(() => setCarriers([]));
  }, [action]);
  const input = (f: keyof typeof text, maxLength: number) => ({ id: `return-${f}`, value: text[f], maxLength, autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText({ ...text, [f]: e.target.value }) });
  const money = (value: string) => formatPrice(value, ret.order.currency);
  const emailed = ret.customer.email ? "It goes in the email to the customer, if that email is switched on under Marketing." : "The customer has no email address, so tell them another way.";

  const shipment = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Return carrier" htmlFor="return-carrier" optional>
        <Input {...input("carrier", 60)} list="return-carriers" />
        <datalist id="return-carriers">{carriers.map((c) => <option key={c} value={c} />)}</datalist>
      </Field>
      <Field label="Tracking number" htmlFor="return-trackingNumber" optional><Input {...input("trackingNumber", 100)} /></Field>
    </div>
  );

  const views: Record<Action, { title: string; button: string; danger?: boolean; body: () => object; fields: React.ReactNode }> = {
    details: {
      title: "Edit return",
      button: "Save",
      body: () => ({ customerNote: text.customerNote, carrier: text.carrier, trackingNumber: text.trackingNumber }),
      fields: (
        <>
          <Field label="What the customer said" htmlFor="return-customerNote" optional hint="Only staff see it."><Textarea {...input("customerNote", 5000)} rows={4} /></Field>
          {shipment}
        </>
      ),
    },
    approved: {
      title: `Approve ${returnName(ret)}`,
      button: "Approve return",
      body: () => ({ note: text.note, carrier: text.carrier, trackingNumber: text.trackingNumber }),
      fields: (
        <>
          <Field label="How to send it back" htmlFor="return-note" optional hint={emailed}>
            <Textarea {...input("note", 2000)} rows={4} placeholder="Please use the prepaid USPS label attached, and write the return number on the parcel." />
          </Field>
          {shipment}
        </>
      ),
    },
    rejected: {
      title: `Reject ${returnName(ret)}?`,
      button: "Reject return",
      danger: true,
      body: () => ({ note: text.note }),
      fields: (
        <Field label="Why" htmlFor="return-note" optional hint={emailed}>
          <Textarea {...input("note", 2000)} rows={4} placeholder="This item was bought more than 30 days ago, so it is outside our return window." />
        </Field>
      ),
    },
    cancelled: {
      title: `Cancel ${returnName(ret)}?`,
      button: "Cancel return",
      danger: true,
      body: () => ({}),
      fields: <p className="text-sm text-ink-soft">For a customer who changed their mind or never sent it. Its products can be returned again later. No email is sent.</p>,
    },
    received: {
      title: "Mark as received",
      button: "Mark as received",
      body: () => ({ items: ret.items.map((i) => ({ id: i.id, ...counts[i.id]! })) }),
      fields: (
        <>
          <p className="text-sm text-ink-soft">Say what arrived, and how much of it can be sold again. That goes back in stock straight away.</p>
          <ul className="divide-y divide-line-soft rounded-control border border-line">
            {ret.items.map((i) => {
              const c = counts[i.id]!;
              const set = (patch: Partial<typeof c>) => setCounts((all) => {
                const next = { ...all[i.id]!, ...patch };
                return { ...all, [i.id]: { ...next, restocked: Math.min(next.restocked, next.received) } };
              });
              return (
                <li key={i.id} className="flex flex-wrap items-end gap-3 p-3 text-sm">
                  <div className="min-w-40 flex-1">
                    <p className="font-medium [overflow-wrap:anywhere]">{i.title}</p>
                    <p className="text-muted">{[i.optionValues.join(" / "), RETURN_REASONS[i.reason]].filter(Boolean).join(" · ")}</p>
                  </div>
                  <Field label="Arrived" htmlFor={`received-${i.id}`} className="w-24">
                    <Select id={`received-${i.id}`} value={c.received} onChange={(e) => set({ received: Number(e.target.value) })}>
                      {Array.from({ length: i.quantity + 1 }, (_, n) => <option key={n} value={n}>{n} of {i.quantity}</option>)}
                    </Select>
                  </Field>
                  <Field label="Back in stock" htmlFor={`restocked-${i.id}`} className="w-28">
                    <Select id={`restocked-${i.id}`} value={c.restocked} disabled={!i.productId} onChange={(e) => set({ restocked: Number(e.target.value) })}>
                      {Array.from({ length: c.received + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                    </Select>
                  </Field>
                </li>
              );
            })}
          </ul>
          {ret.items.some((i) => !i.productId) && <p className="text-note text-muted">Products deleted from the catalog can&apos;t go back in stock.</p>}
        </>
      ),
    },
    closed: {
      title: `Close ${returnName(ret)}`,
      button: "Close return",
      body: () => ({ resolution, refundAmount: resolution === "refund" ? text.amount : null, note: text.note }),
      fields: (
        <>
          {ret.status !== "received" && <Alert tone="info">Nothing has arrived. Close it now only if the customer keeps the products, for example when they arrived broken.</Alert>}
          <fieldset className="space-y-2">
            <legend className="mb-1 text-note font-medium">What was done</legend>
            {(Object.keys(RESOLUTIONS) as ReturnResolution[]).map((k) => {
              const off = k === "refund" && (!canRefund || Number(ret.order.refundable) <= 0);
              return (
                <label key={k} className="flex items-start gap-2 text-sm">
                  <input type="radio" name="resolution" className="mt-1" value={k} checked={resolution === k} disabled={off} onChange={() => setResolution(k)} />
                  <span>
                    <span className="font-medium">{RESOLUTIONS[k].label}</span>
                    <span className="block text-muted">
                      {k === "refund" && !canRefund ? "Your role can't change orders, so it can't record a refund."
                        : k === "refund" && Number(ret.order.refundable) <= 0 ? (ret.order.payment === "pending" ? "The order isn't paid, so there is nothing to refund." : "The order is already refunded in full.")
                        : RESOLUTIONS[k].hint}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          {resolution === "refund" && (
            <>
              <Alert tone="warning">This only records the refund. Send the money back to the customer yourself.</Alert>
              <Field label={`Refund (${ret.order.currency})`} htmlFor="return-amount" hint={`What the products cost: ${money(ret.suggestedRefund)}. Up to ${money(ret.order.refundable)}.`}>
                <Input {...input("amount", 14)} inputMode="decimal" />
              </Field>
            </>
          )}
          <Field label="Details" htmlFor="return-note" optional hint={ret.customer.email ? "Goes in the email to the customer, like an exchange order number or a store credit code." : undefined}>
            <Input {...input("note", 500)} placeholder={resolution === "exchange" ? "Replacement sent as order #1042" : resolution === "store_credit" ? "Use code THANKS20 for $20 off" : ""} />
          </Field>
        </>
      ),
    },
  };
  const view = views[action];

  return (
    <Dialog
      title={view.title}
      size={action === "received" || action === "closed" ? "md" : "sm"}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} data-autofocus={view.danger || undefined} onClick={onClose}>{view.danger ? "Keep it" : "Cancel"}</Button>
          <Button type="submit" form="return-action" variant={view.danger ? "danger-solid" : "primary"} loading={busy}>{view.button}</Button>
        </>
      }
    >
      <form id="return-action" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onRun(view.body()); }} noValidate>
        {problem}
        {view.fields}
      </form>
    </Dialog>
  );
}
