"use client";

import Link from "next/link";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/panel";
import { isScheduled, type ContentStatus } from "@/lib/content";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/content", label: "Pages and banners" },
  { href: "/content/posts", label: "Blog posts" },
  { href: "/content/media", label: "Media library" },
] as const;

/** The title and the links between the three content lists. */
export function ContentHeading({ current }: { current: (typeof TABS)[number]["href"] }) {
  const { me } = useSession();
  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Content</h1>
      {me.permissions.content !== "edit" && <p className="mt-1 text-sm text-muted">You can look at content but not change it.</p>}
      <nav aria-label="Content" className="mt-4 flex gap-5 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === current ? "page" : undefined}
            className={cn("whitespace-nowrap border-b-2 px-0.5 pb-2.5 pt-1 text-sm font-semibold", t.href === current ? "border-primary text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function StatusBadge(item: { status: ContentStatus; publishedAt?: string | null }) {
  if (isScheduled(item)) return <Badge tone="warn">Scheduled</Badge>;
  return <Badge tone={item.status === "live" ? "good" : "neutral"}>{item.status === "live" ? "Live" : "Draft"}</Badge>;
}
