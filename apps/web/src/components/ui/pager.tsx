"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/** Rows per page on every table. Fixed, so lists look and behave the same everywhere. */
export const PAGE_SIZE = 50;

const plural = (n: number, noun: string) => `${n.toLocaleString("en")} ${n === 1 ? noun : `${noun}s`}`;

/**
 * The foot of a table: "1–50 of 312 orders" and previous / next. The arrows are left out when one
 * page holds everything. No page numbers: people narrow a list with search and filters instead of
 * jumping to page 17, and previous / next keeps the door open to cursor paging on big tables.
 */
export function Pagination({ page, pages, total, shown, noun, pageSize = PAGE_SIZE, onPage, className }: {
  page: number;
  pages: number;
  total: number;
  /** Rows on this page. */
  shown: number;
  noun: string;
  pageSize?: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const arrow = "grid size-7 place-items-center rounded-control text-ink hover:bg-line-soft disabled:pointer-events-none disabled:text-faint";
  return (
    <div className={cn("flex min-h-11 items-center justify-between gap-3 border-t border-line-soft text-note", className)}>
      <span className="text-muted" role="status">
        {pages > 1 ? `${from.toLocaleString("en")}–${(from + shown - 1).toLocaleString("en")} of ${plural(total, noun)}` : plural(total, noun)}
      </span>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-1">
          <button type="button" className={arrow} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" title="Previous page">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button type="button" className={arrow} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page" title="Next page">
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  );
}

/** The foot of a list you browse by eye, such as an image grid: how many are shown, and a button for the next batch. */
export function LoadMore({ shown, total, noun, loading, onMore, label = "Load more", className }: {
  shown: number;
  total: number;
  noun: string;
  loading?: boolean;
  onMore: () => void;
  label?: string;
  className?: string;
}) {
  if (!total) return null;
  return (
    <div className={cn("flex min-h-11 flex-wrap items-center justify-between gap-3 border-t border-line-soft text-note", className)}>
      <span className="text-muted" role="status">{shown < total ? `${shown.toLocaleString("en")} of ${plural(total, noun)}` : plural(total, noun)}</span>
      {shown < total && <Button type="button" variant="secondary" size="sm" loading={loading} onClick={onMore}>{label}</Button>}
    </div>
  );
}
