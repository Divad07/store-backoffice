"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from "lucide-react";
import * as React from "react";
import type { List } from "@/lib/use-list";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input, Select } from "./form";
import { PageButtons } from "./pager";
import { Skeleton } from "./page";

type Direction = "asc" | "desc";
const PAGE_SIZES = [25, 50, 100];

export interface Column<T> {
  label: string;
  cell: (row: T) => React.ReactNode;
  /** Takes the width the other columns leave, and shortens long text. One per table. */
  main?: boolean;
  align?: "right";
  /** For the header and the cells, e.g. the screen sizes that show this column. */
  className?: string;
  /** `by` is the API's name; `first` is the direction the API uses when none is given. */
  sort?: { by: string; first: Direction; asc: string; desc: string };
}

export interface View { label: string; filters: Record<string, string> }

interface Props<T extends { id: string }> {
  list: List<T>;
  columns: Column<T>[];
  /** The API's own order when the address has none. */
  defaultSort: string;
  noun: string;
  searchLabel: string;
  /** Dropdowns beside the search box. */
  filters: React.ReactNode;
  /** One-click filters for the questions people ask every day. Each sets all of its `filters`. */
  views?: View[];
  /** Shown when there is nothing at all, not even without filters. */
  empty: React.ReactNode;
}

/** The link in a row's main cell. It covers the whole row. */
export const rowLink = "block truncate font-medium after:absolute after:inset-0";

