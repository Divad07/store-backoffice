"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronsUpDown, Plus, Search, X } from "lucide-react";
import * as React from "react";
import type { List } from "@/lib/use-list";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./form";
import { Menu, MenuItem } from "./menu";
import { Pagination } from "./pager";
import { Skeleton } from "./page";

type Direction = "asc" | "desc";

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

/** `onRemove` marks a view someone saved; it can be deleted while it is the one shown. */
export interface View { label: string; filters: Record<string, string>; onRemove?: () => void }

interface Props<T extends { id: string }> {
  list: List<T>;
  columns: Column<T>[];
  /** The API's own order when the address has none. */
  defaultSort: string;
  noun: string;
  searchLabel: string;
  /** Links to the screens beside this one (NavTabs), as the top row of the card. */
  tabs?: React.ReactNode;
  /** Dropdowns beside the search box. */
  filters: React.ReactNode;
  /** Without `views`: the search box takes the whole row, up to the filters and "Sort". */
  wideSearch?: boolean;
  /** Orders to offer in the "Sort" menu besides the ones of the columns. */
  sorts?: (NonNullable<Column<T>["sort"]> & { label: string })[];
  /** One-click filters for the questions people ask every day. Each sets all of its `filters`. */
  views?: View[];
  /** Shows a "+" after the views, to save the current search and filters as one. */
  onAddView?: () => void;
  /** Shown when there is nothing at all, not even without filters. */
  empty: React.ReactNode;
  /**
   * Turns on a checkbox per row. With rows ticked, the table head shows how many and these
   * actions; `done` clears the selection.
   */
  bulkActions?: (selected: T[], done: () => void) => React.ReactNode;
  /** Names a row for its checkbox, e.g. "Select Linen tote bag". */
  rowLabel?: (row: T) => string;
}

/** The link in a row's main cell. It covers the whole row. */
export const rowLink = "block truncate font-semibold text-ink after:absolute after:inset-0";

/**
 * The back office's standard list, in a card. The top row holds the views, with "Search and filter"
 * and "Sort" on the right; search and dropdowns open in a row under it, and stay open while they
 * narrow the list. Sortable columns, optional row selection, pages. The server does the work, see useList.
 */
