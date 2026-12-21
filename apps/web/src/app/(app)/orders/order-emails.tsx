"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Select } from "@/components/ui/form";
import { useConfirm } from "@/components/ui/feedback";
import { RailSection } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { emailError, type EmailSummary } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { formatDateTime } from "@/lib/utils";
import { EmailBadge } from "../marketing/marketing-heading";

/** Emails the customer got about this order. `version` changes with the order, so a new email shows up by itself. The page keeps them, because the timeline shows them too. */
export function OrderEmails({ orderId, version, hasAddress, emails, onLoaded: setEmails }: { orderId: string; version: string; hasAddress: boolean; emails: EmailSummary[] | null; onLoaded: (emails: EmailSummary[]) => void }) {
  const { me } = useSession();
  const confirm = useConfirm();
  const canEdit = me.permissions.orders === "edit";
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The emails staff send themselves. */
  const [choices, setChoices] = useState<{ key: string; name: string }[]>([]);
  const [choice, setChoice] = useState("");

  const load = useCallback(
    () => api<EmailSummary[]>(`/orders/${orderId}/emails`).then(setEmails).catch((e) => setError(emailError(e, "The emails couldn't load."))),
    [orderId, setEmails],
  );
  useEffect(() => void load(), [load, version]);
  useEffect(() => {
    if (canEdit && hasAddress) api<typeof choices>("/orders/email-templates").then(setChoices).catch(() => {});
  }, [canEdit, hasAddress]);

  // Look again shortly while one is being sent, but not for ever: a retry can be hours away.
  const waiting = emails?.filter((e) => e.status === "queued" && !e.lastError).length ?? 0;
  useEffect(() => {
    if (!waiting) return;
    const timers = [1500, 5000, 15000].map((ms) => setTimeout(load, ms));
    return () => timers.forEach(clearTimeout);
  }, [waiting, load]);

  async function resend(email: EmailSummary) {
    setBusy(email.id);
    setError(null);
    try {
      await api(`/orders/${orderId}/emails/${email.id}/resend`, { method: "POST" });
      await load();
    } catch (err) {
      setError(emailError(err, "The email couldn't be sent again. Try again."));
    }
    setBusy(null);
  }

  async function send() {
    const name = choices.find((c) => c.key === choice)?.name;
    if (!name || !(await confirm({ title: `Send “${name}” now?`, text: "The customer gets this email straight away.", confirm: "Send email" }))) return;
    setBusy("new");
    setError(null);
    try {
      await api(`/orders/${orderId}/emails`, { method: "POST", json: { template: choice } });
      setChoice("");
      await load();
    } catch (err) {
      setError(emailError(err, "The email couldn't be sent. Try again."));
    }
    setBusy(null);
  }

  return (
    <RailSection title="Emails to the customer">
      <div className="space-y-3">
        {error && <Alert tone="error">{error}</Alert>}
        {emails?.length === 0 && <p className="text-muted">{hasAddress ? "None sent about this order." : "This customer gave no email address."}</p>}
        {emails && emails.length > 0 && (
          <ul className="divide-y divide-line-soft">
            {emails.map((e) => (
              <li key={e.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                <p className="flex flex-wrap items-center justify-between gap-2">
                  {canView(me.permissions, "marketing") ? <Link href={`/marketing/emails/${e.id}`} className="font-medium hover:underline">{e.name}</Link> : <span className="font-medium">{e.name}</span>}
                  <EmailBadge value={e.status} />
                </p>
                <p className="text-note text-muted">{formatDateTime(e.createdAt)}{e.resent && ", sent again"}</p>
                {e.lastError && <p className="break-words text-note text-danger">{e.lastError}</p>}
                {canEdit && e.toEmail && e.status !== "queued" && (
                  <button type="button" disabled={busy !== null} onClick={() => resend(e)} className="text-note font-medium text-primary hover:underline disabled:opacity-55">{busy === e.id ? "Sending…" : "Send again"}</button>
                )}
              </li>
            ))}
          </ul>
        )}
        {choices.length > 0 && (
          <div className="flex gap-2 pt-1">
            <Select aria-label="Email to send" value={choice} onChange={(e) => setChoice(e.target.value)} className="min-w-0 flex-1">
              <option value="">Choose an email</option>
              {choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </Select>
            <Button type="button" variant="secondary" loading={busy === "new"} disabled={!choice || busy !== null} onClick={send}>Send</Button>
          </div>
        )}
      </div>
    </RailSection>
  );
}
