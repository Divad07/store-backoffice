"use client";

import { usePathname } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { NavTabs, PageHeader, navTrail } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { STATUSES, type EmailStatus } from "@/lib/emails";

/** The title of a marketing screen. The sidebar has the links between them. */
export function MarketingHeading({ title, actions }: { title: string; actions?: React.ReactNode }) {
  const { me } = useSession();
  return <PageHeader title={title} description={me.permissions.marketing !== "edit" && "You can look at marketing but not change it."} actions={actions} />;
}

/** The links between the email screens, which share one link in the sidebar. For the top row of their card. */
export function EmailTabs() {
  const { child, screen } = navTrail(usePathname());
  return child?.tabs && screen && <NavTabs label={child.label} tabs={child.tabs} current={screen.href} />;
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
