"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PAGE_SIZE } from "@/components/ui/pager";
import { api } from "./api";

export interface ListPage<T> { items: T[]; total: number; page: number; pages: number }

/**
 * A list that the server searches, filters, sorts and cuts into pages, so it stays quick with thousands of rows.
 * All of that lives in the address: Back returns to the same list, and a link can open a filtered one.
 * `filters` are the names this list understands besides sorting and paging; keep the array outside the component.
 * `always` is a filter that isn't in the address because the screen itself stands for it, like "channel=instagram".
 */
export function useList<T>({ path, endpoint, filters, enabled, always = "" }: { path: string; endpoint: string; filters: readonly string[]; enabled: boolean; always?: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const key = search.toString();
  const value = (name: string) => search.get(name) ?? "";

  const [data, setData] = useState<ListPage<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState(value("q"));
  const [version, setVersion] = useState(0);

  /** Change some of the address; an empty value removes it. Anything but a page change goes back to page 1. */
  const go = useCallback((changes: Record<string, string>) => {
    const next = new URLSearchParams(key);
    if (!("page" in changes)) next.delete("page");
    for (const [name, v] of Object.entries(changes)) if (v) next.set(name, v); else next.delete(name);
    router.push(next.size ? `${path}?${next}` : path, { scroll: false });
    if ("page" in changes) window.scrollTo({ top: 0 });
  }, [key, path, router]);

  useEffect(() => {
    if (!enabled) return;
    const from = new URLSearchParams(key);
    // Every table shows the same number of rows; an old link's pageSize is ignored.
    const params = new URLSearchParams({ pageSize: String(PAGE_SIZE) });
    for (const name of [...filters, "sort", "dir", "page"]) if (from.get(name)) params.set(name, from.get(name)!);
    for (const [name, v] of new URLSearchParams(always)) params.set(name, v);
    setQuery(from.get("q") ?? "");
    setLoading(true);
    // A slow answer to an earlier filter must not replace a newer one.
    let current = true;
    api<ListPage<T>>(`${endpoint}?${params}`)
      .then((page) => { if (current) { setData(page); setError(null); } })
      .catch((e) => { if (current) setError(e); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [key, endpoint, filters, enabled, always, version]);

  return {
    data, loading, error, query, setQuery, value, go,
    /** Ask the server again, after something in the list was changed. */
    reload: useCallback(() => setVersion((v) => v + 1), []),
    /** The filter names this list understands, as given. */
    filters,
    filtered: filters.some((name) => value(name)),
    clear: () => go(Object.fromEntries(filters.map((name) => [name, ""]))),
  };
}
export type List<T> = ReturnType<typeof useList<T>>;
