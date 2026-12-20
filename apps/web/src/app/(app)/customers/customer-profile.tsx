"use client";

import { Download, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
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
import { FULFILMENTS, orderError, PAYMENTS, type CustomerOrders } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/utils";
import { ConsentSection } from "./consent-section";
import { CustomerOrdersPanel } from "./customer-orders";
import { EditCustomer } from "./edit-customer";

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
  const [editing, setEditing] = useState(false);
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
      text: "Their contact details, addresses, tags and notes are erased. Their orders stay for your accounts, without their name or contact details. This can't be undone.",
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

  // The API sends the latest orders; oldest first here, like every list of events.
  const events: ActivityEvent[] = customer ? [
    { at: customer.createdAt, label: "Added as a customer" },
    ...[...(orders?.latest ?? [])].reverse().map((o) => ({
      at: o.createdAt,
      label: <>Placed <Link href={`/orders/${o.id}`} className="font-medium hover:underline">order #{o.number}</Link></>,
      detail: `${formatPrice(o.total, o.currency)}, ${PAYMENTS[o.payment].label.toLowerCase()}, ${FULFILMENTS[o.fulfilment].label.toLowerCase()}`,
    })),
  ] : [];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={customer?.name ?? "Customer"}
        badges={!canEdit && <Badge>View only</Badge>}
        description={customer && `Customer since ${formatDate(customer.createdAt)}`}
        actions={customer && (
          <>
            {canEdit && (
              <Menu trigger={<Button type="button" variant="secondary" disabled={busy}>More actions<MoreHorizontal aria-hidden /></Button>}>
                <MenuItem asChild><a href={`/api/customers/${customer.id}/export`} download><Download aria-hidden />Export their data</a></MenuItem>
                <MenuSeparator />
                <MenuItem danger onSelect={remove}><Trash2 aria-hidden />Delete customer</MenuItem>
              </Menu>
            )}
            {canEdit && <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditing(true)}><Pencil aria-hidden />Edit</Button>}
            {canOrder && <Button asChild><Link href={`/orders/new?customer=${customer.id}`}><Plus aria-hidden />New order</Link></Button>}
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
              { label: "Customer since", value: new Date(customer.createdAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) },
            ]}
          />
        )}
        <div className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            {seesOrders && <CustomerOrdersPanel data={orders} error={ordersError} search={customer.email ?? customer.phone ?? customer.name} />}
            <Activity
              path={`/customers/${customer.id}/notes`}
              initial={customer.notes}
              events={events}
              canEdit={canEdit}
              placeholder="Add a note, for example: prefers deliveries after 5 pm"
              more={orders && orders.count > orders.latest.length && "Older orders aren't shown here."}
            />
          </div>

          <Rail>
            <RailSection title="Contact">
              <dl className="space-y-2">
                <div><dt className="text-note text-muted">Email</dt><dd className="break-words">{customer.email ? <a href={`mailto:${customer.email}`} className="text-primary hover:underline">{customer.email}</a> : "—"}</dd></div>
                <div><dt className="text-note text-muted">Phone</dt><dd className="break-words">{customer.phone ? <a href={`tel:${customer.phone}`} className="text-primary hover:underline">{customer.phone}</a> : "—"}</dd></div>
              </dl>
              {customer.email && canView(me.permissions, "marketing") && (
                <Link href={`/marketing/emails?q=${encodeURIComponent(customer.email)}`} className="mt-3 inline-block text-note font-medium text-primary hover:underline">Emails sent to them</Link>
              )}
            </RailSection>
            <ConsentSection customer={customer} canEdit={canEdit} onChange={setCustomer} />
            <RailSection title="Tags">
              {customer.tags.length
                ? <ul className="flex flex-wrap gap-1.5">{customer.tags.map((t) => <li key={t} className="max-w-full"><Link href={`/customers?tag=${encodeURIComponent(t)}`}><Badge className="hover:bg-line"><span className="truncate">{t}</span></Badge></Link></li>)}</ul>
                : <p className="text-muted">No tags.</p>}
            </RailSection>
            <RailSection title={customer.addresses.length > 1 ? "Addresses" : "Address"}>
              {customer.addresses.length === 0 && <p className="text-muted">No address yet.</p>}
              <ul className="space-y-4">
                {customer.addresses.map((a, i) => (
                  <li key={a.id ?? i}>
                    {customer.addresses.length > 1 && i === 0 && <p className="text-note text-muted">Default</p>}
                    <AddressText address={a} />
                  </li>
                ))}
              </ul>
            </RailSection>
            <RailSection title="Record">
              <dl className="space-y-1 text-note">
                <div className="flex justify-between gap-3"><dt className="text-muted">Added</dt><dd>{formatDateTime(customer.createdAt)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Last changed</dt><dd>{formatDateTime(customer.updatedAt)}</dd></div>
              </dl>
            </RailSection>
          </Rail>
        </div>
        </>
      )}

      {editing && customer && <EditCustomer customer={customer} onClose={() => setEditing(false)} onSaved={(c) => { setCustomer(c); setEditing(false); toast("Customer saved."); }} />}
    </div>
  );
}

const AddressText = ({ address: a }: { address: Address }) => (
  <address className="break-words not-italic leading-relaxed">
    {[a.recipient, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, countryName(a.country)]
      .filter(Boolean)
      .map((line, i) => <span key={i} className="block">{line}</span>)}
  </address>
);
