"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { orderError, type CustomerOrders } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";

export interface TicketDraft { subject: string; message: string; orderId: string }
/** What is still missing, per field. */
export type TicketProblems = Partial<Record<"subject" | "message" | "customer", string>>;

export function problemsOf(draft: TicketDraft): TicketProblems {
  return {
    ...(!draft.subject.trim() && { subject: "Enter a subject" }),
    ...(!draft.message.trim() && { message: "Enter what the customer asked" }),
  };
}

interface Props { draft: TicketDraft; problems: TicketProblems; onChange: (patch: Partial<TicketDraft>) => void }

export function TicketFields({ draft, problems, onChange }: Props) {
  return (
    <>
      <Field label="Subject" htmlFor="subject" required error={problems.subject}>
        <Input id="subject" maxLength={200} autoComplete="off" placeholder="Wrong size received" value={draft.subject} aria-invalid={Boolean(problems.subject)} onChange={(e) => onChange({ subject: e.target.value })} />
      </Field>
      <Field label="What the customer asked" htmlFor="message" required error={problems.message} hint="Only staff see it. It is part of the customer's data export.">
        <Textarea id="message" rows={6} maxLength={5000} value={draft.message} aria-invalid={Boolean(problems.message)} onChange={(e) => onChange({ message: e.target.value })} />
      </Field>
    </>
  );
}

/** One of the customer's newest orders. `current` stays in the list when it is older than those. */
export function OrderField({ customerId, value, current, onChange }: { customerId: string | null; value: string; current?: { id: string; number: number } | null; onChange: (orderId: string) => void }) {
  const { me } = useSession();
  const seesOrders = canView(me.permissions, "orders");
  const [orders, setOrders] = useState<CustomerOrders | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOrders(null);
    setError(null);
    if (!customerId || !seesOrders) return;
    let latest = true;
    api<CustomerOrders>(`/orders/by-customer/${customerId}`)
      .then((o) => { if (latest) setOrders(o); })
      .catch((e) => { if (latest) setError(orderError(e, "Their orders couldn't load. Try again.")); });
    return () => { latest = false; };
  }, [customerId, seesOrders]);

  if (!seesOrders) return null;
  const list = orders?.latest ?? [];
  const hint = !customerId ? "Choose the customer first." : orders && !list.length ? "This customer has no orders." : orders && orders.count > list.length ? `Their ${list.length} newest orders.` : undefined;
  return (
    <Field label="Order" htmlFor="order" optional error={error} hint={hint}>
      <Select id="order" value={value} disabled={!orders || (!list.length && !current)} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not about an order</option>
        {current && !list.some((o) => o.id === current.id) && <option value={current.id}>#{current.number}</option>}
        {list.map((o) => <option key={o.id} value={o.id}>#{o.number}, {formatDate(o.createdAt)}, {formatPrice(o.total, o.currency)}</option>)}
      </Select>
    </Field>
  );
}
