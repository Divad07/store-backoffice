"use client";

import { useSession } from "@/components/session-provider";
import { NavTabs, PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { STATUSES, type EmailStatus } from "@/lib/emails";

const TABS = [
  { href: "/marketing", label: "Overview" },
  { href: "/marketing/campaigns", label: "Campaigns" },
  { href: "/marketing/affiliates", label: "Affiliates" },
  { href: "/marketing/templates", label: "Email templates" },
  { href: "/marketing/emails", label: "Email log" },
] as const;

/** The title and the links between the marketing screens. */
export function MarketingHeading({ current, actions }: { current: (typeof TABS)[number]["href"]; actions?: React.ReactNode }) {
  const { me } = useSession();
  return (
    <div className="space-y-4">
      <PageHeader title="Marketing" description={me.permissions.marketing !== "edit" && "You can look at marketing but not change it."} actions={actions} />
      <NavTabs label="Marketing" tabs={TABS} current={current} />
    </div>
  );
}

/** One number with its name and a short explanation. Goes in a <dl>. */
export function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="px-4 py-4">
      <dt className="text-note text-muted">{label}</dt>
      <dd className="mt-0.5 text-metric">{value}</dd>
      <dd className="mt-0.5 text-note text-muted">{note}</dd>
    </div>
  );
}

export const EmailBadge = ({ value }: { value: EmailStatus }) => <Badge dot tone={STATUSES[value].tone}>{STATUSES[value].label}</Badge>;