export function DataTable<T extends { id: string }>({ list, columns, defaultSort, noun, searchLabel, tabs, filters, wideSearch, sorts: moreSorts = [], views, onAddView, empty, bulkActions, rowLabel }: Props<T>) {
  const { data, loading, error, query, setQuery, value, go, filtered, clear } = list;
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());

  const sorts = [...moreSorts, ...columns.flatMap((c) => (c.sort ? [{ label: c.label, ...c.sort }] : []))];
  const by = value("sort") || defaultSort;
  const dir = (value("dir") || sorts.find((s) => s.by === by)?.first) as Direction | undefined;

  // Filters that a view sets don't count: picking "Active" shouldn't open the search row.
  const viewKeys = new Set(views?.flatMap((v) => Object.keys(v.filters)));
  const narrowed = list.filters.some((name) => !viewKeys.has(name) && value(name));
  const showSearch = !views || searchOpen || narrowed;

  // Only rows on screen stay ticked, so an action never reaches one you can't see.
  React.useEffect(() => {
    setSelected((current) => {
      if (!current.size) return current;
      const ids = new Set(data?.items.map((r) => r.id));
      const kept = [...current].filter((id) => ids.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [data]);

  function sortBy(nextBy: string, nextDir: Direction) {
    const usual = nextBy === defaultSort && nextDir === sorts.find((s) => s.by === nextBy)?.first;
    go(usual ? { sort: "", dir: "" } : { sort: nextBy, dir: nextDir });
  }

  /** Closes the search row: clears what it set, but keeps the view. */
  function closeSearch() {
    setQuery("");
    go(Object.fromEntries(list.filters.filter((name) => !viewKeys.has(name)).map((name) => [name, ""])));
    setSearchOpen(false);
  }

  const selectable = Boolean(bulkActions);
  const rows = data?.items ?? [];
  const allTicked = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someTicked = !allTicked && rows.some((r) => selected.has(r.id));
  const tick = (ids: string[], on: boolean) => setSelected((current) => {
    const next = new Set(current);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    return next;
  });
  const span = columns.length + (selectable ? 1 : 0);

  const link = "font-medium text-primary hover:underline";

  const sortMenu = sorts.length > 0 && (
    <Menu trigger={<Button type="button" variant="secondary" size={wideSearch ? "md" : "sm"} aria-label="Sort"><ArrowUpDown aria-hidden className="sm:hidden" /><span className="max-sm:hidden">Sort</span></Button>} className="min-w-56">
      <p className="px-2.5 pb-1 pt-1 text-xs font-medium text-muted">Sort by</p>
      {sorts.flatMap((s) => (s.first === "asc" ? (["asc", "desc"] as const) : (["desc", "asc"] as const)).map((d) => {
        const current = s.by === by && d === dir;
        return (
          <MenuItem key={`${s.by} ${d}`} onSelect={() => sortBy(s.by, d)}>
            <Check aria-hidden className={cn(!current && "invisible")} />
            <span className={cn(current && "font-semibold")}>{s.label}: {s[d]}</span>
          </MenuItem>
        );
      }))}
    </Menu>
  );

  return (
    <section className="list-card">
      {tabs}
      {views && (
        <div className="flex items-center gap-2 border-b border-line-soft py-1.5 pl-2 pr-[var(--page-x)]">
          <Views views={views} value={value} onPick={go} onAdd={onAddView} />
          <div className="ml-auto flex shrink-0 gap-1.5">
            {!showSearch && (
              <Button type="button" variant="secondary" size="sm" aria-label="Search and filter" aria-expanded={false} onClick={() => setSearchOpen(true)}>
                <Search aria-hidden /><span className="max-md:hidden">Search and filter</span>
              </Button>
            )}
            {sortMenu}
          </div>
        </div>
      )}
      {showSearch && (
        <div className={cn("flex flex-wrap items-center border-b border-line-soft py-2", wideSearch ? "gap-1.5 px-2" : "page-x gap-2")}>
          <form className={cn("relative min-w-0 flex-1", wideSearch ? "max-sm:basis-full" : "basis-full lg:max-w-sm lg:basis-64")} role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
            {!wideSearch && <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted" aria-hidden />}
            {/* Focus moves here when the row is opened with the button. */}
            <Input type="search" enterKeyHint="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} className={cn(!wideSearch && "pl-8")} autoFocus={searchOpen && !narrowed} />
            <button type="submit" className="sr-only">Search</button>
          </form>
          {filters}
          {views ? (
            <Button type="button" variant="ghost" onClick={closeSearch}>Cancel</Button>
          ) : (
            <>
              {filtered && <Button type="button" variant="ghost" onClick={clear}>Clear</Button>}
              <div className={cn(!wideSearch && "ml-auto")}>{sortMenu}</div>
            </>
          )}
        </div>
      )}

      {selectable && selected.size > 0 && (
        <div className="page-x flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft bg-sunken py-1.5 text-sm font-semibold">
          <span role="status">{selected.size.toLocaleString("en")} selected</span>
          <div className="ml-2 flex flex-wrap gap-1.5">
            {bulkActions!(rows.filter((r) => selected.has(r.id)), () => setSelected(new Set()))}
          </div>
        </div>
      )}

      {error != null && !data ? (
        // The page's own message says what went wrong.
        <p className="px-4 py-14 text-center text-sm text-muted">Nothing to show.</p>
      ) : data?.items.length === 0 ? (
        data.total > 0 ? (
          <p className="px-4 py-14 text-center text-sm text-muted">There is nothing on this page. <button type="button" className={link} onClick={() => go({ page: "" })}>Go to the first page</button></p>
        ) : filtered ? (
          <p className="px-4 py-14 text-center text-sm text-muted">No {noun}s match. <button type="button" className={link} onClick={clear}>Clear filters</button></p>
        ) : empty
      ) : (
        <table className="w-full text-sm" aria-busy={loading}>
          {/* Stays in view under the top bar. The line is a shadow because borders don't move with it. */}
          <thead className="sticky top-14 z-10 bg-sunken shadow-[inset_0_-1px_0_var(--color-line-soft)]">
            <tr>
              {selectable && (
                <th scope="col" className="w-10 pl-[var(--page-x)]">
                  {data && rows.length > 0 && <TickBox checked={allTicked} mixed={someTicked} onChange={(on) => tick(rows.map((r) => r.id), on)} label={`Select all ${noun}s on this page`} />}
                </th>
              )}
              {columns.map((c) => {
                const active = c.sort?.by === by;
                const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.label}
                    scope="col"
                    aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("h-10 whitespace-nowrap px-3 text-left text-xs font-medium text-muted first:pl-[var(--page-x)] last:pr-[var(--page-x)]", c.align === "right" && "text-right", c.className)}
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
              <tr key={i}><td colSpan={span} className="page-x py-4"><Skeleton className="h-4" /></td></tr>
            ))}
            {rows.map((row) => {
              const ticked = selected.has(row.id);
              return (
                <tr key={row.id} className={cn("relative", ticked ? "bg-primary-tint/60" : "hover:bg-sunken")}>
                  {selectable && (
                    <td className="w-10 pl-[var(--page-x)]">
                      <TickBox checked={ticked} onChange={(on) => tick([row.id], on)} label={`Select ${rowLabel?.(row) ?? noun}`} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.label} className={cn("h-12 px-3 py-1.5 first:pl-[var(--page-x)] last:pr-[var(--page-x)]", c.main ? "w-full max-w-0" : "whitespace-nowrap", c.align === "right" && "text-right", c.className)}>{c.cell(row)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {data && data.items.length > 0 && (
        <Pagination className="page-x" page={data.page} pages={data.pages} total={data.total} shown={data.items.length} noun={noun} onPage={(page) => go({ page: String(page) })} />
      )}
    </section>
  );
}

/** A checkbox above the link that covers its row, with a target bigger than the box. */
function TickBox({ checked, mixed, onChange, label }: { checked: boolean; mixed?: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="relative z-[1] -ml-2.5 grid size-9 cursor-pointer place-items-center">
      <input
        type="checkbox"
        checked={checked}
        ref={(el) => { if (el) el.indeterminate = Boolean(mixed); }}
        onChange={(e) => onChange(mixed ? true : e.target.checked)}
        aria-label={label}
      />
    </label>
  );
}

/** The view is the one whose filters are all in the address, so a dropdown can also lead to it. */
function Views({ views, value, onPick, onAdd }: { views: View[]; value: (name: string) => string; onPick: (filters: Record<string, string>) => void; onAdd?: () => void }) {
  const names = [...new Set(views.flatMap((v) => Object.keys(v.filters)))];
  // Only the first view that matches is shown as current, in case two saved ones are the same.
  const current = views.findIndex((v) => names.every((n) => value(n) === (v.filters[n] ?? "")));
  return (
    <div role="group" aria-label="Views" className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
      {views.map((v, i) => {
        const all = Object.fromEntries(names.map((n) => [n, v.filters[n] ?? ""]));
        const active = i === current;
        return (
          <span key={`${v.label} ${i}`} className={cn("flex h-8 shrink-0 items-center rounded-control", active ? "bg-line" : "hover:bg-sunken")}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onPick(all)}
              className={cn("h-8 whitespace-nowrap rounded-control px-3 text-sm", active ? "font-semibold text-ink" : "font-medium text-muted hover:text-ink", active && v.onRemove && "pr-1")}
            >
              {v.label}
            </button>
            {active && v.onRemove && (
              <button type="button" onClick={v.onRemove} aria-label={`Delete view ${v.label}`} title="Delete this view" className="mr-1 grid size-6 place-items-center rounded text-muted hover:bg-line-strong/40 hover:text-ink">
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </span>
        );
      })}
      {onAdd && (
        <button type="button" onClick={onAdd} aria-label="Save as a view" title="Save the current search and filters as a view" className="grid size-8 shrink-0 place-items-center rounded-control text-muted hover:bg-sunken hover:text-ink">
          <Plus className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
