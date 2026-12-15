"use client";

import { useSession } from "@/components/session-provider";
import { NavTabs, PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { STATUSES, type EmailStatus } from "@/lib/emails";

const TABS = [
  { href: "/marketing", label: "Overview" },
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

export const EmailBadge = ({ value }: { value: EmailStatus }) => <Badge dot tone={STATUSES[value].tone}>{STATUSES[value].label}</Badge>;
