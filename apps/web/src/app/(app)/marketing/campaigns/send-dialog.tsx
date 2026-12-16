"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { Segmented } from "@/components/ui/page";
import { api } from "@/lib/api";
import { campaignError, describeAudience, type Campaign } from "@/lib/campaigns";
import { formatDateTime } from "@/lib/utils";

const WHEN = [{ value: "now", label: "Now" }, { value: "later", label: "Later" }] as const;

/** The last look before customers get it. */
export function SendDialog({ campaign, count, testMode, onSent, onClose }: { campaign: Campaign; count: number; testMode: boolean; onSent: (campaign: Campaign) => void; onClose: () => void }) {
  const toast = useToast();
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const people = `${count.toLocaleString("en")} ${count === 1 ? "customer" : "customers"}`;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const sent = await api<Campaign>(`/marketing/campaigns/${campaign.id}/send`, { method: "POST", json: { editedAt: campaign.editedAt, at: when === "now" ? null : new Date(at).toISOString() } });
      toast(when === "now" ? "The campaign is on its way." : `Scheduled for ${formatDateTime(sent.scheduledAt)}.`);
      // The editor, and this dialog with it, makes way for the report.
      onSent(sent);
    } catch (err) {
      setError(campaignError(err, "The campaign couldn't be sent. Try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Send campaign"
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="send-form" loading={busy} disabled={when === "now" ? !count : !at}>{when === "now" ? `Send to ${people}` : "Schedule"}</Button>
        </>
      }
    >
      <form id="send-form" onSubmit={send} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {testMode && <Alert tone="warning">Test mode: the emails are printed in the server logs and don&apos;t reach customers.</Alert>}
        <dl className="space-y-2 text-sm">
          <div><dt className="text-note text-muted">Subject</dt><dd className="break-words font-medium">{campaign.subject}</dd></div>
          <div><dt className="text-note text-muted">To</dt><dd className="break-words">{describeAudience(campaign.audience)}: {people} now</dd></div>
        </dl>
        <div className="flex items-center gap-3 text-sm"><span className="text-note font-medium">When</span><Segmented label="When" options={WHEN} value={when} onChange={setWhen} /></div>
        {when === "later" && (
          <Field label="Date and time" htmlFor="at" required hint={`Your local time (${Intl.DateTimeFormat().resolvedOptions().timeZone}). Who gets it is decided at that moment.`}>
            <Input id="at" type="datetime-local" max="9999-12-31T23:59" value={at} onChange={(e) => setAt(e.target.value)} />
          </Field>
        )}
        <p className="text-note text-muted">{when === "now" ? "Emails that were sent can't be called back." : "You can cancel it until then."}</p>
      </form>
    </Dialog>
  );
}
