"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Field, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { customerError, type Customer } from "@/lib/customers";

/** Edits the one note beside a customer. Comments are on the timeline. */
export function NoteDialog({ customer, onSaved, onClose }: { customer: Customer; onSaved: (customer: Customer) => void; onClose: () => void }) {
  const [note, setNote] = useState(customer.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);
  const close = () => { if (!busy) onClose(); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<Customer>(`/customers/${customer.id}/note`, { method: "PUT", json: { note, updatedAt: customer.updatedAt } }));
    } catch (err) {
      setError({ text: customerError(err, "The note couldn't be saved. Try again."), reload: err instanceof ApiError && err.code === "CUSTOMER_CHANGED" });
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Edit note"
      onClose={close}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" form="customer-note-form" loading={busy}>Save</Button>
        </>
      }
    >
      <form id="customer-note-form" className="space-y-4" onSubmit={save} noValidate>
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        <Field label="Note" htmlFor="customer-note" hint="Only staff see it. It is part of the customer's data export.">
          <Textarea id="customer-note" rows={4} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
