"use client";

import Link from "next/link";
import { useSession } from "@/components/session-provider";
import { PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { isScheduled, type ContentStatus } from "@/lib/content";
import { cn } from "@/lib/utils";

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

/**
 * The links between the three content lists. They sit in the top row of each list's card, so
 * they stay in the same place whichever list is open. `children` go on the right of the row.
 */
export function ContentTabs({ current, children, className }: { current: (typeof TABS)[number]["href"]; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft px-2 py-2", className)}>
      <nav aria-label="Content" className="flex min-w-0 gap-0.5 overflow-x-auto">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === current ? "page" : undefined}
            className={cn(
              "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-control px-3 text-sm",
              t.href === current ? "bg-line font-semibold text-ink" : "font-medium text-muted hover:bg-sunken hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children && <div className="flex min-w-0 flex-1 justify-end">{children}</div>}
    </div>
  );
}

export function StatusBadge(item: { status: ContentStatus; publishedAt?: string | null }) {
  if (isScheduled(item)) return <Badge dot tone="info">Scheduled</Badge>;
  return <Badge dot tone={item.status === "live" ? "good" : "neutral"}>{item.status === "live" ? "Live" : "Draft"}</Badge>;
}
