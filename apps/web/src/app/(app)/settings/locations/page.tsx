"use client";

import { ModulePlaceholder } from "@/components/module-placeholder";
import { Field, Input } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { StoreForm } from "../store-form";
import { useStoreForm } from "../use-store-form";

export default function LocationsPage() {
  const store = useStoreForm("Location");
  const { allowed, form, set } = store;
  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;
  return (
    <>
      <PageHeader title="Locations" />
      <StoreForm store={store} rows={1}>
        {form && (
          <Panel>
            <PanelHeader title="Where orders ship from" description="All stock is kept in one place. Its name is shown on orders." />
            <div className="p-4 pt-3">
              <Field label="Location name" htmlFor="shipsFrom" optional>
                <Input id="shipsFrom" maxLength={80} value={form.shipsFrom} onChange={set("shipsFrom")} placeholder="Main warehouse" />
              </Field>
            </div>
          </Panel>
        )}
      </StoreForm>
    </>
  );
}
