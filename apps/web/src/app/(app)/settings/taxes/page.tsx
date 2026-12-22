"use client";

import { ModulePlaceholder } from "@/components/module-placeholder";
import { Field, Input } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { StoreForm } from "../store-form";
import { useStoreForm } from "../use-store-form";

export default function TaxesPage() {
  const store = useStoreForm("Tax");
  const { allowed, form, set } = store;
  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;
  return (
    <>
      <PageHeader title="Taxes and duties" />
      <StoreForm store={store} rows={3}>
        {form && (
          <>
          <Panel>
            <PanelHeader title="Tax in your prices" description="Shown on orders. A new rate only applies to orders placed from then on." />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <Field label="Tax name" htmlFor="taxName" optional>
                <Input id="taxName" maxLength={20} value={form.taxName} onChange={set("taxName")} placeholder="Sales tax" />
              </Field>
              <Field label="Tax rate (%)" htmlFor="taxRate" optional hint="Already included in your prices, so it doesn't change any totals. Leave empty for no tax.">
                <Input id="taxRate" inputMode="decimal" maxLength={6} value={form.taxRate} onChange={set("taxRate")} placeholder="8.25" />
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Tax registration" description="Printed on every invoice, including ones you print again for older orders." />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <Field label="Tax ID" htmlFor="taxId" optional hint="Your EIN or state sales tax permit number, as registered.">
                <Input id="taxId" maxLength={40} value={form.taxId} onChange={set("taxId")} placeholder="12-3456789" autoComplete="off" spellCheck={false} />
              </Field>
            </div>
          </Panel>
          </>
        )}
      </StoreForm>
    </>
  );
}