/** The back office's standard list, from edge to edge of the page: views, search and filters, sortable columns, pages. The server does the work, see useList. */
export function DataTable<T extends { id: string }>({ list, columns, defaultSort, noun, searchLabel, filters, views, empty }: Props<T>) {
  const { data, loading, error, query, setQuery, value, go, filtered, clear } = list;
  const sorts = columns.flatMap((c) => (c.sort ? [{ label: c.label, ...c.sort }] : []));
  const by = value("sort") || defaultSort;
  const dir = (value("dir") || sorts.find((s) => s.by === by)?.first) as Direction | undefined;

  function sortBy(nextBy: string, nextDir: Direction) {
    const usual = nextBy === defaultSort && nextDir === sorts.find((s) => s.by === nextBy)?.first;
    go(usual ? { sort: "", dir: "" } : { sort: nextBy, dir: nextDir });
  }

  const pageSize = Number(value("pageSize")) || PAGE_SIZES[0]!;
  const from = data ? (data.page - 1) * pageSize + 1 : 0;
  const link = "font-medium text-primary hover:underline";

  return (
    <section className="page-bleed border-y border-line bg-surface">
      {views && <Views views={views} value={value} onPick={go} />}
      <div className="page-x flex flex-wrap items-center gap-2 border-b border-line py-2.5">
        <form className="relative min-w-0 flex-1 basis-full lg:max-w-sm lg:basis-64" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-faint" aria-hidden />
          <Input type="search" enterKeyHint="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          <button type="submit" className="sr-only">Search</button>
        </form>
        {filters}
        {/* Smaller screens hide some columns, and their headers with them. */}
        <Select aria-label="Sort by" value={`${by} ${dir}`} onChange={(e) => { const [b, d] = e.target.value.split(" "); sortBy(b!, d as Direction); }} className="w-auto min-w-[150px] max-sm:flex-1 xl:hidden">
          {sorts.flatMap((s) => (s.first === "asc" ? (["asc", "desc"] as const) : (["desc", "asc"] as const)).map((d) => <option key={`${s.by} ${d}`} value={`${s.by} ${d}`}>{s.label}: {s[d]}</option>))}
        </Select>
        {filtered && <Button type="button" variant="ghost" onClick={clear}>Clear</Button>}
      </div>

      {error != null && !data ? (
        // The page's own message says what went wrong.
        <p className="px-5 py-14 text-center text-sm text-muted">Nothing to show.</p>
      ) : data?.items.length === 0 ? (
        data.total > 0 ? (
          <p className="px-5 py-14 text-center text-sm text-muted">There is nothing on this page. <button type="button" className={link} onClick={() => go({ page: "" })}>Go to the first page</button></p>
        ) : filtered ? (
          <p className="px-5 py-14 text-center text-sm text-muted">No {noun}s match. <button type="button" className={link} onClick={clear}>Clear filters</button></p>
        ) : empty
      ) : (
        <table className="w-full text-sm" aria-busy={loading}>
          {/* Stays in view under the top bar. The line is a shadow because borders don't move with it. */}
          <thead className="sticky top-14 z-10 bg-canvas shadow-[inset_0_-1px_0_var(--color-line)]">
            <tr>
              {columns.map((c) => {
                const active = c.sort?.by === by;
                const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.label}
                    scope="col"
                    aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("h-9 whitespace-nowrap px-3 text-left text-xs font-medium text-muted first:pl-[var(--page-x)] last:pr-[var(--page-x)]", c.align === "right" && "text-right", c.className)}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        title={active ? `Sorted: ${c.sort[dir ?? c.sort.first]}` : `Sort: ${c.sort[c.sort.first]}`}
                        onClick={() => sortBy(c.sort!.by, active ? (dir === "asc" ? "desc" : "asc") : c.sort!.first)}
                        className={cn("group inline-flex h-7 items-center gap-1 rounded hover:text-ink", c.align === "right" && "flex-row-reverse", active && "text-ink")}
                      >
                        {c.label}
                        <Icon className={cn("size-3 shrink-0", !active && "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100")} aria-hidden />
                      </button>
                    ) : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={cn("divide-y divide-line-soft transition-opacity", loading && data && "opacity-50")}>
            {!data && Array.from({ length: 10 }, (_, i) => (
              <tr key={i}><td colSpan={columns.length} className="page-x py-4"><Skeleton className="h-4" /></td></tr>
            ))}
            {data?.items.map((row) => (
              <tr key={row.id} className="relative hover:bg-canvas">
                {columns.map((c) => (
                  <td key={c.label} className={cn("h-13 px-3 py-2 first:pl-[var(--page-x)] last:pr-[var(--page-x)]", c.main ? "w-full max-w-0" : "whitespace-nowrap", c.align === "right" && "text-right", c.className)}>{c.cell(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {data && data.items.length > 0 && (
        <div className="page-x flex flex-wrap items-center justify-between gap-3 border-t border-line py-2.5 text-note">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-muted">
            <span role="status">{from.toLocaleString("en")}–{(from + data.items.length - 1).toLocaleString("en")} of {data.total.toLocaleString("en")} {data.total === 1 ? noun : `${noun}s`}</span>
            <label className="flex items-center gap-2">
              Rows per page
              <Select value={pageSize} onChange={(e) => go({ pageSize: Number(e.target.value) === PAGE_SIZES[0] ? "" : e.target.value })} className="h-8 w-auto text-note">
                {[...new Set([...PAGE_SIZES, pageSize])].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </label>
          </div>
          <PageButtons page={data.page} pages={data.pages} onPage={(page) => go({ page: String(page) })} />
        </div>
      )}
    </section>
  );
}

/** The view is the one whose filters are all in the address, so a dropdown can also lead to it. */
function Views({ views, value, onPick }: { views: View[]; value: (name: string) => string; onPick: (filters: Record<string, string>) => void }) {
  const names = [...new Set(views.flatMap((v) => Object.keys(v.filters)))];
  return (
    <div role="group" aria-label="Views" className="page-x flex gap-1 overflow-x-auto border-b border-line py-1.5">
      {views.map((v) => {
        const all = Object.fromEntries(names.map((n) => [n, v.filters[n] ?? ""]));
        const active = names.every((n) => value(n) === all[n]);
        return (
          <button
            key={v.label}
            type="button"
            aria-pressed={active}
            onClick={() => onPick(all)}
            className={cn("h-7 shrink-0 whitespace-nowrap rounded px-2.5 text-note font-medium first:-ml-2.5", active ? "bg-sunken text-ink" : "text-muted hover:bg-canvas hover:text-ink")}
          >
            {v.label}
          </button>
        );
      })}
    </div>
  );
}
