"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { emailError, type EmailDetail } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { formatDateTime } from "@/lib/utils";
import { EmailBadge } from "../marketing-heading";
import { EmailFrame } from "../templates/email-text-fields";

/** One email as the customer got it, and what happened to it. */
export function EmailView({ id }: { id: string }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const [email, setEmail] = useState<EmailDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!allowed) return;
    api<EmailDetail>(`/marketing/emails/${id}`)
      .then(setEmail)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(emailError(e, "The email couldn't load. Try again."))));
  }, [id, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;
  if (missing) return <PageMessage title="This email doesn't exist any more" href="/marketing/emails" link="Back to the email log" />;

  async function resend() {
    if (!email?.orderId) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/orders/${email.orderId}/emails/${email.id}/resend`, { method: "POST" });
      setResent(true);
      toast(`The email is on its way to ${email.toEmail} again.`);
    } catch (err) {
      setError(emailError(err, "The email couldn't be sent again. Try again."));
    }
    setBusy(false);
  }

  const events = email
    ? [
        ["Created", email.createdAt], ["Sent", email.sentAt], ["Delivered", email.deliveredAt], ["Opened", email.openedAt],
        ["Clicked", email.clickedAt], ["Bounced", email.bouncedAt], ["Marked as spam", email.complainedAt],
        ["Unsubscribed", email.unsubscribedAt],
      ].filter((e): e is [string, string] => Boolean(e[1]))
    : [];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={email ? email.subject || email.name : "Email"}
        badges={email && <EmailBadge value={email.status} />}
        actions={email?.html && email.orderId && email.status !== "queued" && me.permissions.orders === "edit" && <Button type="button" variant="secondary" loading={busy} disabled={resent} onClick={resend}>Send again</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {email?.lastError && <Alert tone="warning">{email.status === "queued" ? "It will be tried again. " : ""}{email.lastError}</Alert>}

      {!email ? !error && <RecordSkeleton label="Loading email" /> : (
        <div className="record-grid">
          <Panel>
            <PanelHeader title="Content" />
            <div className="p-4 pt-3">
              {email.html ? <EmailFrame html={email.html} title="The email as it was sent" /> : (
                <p className="text-sm text-muted">{email.contentHidden ? `Your role can't see ${email.campaignId ? "customers" : email.kind === "support_reply" ? "support tickets" : "orders"}, so the content is hidden.` : `The ${email.affiliateId ? "affiliate" : "customer"} was deleted, and the content of their emails with them.`}</p>
              )}
            </div>
          </Panel>
          <Rail>
            <RailSection title="Details">
              <dl className="space-y-2 break-words">
                <div><dt className="text-note text-muted">To</dt><dd>{email.toEmail ?? (email.affiliateId ? "Deleted affiliate" : "Deleted customer")}</dd></div>
                {email.affiliateId && email.toEmail && <div><dt className="text-note text-muted">Affiliate</dt><dd><Link href={`/marketing/affiliates/${email.affiliateId}`} className="font-medium text-primary hover:underline">Open affiliate</Link></dd></div>}
                {email.ticketId && <div><dt className="text-note text-muted">Support</dt><dd><Link href={`/support/${email.ticketId}`} className="font-medium text-primary hover:underline">Open ticket</Link></dd></div>}
                {email.campaignId && <div><dt className="text-note text-muted">Campaign</dt><dd><Link href={`/marketing/campaigns/${email.campaignId}`} className="font-medium text-primary hover:underline">{email.campaignName}</Link></dd></div>}
                <div><dt className="text-note text-muted">Email</dt><dd>{email.name}{email.resent && ", sent again by staff"}</dd></div>
                {email.orderNumber && <div><dt className="text-note text-muted">Order</dt><dd>{email.orderId ? <Link href={`/orders/${email.orderId}`} className="font-medium text-primary hover:underline">#{email.orderNumber}</Link> : `#${email.orderNumber}`}</dd></div>}
              </dl>
            </RailSection>
            <RailSection title="What happened">
              <ol className="space-y-1.5">
                {events.map(([label, at]) => <li key={label} className="flex flex-wrap justify-between gap-x-3"><span>{label}</span><span className="text-note text-muted">{formatDateTime(at)}</span></li>)}
              </ol>
            </RailSection>
          </Rail>
        </div>
      )}
    </div>
  );
}
