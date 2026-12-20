"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { campaignError, CAMPAIGN_STATUSES, shownStatus, type CampaignOptions, type CampaignSummary } from "@/lib/campaigns";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDateTime } from "@/lib/utils";
import { MarketingHeading } from "../marketing-heading";
import { NewCampaign } from "./new-campaign";

const FILTERS = ["q", "status"] as const;

/** Nothing to show before it started, or when Resend doesn't report back. */
const number = (c: CampaignSummary, value: number, known = true) => <span className="text-ink-soft">{c.startedAt && known ? value.toLocaleString("en") : "–"}</span>;

const columns = (tracking: boolean): Column<CampaignSummary>[] => [
  {
    label: "Campaign",
    main: true,
    sort: { by: "name", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (c) => (
      <>
        <Link href={`/marketing/campaigns/${c.id}`} className={rowLink}>{c.name}</Link>
        <span className="block truncate text-note text-muted">{c.subject || "No subject yet"}</span>
      </>
    ),
  },
  { label: "Status", cell: (c) => { const s = CAMPAIGN_STATUSES[shownStatus(c)]; return <Badge dot tone={s.tone}>{s.label}</Badge>; } },
  { label: "Goes out", className: "max-lg:hidden", cell: (c) => <span className="text-ink-soft">{formatDateTime(c.startedAt ?? c.scheduledAt)}</span> },
  { label: "Sent", className: "max-md:hidden", align: "right", cell: (c) => number(c, c.counts.sent) },
  { label: "Opened", className: "max-md:hidden", align: "right", cell: (c) => number(c, c.counts.opened, tracking) },
  { label: "Clicked", className: "max-md:hidden", align: "right", cell: (c) => number(c, c.counts.clicked, tracking) },
  { label: "Unsubscribed", className: "max-xl:hidden", align: "right", cell: (c) => number(c, c.counts.unsubscribed) },
  { label: "Created", className: "max-xl:hidden", align: "right", sort: { by: "newest", first: "desc", asc: "oldest first", desc: "newest first" }, cell: (c) => <span className="text-ink-soft">{formatDateTime(c.createdAt)}</span> },
];

export function CampaignList() {
  const { me } = useSession();
  const router = useRouter();
  const allowed = canView(me.permissions, "marketing");
  const canEdit = me.permissions.marketing === "edit";
  const list = useList<CampaignSummary>({ path: "/marketing/campaigns", endpoint: "/marketing/campaigns", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [options, setOptions] = useState<CampaignOptions | null>(null);
  const [adding, setAdding] = useState(false);

  // The list works without them.
  useEffect(() => {
    if (allowed) api<CampaignOptions>("/marketing/campaigns/options").then(setOptions).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;

  return (
    <div className="flex flex-col gap-4">
      <MarketingHeading current="/marketing/campaigns" actions={canEdit && <Button type="button" onClick={() => setAdding(true)}><Plus aria-hidden />New campaign</Button>} />
      {error != null && <Alert tone="error">{campaignError(error, "The campaigns couldn't load. Try again.")}</Alert>}
      {options && (
        <Alert>
          {options.subscribed === 0 ? "No customer agreed to receive campaigns yet. " : `${options.subscribed.toLocaleString("en")} ${options.subscribed === 1 ? "customer agrees" : "customers agree"} to receive campaigns. `}
          Only they get them. Staff record it on the customer&apos;s page.{" "}
          {canView(me.permissions, "customers") && <Link href={options.subscribed ? "/customers?subscribed=yes" : "/customers"} className="font-medium underline">{options.subscribed ? "See who" : "Go to customers"}</Link>}
        </Alert>
      )}
      <DataTable
        list={list}
        columns={columns(options?.mail.tracking ?? false)}
        defaultSort="newest"
        noun="campaign"
        searchLabel="Search by name or subject"
        filters={
          <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1">
            <option value="">Any status</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="started">Sent</option>
          </Select>
        }
        empty={
          <EmptyState title="No campaigns yet" action={canEdit && <Button type="button" variant="secondary" onClick={() => setAdding(true)}>Write the first campaign</Button>}>
            News and offers by email, to customers who agreed to receive them.
          </EmptyState>
        }
      />
      {adding && <NewCampaign onClose={() => setAdding(false)} onCreated={(id) => router.push(`/marketing/campaigns/${id}`)} />}
    </div>
  );
}
