"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton, SaveBar } from "@/components/ui/page";
import { Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { customerError, type Customer, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { AddressesEditor } from "./addresses-editor";
import { ContactFields, firstProblem, toBody, toForm, type CustomerForm } from "./customer-form";
import { TagsField } from "./tags-field";

/** The page to change a customer's contact details, addresses and tags. */
export function EditCustomer({ customerId }: { customerId: string }) {
  const { me } = useSession();
  const canEdit = me.permissions.customers === "edit";
  const page = `/customers/${customerId}`;
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canEdit) return;
    api<Customer>(`/customers/${customerId}`)
      .then(setCustomer)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(customerError(e, "The customer couldn't load. Try again."))));
  }, [customerId, canEdit]);

  if (!canView(me.permissions, "customers")) return <ModulePlaceholder moduleKey="customers" />;
  if (!canEdit) return <PageMessage title="You can't edit customers" href={page} link="Back to the customer">Your role can look at customers but not change them. Ask the store owner if you need to.</PageMessage>;
  if (missing) return <PageMessage title="This customer doesn't exist any more" href="/customers" link="Back to customers">Someone may have deleted them.</PageMessage>;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Edit customer" description={customer?.name} back={page} />
      {error && <Alert tone="error">{error}</Alert>}
      {customer ? <EditForm customer={customer} page={page} /> : !error && <RecordSkeleton label="Loading customer" />}
    </div>
  );
}

function EditForm({ customer, page }: { customer: Customer; page: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<CustomerForm>(() => toForm(customer));
  const [tags, setTags] = useState<Tag[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  useUnsavedWarning(dirty);

  useEffect(() => {
    api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined);
  }, []);

  function change(patch: Partial<CustomerForm>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  async function cancel() {
    if (dirty && !(await confirm({ title: "Discard your changes?", text: "What you changed isn't saved yet.", confirm: "Discard", cancel: "Keep editing", danger: true }))) return;
    router.replace(page);
  }

  function fail(text: string, reload = false) {
    setError({ text, reload });
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    setError(null);
    const problem = firstProblem(form);
    if (problem) return fail(problem);
    setBusy(true);
    try {
      await api<Customer>(`/customers/${customer.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: customer.updatedAt } });
      setDirty(false);
      toast("Customer saved.");
      router.replace(page);
    } catch (err) {
      fail(customerError(err, "The customer couldn't be saved. Try again."), err instanceof ApiError && err.code === "CUSTOMER_CHANGED");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <div ref={messages} className="mb-4 empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
      </div>
      <div className="record-grid">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <PanelHeader title="Contact details" description="An email address, a phone number, or both." />
            <div className="p-4 pt-3"><ContactFields form={form} onChange={change} /></div>
          </Panel>
          <Panel><AddressesEditor addresses={form.addresses} onChange={(addresses) => change({ addresses })} /></Panel>
        </div>
        <Rail><RailSection title="Tags"><TagsField tags={form.tags} used={tags} onChange={(next) => change({ tags: next })} /></RailSection></Rail>
      </div>
      <SaveBar dirty={dirty} status="No changes yet">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void cancel()}>Cancel</Button>
        <Button type="submit" loading={busy} disabled={!dirty}>Save changes</Button>
      </SaveBar>
    </form>
  );
}
