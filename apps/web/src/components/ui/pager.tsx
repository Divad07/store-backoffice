"use client";

import { cn } from "@/lib/utils";

/** First, last and the pages around the current one; null is a gap. */
function pageNumbers(page: number, pages: number): (number | null)[] {
  const shown = [1, page - 1, page, page + 1, pages].filter((n, i, all) => n >= 1 && n <= pages && all.indexOf(n) === i).sort((a, b) => a - b);
  return shown.flatMap((n, i) => (i && n - shown[i - 1]! > 1 ? [null, n] : [n]));
}

export function PageButtons({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  const button = "h-8 rounded-control border border-transparent px-2.5 text-note font-medium text-ink-soft hover:bg-sunken disabled:pointer-events-none disabled:opacity-45";
  return (
    <nav aria-label="Pages of the list" className="flex items-center gap-0.5">
      <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      {pageNumbers(page, pages).map((n, i) =>
        n === null ? (
          <span key={`gap-${i}`} className="text-muted max-sm:hidden">…</span>
        ) : (
          <button key={n} type="button" aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined} className={cn(button, "max-sm:hidden", n === page && "border-line-strong bg-surface text-ink shadow-control")} onClick={() => onPage(n)}>{n}</button>
        ),
      )}
      <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}

export function Pager({ data, noun, onPage }: { data: { total: number; page: number; pages: number }; noun: string; onPage: (page: number) => void }) {
  if (!data.total) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-note">
      <span className="text-muted">
        {data.total.toLocaleString("en")} {data.total === 1 ? noun : `${noun}s`}{data.pages > 1 && `, page ${data.page} of ${data.pages}`}
      </span>
      <PageButtons page={data.page} pages={data.pages} onPage={onPage} />
    </div>
  );
}
