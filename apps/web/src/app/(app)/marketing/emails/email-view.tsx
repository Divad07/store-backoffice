"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { emailError, type EmailDetail } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { formatDateTime } from "@/lib/utils";
import { EmailBadge } from "../marketing-heading";
import { EmailFrame } from "../templates/template-editor";

/** One email as the customer got it, and what happened to it. */
export function EmailView({ id }: { id: string }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const [email, setEmail] = useState<EmailDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<EmailDetail>(`/marketing/emails/${id}`)
      .then(setEmail)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(emailError(e, "The email couldn't load. Try again."))));
  }, [id, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;
  if (missing) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold">This email doesn&apos;t exist any more</h1>
        <Button asChild className="mt-6"><Link href="/marketing/emails">Back to the email log</Link></Button>
      </div>
    );
  }

  async function resend() {
    if (!email?.orderId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/orders/${email.orderId}/emails/${email.id}/resend`, { method: "POST" });
      setNotice(`The email is on its way to ${email.toEmail} again.`);
    } catch (err) {
      setError(emailError(err, "The email couldn't be sent again. Try again."));
    }
    setBusy(false);
  }

  const events = email
    ? [
        ["Created", email.createdAt], ["Sent", email.sentAt], ["Delivered", email.deliveredAt], ["Opened", email.openedAt],
        ["Clicked", email.clickedAt], ["Bounced", email.bouncedAt], ["Marked as spam", email.complainedAt],
      ].filter((e): e is [string, string] => Boolean(e[1]))
    : [];

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div>
        <BackLink href="/marketing/emails">Back to the email log</BackLink>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-[28px] font-semibold tracking-[-0.02em]">{email ? email.subject || email.name : "Email"}</h1>
          {email && <EmailBadge value={email.status} />}
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      {email?.lastError && <Alert tone="warning">{email.status === "queued" ? "It will be tried again. " : ""}{email.lastError}</Alert>}

      {!email ? !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading email…</p></Panel> : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Panel>
            <PanelHeader title="Content" />
            <div className="p-5">
              {email.html ? <EmailFrame html={email.html} title="The email as it was sent" /> : (
                <p className="text-sm text-muted">{email.contentHidden ? "Your role can't see orders, so the content is hidden." : "The customer was deleted, and the content of their emails with them."}</p>
              )}
            </div>
          </Panel>
          <div className="space-y-6">
            <Panel>
              <PanelHeader title="Details" />
              <dl className="space-y-3 break-words p-5 text-sm">
                <div><dt className="text-muted">To</dt><dd className="font-semibold">{email.toEmail ?? "Deleted customer"}</dd></div>
                <div><dt className="text-muted">Email</dt><dd>{email.name}{email.resent && ", sent again by staff"}</dd></div>
                {email.orderNumber && <div><dt className="text-muted">Order</dt><dd>{email.orderId ? <Link href={`/orders/${email.orderId}`} className="font-semibold text-shelf hover:underline">#{email.orderNumber}</Link> : `#${email.orderNumber}`}</dd></div>}
              </dl>
              {email.html && email.status !== "queued" && me.permissions.orders === "edit" && (
                <div className="border-t border-line-soft p-5"><Button type="button" variant="secondary" size="sm" loading={busy} disabled={notice !== null} onClick={resend}>Send again</Button></div>
              )}
            </Panel>
            <Panel>
              <PanelHeader title="What happened" />
              <ol className="space-y-3 p-5 text-sm">
                {events.map(([label, at]) => <li key={label}><p className="font-medium">{label}</p><p className="text-[13px] text-muted">{formatDateTime(at)}</p></li>)}
              </ol>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
