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
            className={cn("whitespace-nowrap border-b-2 px-0.5 pb-2.5 pt-1 text-sm font-semibold", t.href === current ? "border-shelf text-ink" : "border-transparent text-muted hover:text-ink")}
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

/** First, last and the pages around the current one; null is a gap. */
function pageNumbers(page: number, pages: number): (number | null)[] {
  const shown = [1, page - 1, page, page + 1, pages].filter((n, i, all) => n >= 1 && n <= pages && all.indexOf(n) === i).sort((a, b) => a - b);
  return shown.flatMap((n, i) => (i && n - shown[i - 1]! > 1 ? [null, n] : [n]));
}

export function Pager({ data, noun, onPage }: { data: { total: number; page: number; pages: number }; noun: string; onPage: (page: number) => void }) {
  if (!data.total) return null;
  const button = "h-8 rounded-[var(--radius-control)] border border-line bg-surface px-3 font-semibold hover:bg-canvas disabled:pointer-events-none disabled:opacity-55";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="text-muted">
        {data.total.toLocaleString("en")} {data.total === 1 ? noun : `${noun}s`}{data.pages > 1 && `, page ${data.page} of ${data.pages}`}
      </span>
      {data.pages > 1 && (
        <nav aria-label="Pages of the list" className="flex items-center gap-1.5">
          <button type="button" className={button} disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
          {pageNumbers(data.page, data.pages).map((n, i) =>
            n === null ? (
              <span key={`gap-${i}`} className="text-muted max-sm:hidden">…</span>
            ) : (
              <button key={n} type="button" aria-label={`Page ${n}`} aria-current={n === data.page ? "page" : undefined} className={cn(button, "max-sm:hidden", n === data.page && "border-shelf bg-shelf text-white hover:bg-shelf")} onClick={() => onPage(n)}>{n}</button>
            ),
          )}
          <button type="button" className={button} disabled={data.page >= data.pages} onClick={() => onPage(data.page + 1)}>Next</button>
        </nav>
      )}
    </div>
  );
}
