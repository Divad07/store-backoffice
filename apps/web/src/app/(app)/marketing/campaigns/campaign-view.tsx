"use client";

import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { api, ApiError } from "@/lib/api";
import { campaignError, shownStatus, type Campaign, type CampaignOptions } from "@/lib/campaigns";
import { canView } from "@/lib/permissions";
import { CampaignEditor } from "./campaign-editor";
import { CampaignReport } from "./campaign-report";

const REFRESH_MS = 4000;

/** A draft opens in the editor. Once it is scheduled or sent, it can't change any more and shows how it goes. */
export function CampaignView({ id }: { id: string }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [options, setOptions] = useState<CampaignOptions | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    Promise.all([api<Campaign>(`/marketing/campaigns/${id}`), api<CampaignOptions>("/marketing/campaigns/options")])
      .then(([c, o]) => { setCampaign(c); setOptions(o); })
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(campaignError(e, "The campaign couldn't load. Try again."))));
  }, [id, allowed]);

  // Follow it while it is being sent.
  useEffect(() => {
    if (!campaign || shownStatus(campaign) !== "sending") return;
    let current = true;
    const timer = setTimeout(() => {
      api<Campaign>(`/marketing/campaigns/${id}`)
        .then((c) => { if (current) setCampaign(c); })
        // A new object, so it tries again.
        .catch(() => { if (current) setCampaign((c) => c && { ...c }); });
    }, REFRESH_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [campaign, id]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;
  if (missing) return <PageMessage title="This campaign doesn't exist any more" href="/marketing/campaigns" link="Back to campaigns" />;
  if (!campaign || !options) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <PageHeader title="Campaign" />
        {error ? <Alert tone="error">{error}</Alert> : <RecordSkeleton label="Loading campaign" />}
      </div>
    );
  }
  return campaign.status === "draft"
    ? <CampaignEditor campaign={campaign} options={options} onChange={setCampaign} />
    : <CampaignReport campaign={campaign} options={options} onChange={setCampaign} />;
}
