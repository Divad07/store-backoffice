"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { customerError, type Customer, type Tag } from "@/lib/customers";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { AddressesEditor } from "./addresses-editor";
import { ContactFields, firstProblem, toBody, toForm, type CustomerForm } from "./customer-form";
import { TagsField } from "./tags-field";

/** Edits a customer beside their page, so their orders and notes stay in view. */
export function EditCustomer({ customer, onSaved, onClose }: { customer: Customer; onSaved: (customer: Customer) => void; onClose: () => void }) {
  const confirm = useConfirm();
  const [form, setForm] = useState<CustomerForm>(() => toForm(customer));
  const [tags, setTags] = useState<Tag[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  useUnsavedWarning(dirty);

  useEffect(() => {
    api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined);
  }, []);

  function change(patch: Partial<CustomerForm>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  async function close() {
    if (busy) return;
    if (dirty && !(await confirm({ title: "Discard your changes?", text: "What you changed isn't saved yet.", confirm: "Discard", cancel: "Keep editing", danger: true }))) return;
    onClose();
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
      onSaved(await api<Customer>(`/customers/${customer.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: customer.updatedAt } }));
    } catch (err) {
      fail(customerError(err, "The customer couldn't be saved. Try again."), err instanceof ApiError && err.code === "CUSTOMER_CHANGED");
      setBusy(false);
    }
  }

  return (
    <Dialog
      side
      title="Edit customer"
      description="An email address, a phone number, or both are needed."
      onClose={close}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" form="customer-form" loading={busy} disabled={!dirty}>Save changes</Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={save} noValidate className="space-y-6">
        <div ref={messages} className="empty:hidden">
          {error && (
            <Alert tone="error">
              {error.text}
              {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
            </Alert>
          )}
        </div>
        <ContactFields form={form} onChange={change} />
        <section>
          <h3 className="mb-2 text-sm font-semibold">Tags</h3>
          <TagsField tags={form.tags} used={tags} onChange={(next) => change({ tags: next })} />
        </section>
        <section className="-mx-5 -mb-5 border-t border-line"><AddressesEditor addresses={form.addresses} onChange={(addresses) => change({ addresses })} /></section>
      </form>
    </Dialog>
  );
}
