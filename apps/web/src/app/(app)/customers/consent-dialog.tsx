"use client";

import { useState } from "react";
import type { ActivityEvent } from "@/components/activity";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Field, Input } from "@/components/ui/form";
import { api } from "@/lib/api";
import { customerError, type Consent, type Customer } from "@/lib/customers";

const ENDED: Record<Consent["reason"], string> = {
  staff: "Unsubscribed from marketing emails by staff.",
  link: "Unsubscribed with the link in an email.",
  bounced: "Marketing emails stopped: their email address doesn't work.",
  complained: "Marketing emails stopped: they marked an email as spam.",
  email_changed: "Marketing emails stopped: their email address changed.",
};

/** A change of the subscription, for the timeline. The history is the proof of consent. */
export const consentEvent = (c: Consent): ActivityEvent => ({
  at: c.createdAt,
  label: c.subscribed ? "Agreed to marketing emails." : ENDED[c.reason],
  detail: [c.subscribed && c.note, c.by && `recorded by ${c.by}`].filter(Boolean).join(", "),
});

/** Records that a customer agreed to receive campaigns, and how. */
export function ConsentDialog({ customer, onSaved, onClose }: { customer: Customer; onSaved: (customer: Customer) => void; onClose: () => void }) {
  const [how, setHow] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<Customer>(`/customers/${customer.id}/consent`, { method: "PUT", json: { subscribed: true, how } }));
    } catch (err) {
      setError(customerError(err, "The consent couldn't be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Record consent"
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="consent-form" loading={busy} disabled={!how.trim()}>They agreed</Button>
        </>
      }
    >
      <form id="consent-form" onSubmit={save} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-sm text-ink-soft">Only do this if {customer.name} told you they want news and offers at <span className="break-all font-medium">{customer.email}</span>. Placing an order isn&apos;t enough.</p>
        {customer.consents[0]?.reason === "complained" && <Alert tone="warning">They marked an earlier email as spam.</Alert>}
        {customer.consents[0]?.reason === "bounced" && <Alert tone="warning">An earlier email to them bounced. Check the address with them first.</Alert>}
        <Field label="How did they agree?" htmlFor="how" required hint="For example: asked at the counter, or ticked the box on the paper form.">
          <Input id="how" value={how} maxLength={200} autoComplete="off" onChange={(e) => setHow(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
