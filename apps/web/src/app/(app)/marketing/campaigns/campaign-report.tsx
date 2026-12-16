"use client";

import { Copy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { campaignError, CAMPAIGN_STATUSES, describeAudience, shownStatus, type Campaign, type CampaignOptions } from "@/lib/campaigns";
import { formatPrice } from "@/lib/catalog";
import type { Preview } from "@/lib/emails";
import { formatDateTime } from "@/lib/utils";
import { Figure } from "../marketing-heading";
import { EmailFrame } from "../templates/email-text-fields";

const percent = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toLocaleString("en", { maximumFractionDigits: 1 })}%` : "–");

/** A campaign that is scheduled, on its way or sent. */
export function CampaignReport({ campaign, options, onChange }: { campaign: Campaign; options: CampaignOptions; onChange: (campaign: Campaign) => void }) {
  const { me } = useSession();
  const canEdit = me.permissions.marketing === "edit";
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"cancel" | "stop" | "copy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { subject, html, counts, result } = campaign;
  const { tracking } = options.mail;
  const status = shownStatus(campaign);

  useEffect(() => {
    api<Preview>("/marketing/campaigns/preview", { method: "POST", json: { subject, html } }).then(setPreview).catch((e) => setError(campaignError(e, "The preview couldn't load.")));
  }, [subject, html]);

  async function run(action: "cancel" | "stop" | "copy") {
    if (action === "stop" && !(await confirm({ title: "Stop sending?", text: `${counts.waiting.toLocaleString("en")} emails are still waiting and won't be sent. The others can't be called back, and you can't start this campaign again.`, confirm: "Stop sending", cancel: "Keep sending", danger: true }))) return;
    setBusy(action);
    setError(null);
    try {
      if (action === "copy") {
        const copy = await api<Campaign>("/marketing/campaigns", { method: "POST", json: { name: `${campaign.name.slice(0, 73)} (copy)`, copyFrom: campaign.id } });
        router.push(`/marketing/campaigns/${copy.id}`);
        return;
      }
      onChange(await api<Campaign>(`/marketing/campaigns/${campaign.id}/${action}`, { method: "POST" }));
      toast(action === "cancel" ? "The schedule is cancelled. The campaign is a draft again." : "Stopped. The emails that were waiting won't be sent.");
    } catch (err) {
      setError(campaignError(err, "That didn't work. Try again."));
    }
    setBusy(null);
  }

  const problems = counts.bounced + counts.failed + counts.complained;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title={campaign.name}
        badges={<><Badge dot tone={CAMPAIGN_STATUSES[status].tone}>{CAMPAIGN_STATUSES[status].label}</Badge>{!canEdit && <Badge>View only</Badge>}</>}
        description={campaign.startedAt ? `Started ${formatDateTime(campaign.startedAt)}` : status === "scheduled" ? `Goes out on ${formatDateTime(campaign.scheduledAt)}` : "Starting now"}
        actions={canEdit && (
          <>
            {campaign.status === "scheduled" && <Button type="button" variant="secondary" loading={busy === "cancel"} disabled={busy !== null} onClick={() => run("cancel")}>Cancel and edit</Button>}
            {campaign.status === "sending" && <Button type="button" variant="danger" loading={busy === "stop"} disabled={busy !== null} onClick={() => run("stop")}>Stop sending</Button>}
            <Button type="button" variant="secondary" loading={busy === "copy"} disabled={busy !== null} onClick={() => run("copy")}><Copy aria-hidden />Copy</Button>
          </>
        )}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {options.mail.driver === "console" && <Alert tone="warning">Test mode: emails are printed in the server logs and don&apos;t reach customers.</Alert>}
      {campaign.startedAt && options.mail.driver !== "console" && !tracking && <Alert>Opens, clicks and orders aren&apos;t tracked yet. Add the Resend webhook to see them, as described in the README.</Alert>}
      {campaign.startedAt && campaign.recipients === 0 && <Alert tone="warning">Nobody was in the audience when it started, so nothing was sent.</Alert>}

      {campaign.startedAt && (
        <Panel>
          <dl className="grid grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-line">
            <Figure label="Sent" value={counts.sent.toLocaleString("en")} note={counts.waiting ? `${counts.waiting.toLocaleString("en")} waiting` : `Of ${campaign.recipients.toLocaleString("en")} in the audience`} />
            <Figure label="Delivered" value={tracking ? percent(counts.delivered, counts.sent) : "–"} note={tracking ? `${counts.delivered.toLocaleString("en")} emails` : "Not tracked yet"} />
            <Figure label="Opened" value={tracking ? percent(counts.opened, counts.delivered) : "–"} note={tracking ? "Approximate: some apps open emails automatically" : "Not tracked yet"} />
            <Figure label="Clicked" value={tracking ? percent(counts.clicked, counts.delivered) : "–"} note={tracking ? `${counts.clicked.toLocaleString("en")} ${counts.clicked === 1 ? "customer" : "customers"}` : "Not tracked yet"} />
          </dl>
          <dl className="grid grid-cols-2 border-t border-line lg:grid-cols-4 lg:divide-x lg:divide-line">
            <Figure label="Orders" value={tracking ? result.orders.toLocaleString("en") : "–"} note={`Within ${result.days} days after a click`} />
            <Figure label="Revenue" value={tracking ? formatPrice(result.revenue, me.currency) : "–"} note="From those orders. Paid, after refunds" />
            <Figure label="Unsubscribed" value={counts.unsubscribed.toLocaleString("en")} note="With the link in this email" />
            <Figure label="Problems" value={problems.toLocaleString("en")} note="Bounced, failed or marked as spam" />
          </dl>
        </Panel>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel>
          <PanelHeader title="Content" description="With a made-up customer" />
          <div className="space-y-3 p-5 pt-3">
            {!preview ? !error && <p className="text-sm text-muted">Loading preview…</p> : (
              <>
                <p className="break-words text-sm"><span className="text-muted">Subject: </span><span className="font-medium">{preview.subject}</span></p>
                <EmailFrame html={preview.html} title="Campaign email" />
              </>
            )}
          </div>
        </Panel>
        <Rail>
          <RailSection title="Audience"><p className="break-words">{describeAudience(campaign.audience)}</p></RailSection>
          <RailSection title="Details">
            <dl className="space-y-2">
              <div><dt className="text-note text-muted">Created</dt><dd>{formatDateTime(campaign.createdAt)}{campaign.by && `, by ${campaign.by}`}</dd></div>
              {campaign.scheduledAt && <div><dt className="text-note text-muted">Scheduled for</dt><dd>{formatDateTime(campaign.scheduledAt)}</dd></div>}
              {campaign.startedAt && <div><dt className="text-note text-muted">Started</dt><dd>{formatDateTime(campaign.startedAt)}</dd></div>}
              {campaign.stoppedAt && <div><dt className="text-note text-muted">Stopped</dt><dd>{formatDateTime(campaign.stoppedAt)}</dd></div>}
            </dl>
            {campaign.recipients > 0 && <Link href={`/marketing/emails?campaign=${campaign.id}`} className="mt-3 inline-block text-note font-medium text-primary hover:underline">See every email</Link>}
          </RailSection>
        </Rail>
      </div>
    </div>
  );
}
