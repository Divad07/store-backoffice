"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { PageHeader, PageMessage, SaveBar } from "@/components/ui/page";
import { Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { customerError, type Customer, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { AddressesEditor } from "./addresses-editor";
import { ContactFields, EMPTY_CUSTOMER, firstProblem, toBody, type CustomerForm } from "./customer-form";
import { TagsField } from "./tags-field";

export function NewCustomer() {
  const { me } = useSession();
  const router = useRouter();
  const toast = useToast();
  const canEdit = me.permissions.customers === "edit";
  const [form, setForm] = useState<CustomerForm>(EMPTY_CUSTOMER);
  const [tags, setTags] = useState<Tag[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  useUnsavedWarning(dirty);

  useEffect(() => {
    if (canEdit) api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined);
  }, [canEdit]);

  if (!canEdit) {
    if (!canView(me.permissions, "customers")) return <ModulePlaceholder moduleKey="customers" />;
    return <PageMessage title="You can't add customers" href="/customers" link="Back to customers">Your role can look at customers but not change them. Ask the store owner if you need to.</PageMessage>;
  }

  function change(patch: Partial<CustomerForm>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  function fail(text: string) {
    setError(text);
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = firstProblem(form);
    if (problem) return fail(problem);
    setBusy(true);
    try {
      const created = await api<Customer>("/customers", { method: "POST", json: toBody(form) });
      setDirty(false);
      toast("Customer added.");
      router.replace(`/customers/${created.id}`);
    } catch (err) {
      fail(customerError(err, "The customer couldn't be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader title="New customer" />
      <div ref={messages} className="empty:hidden">{error && <Alert tone="error">{error}</Alert>}</div>
      <form onSubmit={save} noValidate>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            <Panel>
              <PanelHeader title="Contact details" description="An email address, a phone number, or both." />
              <div className="p-5 pt-3"><ContactFields form={form} onChange={change} /></div>
            </Panel>
            <Panel><AddressesEditor addresses={form.addresses} onChange={(addresses) => change({ addresses })} /></Panel>
          </div>
          <Rail><RailSection title="Tags"><TagsField tags={form.tags} used={tags} onChange={(next) => change({ tags: next })} /></RailSection></Rail>
        </div>
        <SaveBar dirty={dirty} status="Enter at least a name and one way to reach them"><Button type="submit" loading={busy} disabled={!dirty}>Add customer</Button></SaveBar>
      </form>
    </div>
  );
}
