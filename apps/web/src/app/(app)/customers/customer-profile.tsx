"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, type ActivityEvent } from "@/components/activity";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Rail, RailSection, SummaryStrip } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { countryName } from "@/lib/countries";
import { customerError, type Address, type Customer } from "@/lib/customers";
import { FULFILMENTS, orderError, PAYMENTS, RFM_GROUPS, type CustomerOrders } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { formatDuration } from "@/lib/utils";
import { ConsentDialog, consentEvent } from "./consent-dialog";
import { NoteDialog } from "./customer-note";
import { LastOrder } from "./customer-orders";

/** Everything about one customer: what they bought, what happened, and how to reach them. */
export function CustomerProfile({ customerId }: { customerId: string }) {
  const { me } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const allowed = canView(me.permissions, "customers");
  const canEdit = me.permissions.customers === "edit";
  const seesOrders = canView(me.permissions, "orders");
  const canOrder = me.permissions.orders === "edit";

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<CustomerOrders | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [open, setOpen] = useState<"note" | "consent" | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<Customer>(`/customers/${customerId}`)
      .then(setCustomer)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(customerError(e, "The customer couldn't load. Try again."))));
    if (seesOrders) api<CustomerOrders>(`/orders/by-customer/${customerId}`).then(setOrders).catch((e) => setOrdersError(orderError(e, "The orders couldn't load. Try again.")));
  }, [customerId, allowed, seesOrders]);

  if (!allowed) return <ModulePlaceholder moduleKey="customers" />;
  if (missing) return <PageMessage title="This customer doesn't exist any more" href="/customers" link="Back to customers">Someone may have deleted them.</PageMessage>;

  async function remove() {
    if (!customer) return;
    const yes = await confirm({
      title: `Delete ${customer.name}?`,
      text: "Their contact details, addresses, tags, notes and support tickets are erased. Their orders stay for your accounts, without their name or contact details. This can't be undone.",
      confirm: "Delete customer",
      cancel: "Keep them",
      danger: true,
    });
    if (!yes) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/customers/${customer.id}`, { method: "DELETE" });
      toast("Customer deleted.");
      router.replace("/customers");
    } catch (err) {
      setBusy(false);
      setError(customerError(err, "The customer couldn't be deleted. Try again."));
    }
  }

  async function unsubscribe() {
    if (!customer) return;
    if (!(await confirm({ title: `Unsubscribe ${customer.name}?`, text: "They won't get campaigns any more. To start again, they have to agree again.", confirm: "Unsubscribe" }))) return;
    setBusy(true);
    setError(null);
    try {
      setCustomer(await api<Customer>(`/customers/${customer.id}/consent`, { method: "PUT", json: { subscribed: false } }));
      toast("Unsubscribed.");
    } catch (err) {
      setError(customerError(err, "That didn't work. Try again."));
    }
    setBusy(false);
  }

  function saved(next: Customer, message: string) {
    setCustomer(next);
    setOpen(null);
    toast(message);
  }

  // Oldest first, like every list of events.
  const events: ActivityEvent[] = customer ? [
    { at: customer.createdAt, label: "Added as a customer" },
    ...customer.consents.map(consentEvent),
    ...(orders?.latest ?? []).map((o) => ({
      at: o.createdAt,
      label: <>Placed <Link href={`/orders/${o.id}`} className="font-medium hover:underline">order #{o.number}</Link></>,
      detail: `${formatPrice(o.total, o.currency)}, ${PAYMENTS[o.payment].label.toLowerCase()}, ${FULFILMENTS[o.fulfilment].label.toLowerCase()}`,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at)) : [];

  const home = customer?.addresses[0];
  const seesEmails = Boolean(customer?.email) && canView(me.permissions, "marketing");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={customer?.name ?? "Customer"}
        badges={!canEdit && <Badge>View only</Badge>}
        description={customer && [home && [home.city, countryName(home.country)].filter(Boolean).join(", "), `Customer for ${formatDuration(customer.createdAt)}`].filter(Boolean).join(" · ")}
        actions={customer && (
          <>
            {customer.email && <Button asChild variant="secondary"><a href={`mailto:${customer.email}`}>Send email</a></Button>}
            {(canEdit || canOrder || seesEmails) && (
              <Menu trigger={<Button type="button" variant="secondary" disabled={busy}>More actions</Button>}>
                {canOrder && <MenuItem asChild><Link href={`/orders/new?customer=${customer.id}`}>Create order</Link></MenuItem>}
                {seesEmails && <MenuItem asChild><Link href={`/marketing/emails?q=${encodeURIComponent(customer.email ?? "")}`}>View sent emails</Link></MenuItem>}
                {canEdit && (
                  <>
                    {customer.subscribedAt
                      ? <MenuItem onSelect={() => void unsubscribe()}>Unsubscribe from emails</MenuItem>
                      : customer.email && <MenuItem onSelect={() => setOpen("consent")}>Record email consent</MenuItem>}
                    <MenuItem asChild><a href={`/api/customers/${customer.id}/export`} download>Export their data</a></MenuItem>
                    <MenuSeparator />
                    <MenuItem danger onSelect={() => void remove()}>Delete customer</MenuItem>
                  </>
                )}
              </Menu>
            )}
          </>
        )}
      />

      {error && <Alert tone="error">{error}</Alert>}

      {!customer ? (
        !error && <RecordSkeleton label="Loading customer" />
      ) : (
        <>
        {seesOrders && (
          <SummaryStrip
            label="Customer at a glance"
            items={[
              { label: "Amount spent", value: orders ? formatPrice(orders.lifetimeValue, orders.currency) : "—" },
              { label: "Orders", value: orders ? orders.count.toLocaleString("en") : "—" },
              { label: "Customer since", value: new Date(customer.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" }) },
              { label: "RFM group", value: orders ? RFM_GROUPS[orders.rfm] : "—" },
            ]}
          />
        )}
        <div className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            {seesOrders && <LastOrder data={orders} error={ordersError} search={customer.email ?? customer.phone ?? customer.name} showImages={canView(me.permissions, "catalog")} />}
            <Activity
              path={`/customers/${customer.id}/notes`}
              initial={customer.notes}
              events={events}
              canEdit={canEdit}
              more={orders && orders.count > orders.latest.length && "Older orders aren't shown here."}
            />
          </div>

          <Rail>
            <CustomerCard customer={customer} canEdit={canEdit} />
            <RailSection title="Notes" action={canEdit && <Button type="button" variant="plain" aria-label="Edit note" onClick={() => setOpen("note")}>Edit</Button>}>
              <p className="whitespace-pre-wrap break-words text-muted">{customer.note ?? "No notes."}</p>
            </RailSection>
            {customer.tags.length > 0 && (
              <RailSection title="Tags">
                <ul className="flex flex-wrap gap-1.5">{customer.tags.map((t) => <li key={t} className="max-w-full"><Link href={`/customers?tag=${encodeURIComponent(t)}`}><Badge className="hover:bg-line-soft"><span className="truncate">{t}</span></Badge></Link></li>)}</ul>
              </RailSection>
            )}
          </Rail>
        </div>
        </>
      )}

      {customer && open === "note" && <NoteDialog customer={customer} onClose={() => setOpen(null)} onSaved={(c) => saved(c, "Note saved.")} />}
      {customer && open === "consent" && <ConsentDialog customer={customer} onClose={() => setOpen(null)} onSaved={(c) => saved(c, "Consent recorded.")} />}
    </div>
  );
}

/** How to reach them, where they live and what they agreed to. */
function CustomerCard({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const [home, ...others] = customer.addresses;
  return (
    <RailSection title="Customer" action={canEdit && <Button asChild variant="plain"><Link href={`/customers/${customer.id}/edit`} aria-label="Edit customer">Edit</Link></Button>}>
      <div className="space-y-0.5 break-words">
        {customer.email && <p><a href={`mailto:${customer.email}`} className="text-primary underline hover:text-primary-strong">{customer.email}</a></p>}
        {customer.phone && <p><a href={`tel:${customer.phone}`} className="hover:underline">{customer.phone}</a></p>}
        {/* Emails are only written in one language. */}
        {customer.email && <p className="text-muted">Will receive notifications in English</p>}
        <h3 className="pb-0.5 pt-2.5 text-sm font-semibold">Default address</h3>
        {home ? <AddressText address={home} /> : <p className="text-muted">No address yet.</p>}
        {others.length > 0 && (
          <details className="pt-1">
            <summary className="cursor-pointer text-primary hover:text-primary-strong">{others.length} more {others.length === 1 ? "address" : "addresses"}</summary>
            <ul className="space-y-3 pt-2">{others.map((a, i) => <li key={a.id ?? i}><AddressText address={a} /></li>)}</ul>
          </details>
        )}
        <h3 className="pb-0.5 pt-2.5 text-sm font-semibold">Marketing</h3>
        <ul className="space-y-1">
          <li className="flex"><Badge dot tone={customer.subscribedAt ? "good" : "neutral"}>{customer.subscribedAt ? "Email subscribed" : "Email not subscribed"}</Badge></li>
          {/* There are no text message campaigns yet, so nobody can be subscribed. */}
          <li className="flex"><Badge>SMS not subscribed</Badge></li>
        </ul>
      </div>
    </RailSection>
  );
}

const AddressText = ({ address: a }: { address: Address }) => (
  <address className="break-words not-italic leading-relaxed">
    {[a.recipient, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, countryName(a.country)]
      .filter(Boolean)
      .map((line, i) => <span key={i} className="block">{line}</span>)}
  </address>
);
