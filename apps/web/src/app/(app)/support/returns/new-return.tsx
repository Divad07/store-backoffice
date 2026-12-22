"use client";

import { Image as ImageIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader, PageMessage, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice, imageUrl } from "@/lib/catalog";
import { orderError, type OrderSummary } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { RETURN_REASONS, type Return, type ReturnReason, type Returnable } from "@/lib/returns";
import type { Ticket } from "@/lib/tickets";
import type { ListPage } from "@/lib/use-list";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDate } from "@/lib/utils";
import { FulfilmentBadge } from "../../orders/order-badges";
import { useResults } from "../../orders/order-form";

interface Line { quantity: number; reason: ReturnReason | "" }

/** Start a return: the order, what comes back and why. `?order=` and `?ticket=` fill it in from those pages. */
export function NewReturn() {
  const { me } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const canEdit = me.permissions.support === "edit";
  const seesOrders = canView(me.permissions, "orders");

  const [orderId, setOrderId] = useState<string | null>(params.get("order"));
  const ticketId = params.get("ticket");
  const [data, setData] = useState<Returnable | null>(null);
  const [ticket, setTicket] = useState<Pick<Ticket, "id" | "number" | "subject"> | null>(null);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [customerNote, setCustomerNote] = useState("");
  const [query, setQuery] = useState("");
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const found = useResults<ListPage<OrderSummary>>(canEdit && seesOrders && !orderId && query.trim() ? `/orders?pageSize=5&q=${encodeURIComponent(query.trim())}` : null);
  const chosen = Object.values(lines).some((l) => l.quantity > 0);
  useUnsavedWarning((chosen || Boolean(customerNote.trim())) && !busy);

  useEffect(() => {
    setData(null);
    setLines({});
    if (!orderId || !canEdit || !seesOrders) return;
    let current = true;
    api<Returnable>(`/support/returns/returnable/${orderId}`)
      .then((r) => { if (current) setData(r); })
      .catch((e) => { if (current) setError(orderError(e, "The order couldn't load. Try again.")); });
    return () => { current = false; };
  }, [orderId, canEdit, seesOrders]);

  useEffect(() => {
    if (!ticketId || !canEdit) return;
    // Only to say where it came from: the return works without it.
    api<Ticket>(`/support/tickets/${ticketId}`).then(setTicket).catch(() => undefined);
  }, [ticketId, canEdit]);

  if (!canView(me.permissions, "support")) return <ModulePlaceholder moduleKey="support" />;
  if (!canEdit || !seesOrders) {
    return (
      <PageMessage title="You can't start returns" href="/support/returns" link="Back to returns">
        {canEdit ? "A return is about an order, and your role can't see orders." : "Your role can look at returns but not change them."} Ask the store owner if you need to.
      </PageMessage>
    );
  }

  const line = (id: string): Line => lines[id] ?? { quantity: 0, reason: "" };
  const setLine = (id: string, patch: Partial<Line>) => {
    setLines((all) => ({ ...all, [id]: { ...line(id), ...patch } }));
    setProblems(({ [id]: _, items: __, ...rest }) => rest);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const picked = data.items.filter((i) => line(i.id).quantity > 0);
    const missing: Record<string, string> = Object.fromEntries(picked.filter((i) => !line(i.id).reason).map((i) => [i.id, "Choose why it comes back"]));
    if (!picked.length) missing.items = "Choose at least one product that comes back";
    setProblems(missing);
    setError(null);
    if (Object.keys(missing).length) return;
    setBusy(true);
    try {
      const created = await api<Return>("/support/returns", {
        method: "POST",
        json: { orderId: data.order.id, ticketId, customerNote, items: picked.map((i) => ({ orderItemId: i.id, quantity: line(i.id).quantity, reason: line(i.id).reason })) },
      });
      router.replace(`/support/returns/${created.id}`);
    } catch (err) {
      setBusy(false);
      setError(orderError(err, "The return couldn't be saved. Try again."));
    }
  }

  const money = (value: string) => formatPrice(value, data?.order.currency ?? "USD");
  const worth = data?.items.reduce((sum, i) => sum + Number(i.unitPrice) * line(i.id).quantity, 0) ?? 0;

  return (
    <>
      <PageHeader title="New return" description={ticket ? `From ticket T-${ticket.number}, ${ticket.subject}` : "For a customer who wants to send back some or all of an order."} />
      {error && <Alert tone="error">{error}</Alert>}

      {!orderId ? (
        <Panel className="max-w-xl">
          <PanelHeader title="Which order?" description="Only orders that were shipped or delivered can come back." />
          <div className="space-y-2 p-4 pt-3">
            <Field label="Order" htmlFor="order-search" required>
              <Input id="order-search" type="search" autoComplete="off" placeholder="Order number, name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
            </Field>
            {found.error && <Alert tone="error">{found.error}</Alert>}
            {found.results?.items.length === 0 && <p className="text-sm text-muted">No orders match.</p>}
            {found.results && found.results.items.length > 0 && (
              <ul className="divide-y divide-line-soft rounded-control border border-line">
                {found.results.items.map((o) => (
                  <li key={o.id}>
                    <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-sunken" onClick={() => { setError(null); setOrderId(o.id); }}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">#{o.number}, {o.customerName}</span>
                        <span className="block truncate text-note text-muted">{formatDate(o.createdAt)}, {formatPrice(o.total, o.currency)}</span>
                      </span>
                      <FulfilmentBadge value={o.fulfilment} held={Boolean(o.heldAt)} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      ) : !data ? (
        !error && <div className="space-y-3" aria-label="Loading order"><Skeleton className="h-40" /><Skeleton className="h-24" /></div>
      ) : (
        <form onSubmit={save} noValidate className="record-grid">
          <Panel className="overflow-hidden">
            <PanelHeader title="What comes back" description={`Order #${data.order.number}, ${formatDate(data.order.createdAt)}`} action={!params.get("order") && <Button type="button" variant="plain" onClick={() => { setOrderId(null); setError(null); }}>Change order</Button>} />
            {data.closed ? (
              <div className="p-4"><Alert tone="warning">{data.closed}</Alert></div>
            ) : (
              <ul className="divide-y divide-line-soft px-4 py-1.5">
                {data.items.map((i) => {
                  const l = line(i.id);
                  return (
                    <li key={i.id} className="flex flex-wrap items-start gap-3 py-3 text-sm">
                      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-control bg-canvas shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {i.imageId && canView(me.permissions, "catalog") ? <img src={imageUrl(i.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
                      </span>
                      <div className="flex min-w-40 flex-1 flex-col">
                        <span className="font-medium [overflow-wrap:anywhere]">{i.title}</span>
                        <span className="text-muted [overflow-wrap:anywhere]">{[i.optionValues.join(" / "), `SKU ${i.sku}`].filter(Boolean).join(" · ")}</span>
                        <span className="text-muted">{money(i.unitPrice)} × {i.quantity}{i.returnable < i.quantity && `, ${i.quantity - i.returnable} already in a return`}</span>
                      </div>
                      {i.returnable === 0 ? (
                        <span className="self-center text-muted">Nothing left to return</span>
                      ) : (
                        <div className="flex flex-wrap items-start gap-2">
                          <Field label="Quantity" htmlFor={`qty-${i.id}`} className="w-24">
                            <Select id={`qty-${i.id}`} value={l.quantity} onChange={(e) => setLine(i.id, { quantity: Number(e.target.value) })}>
                              {Array.from({ length: i.returnable + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                            </Select>
                          </Field>
                          <Field label="Reason" htmlFor={`reason-${i.id}`} className="w-48" error={problems[i.id]}>
                            <Select id={`reason-${i.id}`} value={l.reason} disabled={!l.quantity} aria-invalid={Boolean(problems[i.id])} onChange={(e) => setLine(i.id, { reason: e.target.value as ReturnReason })}>
                              <option value="">Choose a reason</option>
                              {Object.entries(RETURN_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </Select>
                          </Field>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {problems.items && <p role="alert" className="px-4 pb-3 text-note text-danger">{problems.items}</p>}
          </Panel>

          <Panel>
            <PanelHeader title="Request" />
            <div className="space-y-4 p-4 pt-3 text-sm">
              <div>
                <p className="font-medium">{data.order.customerName}</p>
                <p className="text-muted">{data.order.email ?? "No email address: they won't get emails about the return."}</p>
              </div>
              <Field label="What the customer said" htmlFor="customer-note" optional hint="Only staff see it. It is part of the customer's data export.">
                <Textarea id="customer-note" rows={4} maxLength={5000} value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} />
              </Field>
              {chosen && <p className="text-muted">Worth {money(String(worth))} at the prices paid.</p>}
              <Button type="submit" loading={busy} disabled={Boolean(data.closed)} className="w-full">Create return</Button>
            </div>
          </Panel>
        </form>
      )}
    </>
  );
}
