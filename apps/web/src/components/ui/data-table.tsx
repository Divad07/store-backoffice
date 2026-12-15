"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from "lucide-react";
import * as React from "react";
import type { List } from "@/lib/use-list";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input, Select } from "./form";
import { PageButtons } from "./pager";
import { Panel } from "./panel";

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

interface Props<T extends { id: string }> {
  list: List<T>;
  columns: Column<T>[];
  /** The API's own order when the address has none. */
  defaultSort: string;
  noun: string;
  searchLabel: string;
  /** Dropdowns beside the search box. */
  filters: React.ReactNode;
  /** Shown when there is nothing at all, not even without filters. */
  empty: React.ReactNode;
}

/** The link in a row's main cell. It covers the whole row. */
export const rowLink = "block truncate font-semibold after:absolute after:inset-0";

/** The back office's standard list: search and filters, sortable columns, pages. The server does the work, see useList. */
export function DataTable<T extends { id: string }>({ list, columns, defaultSort, noun, searchLabel, filters, empty }: Props<T>) {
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
  const link = "font-semibold text-shelf hover:underline";

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-line-soft p-3 sm:px-4">
        <form className="flex min-w-0 flex-1 basis-full gap-2 xl:basis-[280px]" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
          <div className="relative min-w-0 flex-1 xl:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-faint" aria-hidden />
            <Input type="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        {filters}
        {/* Smaller screens hide some columns, and their headers with them. */}
        <Select aria-label="Sort by" value={`${by} ${dir}`} onChange={(e) => { const [b, d] = e.target.value.split(" "); sortBy(b!, d as Direction); }} className="w-auto min-w-[150px] max-sm:flex-1 xl:hidden">
          {sorts.flatMap((s) => (s.first === "asc" ? (["asc", "desc"] as const) : (["desc", "asc"] as const)).map((d) => <option key={`${s.by} ${d}`} value={`${s.by} ${d}`}>{s.label}: {s[d]}</option>))}
        </Select>
        {filtered && <Button type="button" variant="ghost" onClick={clear}>Clear filters</Button>}
      </div>

      {error != null && !data ? (
        // The page's own message says what went wrong.
        <p className="px-5 py-14 text-center text-sm text-muted">Nothing to show.</p>
      ) : data?.items.length === 0 ? (
        <div className="px-5 py-14 text-center text-sm text-muted">
          {data.total > 0 ? (
            <p>There is nothing on this page. <button type="button" className={link} onClick={() => go({ page: "" })}>Go to the first page</button></p>
          ) : filtered ? (
            <p>No {noun}s match. <button type="button" className={link} onClick={clear}>Clear filters</button></p>
          ) : empty}
        </div>
      ) : (
        <table className="w-full text-sm" aria-busy={loading}>
          {/* Stays in view under the top bar. The line is a shadow because borders don't move with it. */}
          <thead className="sticky top-16 z-10 bg-canvas shadow-[inset_0_-1px_0_var(--color-line)]">
            <tr>
              {columns.map((c) => {
                const active = c.sort?.by === by;
                const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.label}
                    scope="col"
                    aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("h-10 whitespace-nowrap px-3 text-left text-[13px] font-semibold text-muted first:pl-5 last:pr-5", c.align === "right" && "text-right", c.className)}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        title={active ? `Sorted: ${c.sort[dir ?? c.sort.first]}` : `Sort: ${c.sort[c.sort.first]}`}
                        onClick={() => sortBy(c.sort!.by, active ? (dir === "asc" ? "desc" : "asc") : c.sort!.first)}
                        className={cn("group inline-flex h-8 items-center gap-1 rounded hover:text-ink", c.align === "right" && "flex-row-reverse", active && "text-ink")}
                      >
                        {c.label}
                        <Icon className={cn("size-3.5 shrink-0", active ? "text-shelf" : "text-faint group-hover:text-ink")} aria-hidden />
                      </button>
                    ) : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={cn("transition-opacity", loading && data && "opacity-50")}>
            {!data && Array.from({ length: 8 }, (_, i) => (
              <tr key={i} className="border-t border-line-soft first:border-t-0"><td colSpan={columns.length} className="px-5 py-2.5"><span className="block h-10 animate-pulse rounded-[var(--radius-control)] bg-line-soft" /></td></tr>
            ))}
            {data?.items.map((row) => (
              <tr key={row.id} className="relative border-t border-line-soft first:border-t-0 hover:bg-canvas/60">
                {columns.map((c) => (
                  <td key={c.label} className={cn("px-3 py-2.5 first:pl-5 last:pr-5", c.main ? "w-full max-w-0" : "whitespace-nowrap", c.align === "right" && "text-right", c.className)}>{c.cell(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {data && data.items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-muted">
            <span role="status">{from.toLocaleString("en")}–{(from + data.items.length - 1).toLocaleString("en")} of {data.total.toLocaleString("en")} {data.total === 1 ? noun : `${noun}s`}</span>
            <label className="flex items-center gap-2">
              Rows per page
              <Select value={pageSize} onChange={(e) => go({ pageSize: Number(e.target.value) === PAGE_SIZES[0] ? "" : e.target.value })} className="h-8 w-auto text-sm">
                {[...new Set([...PAGE_SIZES, pageSize])].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </label>
          </div>
          <PageButtons page={data.page} pages={data.pages} onPage={(page) => go({ page: String(page) })} />
        </div>
      )}
    </Panel>
  );
}
