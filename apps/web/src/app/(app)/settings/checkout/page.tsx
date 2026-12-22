"use client";

import { ModulePlaceholder } from "@/components/module-placeholder";
import { Field, Select, Switch, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { CHANNELS, type Channel } from "@/lib/orders";
import { StoreForm } from "../store-form";
import { useStoreForm } from "../use-store-form";

/** Settings → Checkout. Staff enter the orders, so this is about what an order must have and how its papers end. */
export default function CheckoutSettingsPage() {
  const store = useStoreForm("Checkout settings");
  const { allowed, form, set, setValue } = store;
  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  const toggle = (id: "requireEmail" | "requirePhone", label: string, text: string) => form && (
    <div className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-note text-muted">{text}</p>
      </div>
      <Switch label={label} checked={form[id]} onChange={() => setValue(id, !form[id])} />
    </div>
  );

  return (
    <>
      <PageHeader title="Checkout" />
      <StoreForm store={store} rows={4}>
        {form && (
          <>
            <Panel>
              <PanelHeader title="Customer details" description="Every order needs a name and an email address or a phone number. The store can ask for more." />
              <div className="divide-y divide-line-soft p-4 pt-3">
                {toggle("requireEmail", "Ask for an email address", "Customers without one get no order emails. Applies to new orders, and when the details of an order are changed.")}
                {toggle("requirePhone", "Ask for a phone number", "For couriers and cash on delivery. Applies to new orders, and when the details of an order are changed.")}
              </div>
            </Panel>

            <Panel>
              <PanelHeader title="New orders" />
              <div className="p-4 pt-3">
                <Field label="Sales channel" htmlFor="defaultChannel" hint="Where a new order starts. Staff can still choose another.">
                  <Select id="defaultChannel" className="max-w-xs" value={form.defaultChannel.toLowerCase()} onChange={(e) => setValue("defaultChannel", e.target.value.toUpperCase())}>
                    {(Object.keys(CHANNELS) as Channel[]).map((c) => <option key={c} value={c}>{CHANNELS[c]}</option>)}
                  </Select>
                </Field>
              </div>
            </Panel>

            <Panel>
              <PanelHeader title="Invoices and packing slips" />
              <div className="p-4 pt-3">
                <Field label="Note at the bottom" htmlFor="invoiceNote" optional hint="Printed on every invoice and packing slip, including ones printed again for older orders. Plain text.">
                  <Textarea id="invoiceNote" rows={3} maxLength={1000} value={form.invoiceNote} onChange={set("invoiceNote")} placeholder="Returns are accepted within 30 days. Write to hello@yourstore.com with your order number." />
                </Field>
              </div>
            </Panel>

            <p className="text-note text-muted">There is no online checkout: staff enter orders for customers, by phone, message or in person.</p>
          </>
        )}
      </StoreForm>
    </>
  );
}
