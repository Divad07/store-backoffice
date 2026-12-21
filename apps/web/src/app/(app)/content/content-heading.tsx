"use client";

import { useSession } from "@/components/session-provider";
import { NavTabs, PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { isScheduled, type ContentStatus } from "@/lib/content";

const TABS = [
  { href: "/content", label: "Pages" },
  { href: "/content/posts", label: "Blog posts" },
  { href: "/content/media", label: "Files" },
] as const;

/** The title of the three content lists, with their actions. */
export function ContentHeading({ actions }: { actions?: React.ReactNode }) {
  const { me } = useSession();
  return <PageHeader title="Content" description={me.permissions.content !== "edit" && "You can look at content but not change it."} actions={actions} />;
}

/** The links between the three content lists, in the top row of each list's card. */
export function ContentTabs({ current, children }: { current: (typeof TABS)[number]["href"]; children?: React.ReactNode }) {
  return <NavTabs label="Content" tabs={TABS} current={current}>{children}</NavTabs>;
}

export function StatusBadge(item: { status: ContentStatus; publishedAt?: string | null }) {
  if (isScheduled(item)) return <Badge dot tone="info">Scheduled</Badge>;
  return <Badge dot tone={item.status === "live" ? "good" : "neutral"}>{item.status === "live" ? "Live" : "Draft"}</Badge>;
}
