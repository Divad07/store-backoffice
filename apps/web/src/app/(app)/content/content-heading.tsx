"use client";

import { useSession } from "@/components/session-provider";
import { NavTabs, PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { isScheduled, type ContentStatus } from "@/lib/content";

const TABS = [
  { href: "/content", label: "Pages and banners" },
  { href: "/content/posts", label: "Blog posts" },
  { href: "/content/media", label: "Media library" },
] as const;

/** The title and the links between the three content lists. */
export function ContentHeading({ current, actions }: { current: (typeof TABS)[number]["href"]; actions?: React.ReactNode }) {
  const { me } = useSession();
  return (
    <div className="space-y-4">
      <PageHeader title="Content" description={me.permissions.content !== "edit" && "You can look at content but not change it."} actions={actions} />
      <NavTabs label="Content" tabs={TABS} current={current} />
    </div>
  );
}

export function StatusBadge(item: { status: ContentStatus; publishedAt?: string | null }) {
  if (isScheduled(item)) return <Badge dot tone="info">Scheduled</Badge>;
  return <Badge dot tone={item.status === "live" ? "good" : "neutral"}>{item.status === "live" ? "Live" : "Draft"}</Badge>;
}
