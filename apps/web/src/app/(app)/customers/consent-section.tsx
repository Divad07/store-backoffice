"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { Badge, RailSection } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { customerError, type Consent, type Customer } from "@/lib/customers";
import { formatDateTime } from "@/lib/utils";

const ENDED: Record<Consent["reason"], string> = {
  staff: "Unsubscribed by staff",
  link: "Unsubscribed with the link in an email",
  bounced: "Stopped: their email address doesn't work",
  complained: "Stopped: they marked an email as spam",
  email_changed: "Stopped: their email address changed",
};

/** Whether a customer agreed to receive campaigns, with the history as proof. */
export function ConsentSection({ customer, canEdit, onChange }: { customer: Customer; canEdit: boolean; onChange: (customer: Customer) => void }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subscribed = customer.subscribedAt !== null;

  async function stop() {
    if (!(await confirm({ title: `Unsubscribe ${customer.name}?`, text: "They won't get campaigns any more. To start again, they have to agree again.", confirm: "Unsubscribe" }))) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await api<Customer>(`/customers/${customer.id}/consent`, { method: "PUT", json: { subscribed: false } }));
      toast("Unsubscribed.");
    } catch (err) {
      setError(customerError(err, "That didn't work. Try again."));
    }
    setBusy(false);
  }

  return (
    <RailSection title="Marketing emails">
      <Badge dot tone={subscribed ? "good" : "neutral"}>{subscribed ? "Subscribed" : "Not subscribed"}</Badge>
      {error && <Alert tone="error" className="mt-3">{error}</Alert>}
      {customer.consents.length > 0 && (
        <ol className="mt-3 max-h-56 space-y-2 overflow-y-auto break-words text-note">
          {customer.consents.map((c) => (
            <li key={c.id}>
              {c.subscribed ? `Agreed: ${c.note}` : ENDED[c.reason]}
              <span className="block text-muted">{formatDateTime(c.createdAt)}{c.by && `, recorded by ${c.by}`}</span>
            </li>
          ))}
        </ol>
      )}
      {canEdit && (subscribed ? (
        <Button type="button" variant="secondary" size="sm" className="mt-3" loading={busy} onClick={stop}>Unsubscribe</Button>
      ) : customer.email ? (
        <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={() => setAsking(true)}>Record consent</Button>
      ) : <p className="mt-3 text-note text-muted">Add an email address first.</p>)}
      {asking && <ConsentDialog customer={customer} onClose={() => setAsking(false)} onSaved={(c) => { setAsking(false); onChange(c); toast("Consent recorded."); }} />}
    </RailSection>
  );
}

function ConsentDialog({ customer, onSaved, onClose }: { customer: Customer; onSaved: (customer: Customer) => void; onClose: () => void }) {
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
