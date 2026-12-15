"use client";

import { FileDown, ImageIcon, Newspaper, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { Panel } from "@/components/ui/panel";
import { Pager } from "@/components/ui/pager";
import { api } from "@/lib/api";
import { contentError, isScheduled, mediaThumbUrl, type PostPage, type PostSummary } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import { ContentHeading, StatusBadge } from "./content-heading";
import { FilterChips, PageCheckbox } from "./list-tools";

const FILTERS = ["q", "status", "category", "sort", "page"] as const;
type Filter = (typeof FILTERS)[number];
type BulkAction = "publish" | "draft" | "delete";

const posts = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "post" : "posts"}`;

/** Filters live in the address, so Back returns to the same list. */
export function PostList() {
  const { me } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const allowed = canView(me.permissions, "content");
  const canEdit = me.permissions.content === "edit";
  const key = search.toString();
  const value = (f: Filter) => search.get(f) ?? "";
  const filtered = Boolean(value("q") || value("status") || value("category"));

  const [data, setData] = useState<PostPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<string[]>([]);
  const [query, setQuery] = useState(value("q"));
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [running, setRunning] = useState<BulkAction | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);
  const latest = useRef(0);

  const go = useCallback((changes: Partial<Record<Filter, string>>) => {
    const next = new URLSearchParams(key);
    if (!("page" in changes)) next.delete("page");
    for (const [f, v] of Object.entries(changes)) if (v) next.set(f, v); else next.delete(f);
    router.push(next.size ? `/content/posts?${next}` : "/content/posts", { scroll: false });
    if ("page" in changes) window.scrollTo({ top: 0 });
  }, [key, router]);

  const load = useCallback(async () => {
    // A slow answer to an earlier filter must not replace a newer one.
    const request = ++latest.current;
    const from = new URLSearchParams(key);
    const params = new URLSearchParams();
    for (const f of FILTERS) if (from.get(f)) params.set(f, from.get(f)!);
    setLoading(true);
    try {
      const [next, used] = await Promise.all([api<PostPage>(`/content/posts?${params}`), api<string[]>("/content/posts/categories")]);
      if (request !== latest.current) return;
      // Deleting everything on the last page leaves it empty: go to the new last page.
      if (next.page > next.pages) return go({ page: String(next.pages) });
      setData(next);
      setCategories(used);
    } catch (err) {
      if (request === latest.current) setNotice({ tone: "error", text: contentError(err, "The posts couldn't load. Try again.") });
    }
    if (request === latest.current) setLoading(false);
  }, [key, go]);

  useEffect(() => {
    if (allowed) void load();
  }, [load, allowed]);
  // Only posts you can see stay selected, so a bulk action never reaches hidden ones.
  useEffect(() => {
    setQuery(new URLSearchParams(key).get("q") ?? "");
    setSelected(new Set());
  }, [key]);

  if (!allowed) return <ModulePlaceholder moduleKey="content" />;

  function select(ids: string[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  async function run(action: BulkAction) {
    const ids = [...selected];
    const these = ids.length === 1 ? "this post" : `these ${ids.length} posts`;
    const question = {
      publish: `Publish ${these} now? Scheduled posts go live straight away instead of on their date.`,
      draft: `Move ${these} to draft? Customers won't see ${ids.length === 1 ? "it" : "them"} any more.`,
      delete: `Delete ${these}? This can't be undone.`,
    }[action];
    if (!window.confirm(question)) return;
    setRunning(action);
    setNotice(null);
    try {
      const { changed, skipped } = await api<{ changed: number; skipped: number }>("/content/posts/bulk", { method: "POST", json: { ids, action } });
      const done = { publish: "published", draft: "moved to draft", delete: "deleted" }[action];
      const why = action === "publish" ? "no content yet, or changed by someone else just now" : "changed by someone else just now";
      setNotice({
        tone: skipped ? "warning" : "success",
        text: [(changed > 0 || !skipped) && (changed ? `${posts(changed)} ${done}.` : "Nothing needed to change."), skipped > 0 && `${posts(skipped)} skipped: ${why}.`].filter(Boolean).join(" "),
      });
      setSelected(new Set());
    } catch (err) {
      setNotice({ tone: "error", text: contentError(err, "Something went wrong. Try again.") });
    }
    setRunning(null);
    await load();
  }

  const pageIds = data?.items.map((p) => p.id) ?? [];
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const statuses = [
    { value: "", label: "All", count: data?.counts.all },
    { value: "live", label: "Live", count: data?.counts.live },
    { value: "scheduled", label: "Scheduled", count: data?.counts.scheduled },
    { value: "draft", label: "Drafts", count: data?.counts.draft },
  ];
  const categoryOptions = [...new Set([...categories, ...(value("category") ? [value("category")] : [])])];

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <ContentHeading current="/content/posts" />

      <div className="flex flex-wrap items-center gap-3">
        <form className="flex min-w-0 flex-1 basis-full gap-2 lg:basis-auto" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
          <Input type="search" aria-label="Search posts" placeholder="Search by title or author" value={query} onChange={(e) => setQuery(e.target.value)} className="lg:max-w-sm" />
          <Button type="submit">Search</Button>
        </form>
        <Select aria-label="Category" value={value("category")} onChange={(e) => go({ category: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1 sm:max-w-[190px]">
          <option value="">All categories</option>
          {categoryOptions.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <Select aria-label="Sort by" value={value("sort")} onChange={(e) => go({ sort: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1">
          <option value="">Publish date</option>
          <option value="updated">Last changed</option>
          <option value="title">Title A–Z</option>
        </Select>
        {canEdit && <Button asChild className="sm:max-lg:ml-auto"><Link href="/content/posts/new"><Plus aria-hidden />New post</Link></Button>}
      </div>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <Panel>
        <div className="sticky top-16 z-20 rounded-t-[var(--radius-panel)] border-b border-line-soft bg-surface px-5 py-3 text-sm">
          {selected.size > 0 ? (
            <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
              <PageCheckbox checked={allOnPage} onChange={(on) => select(pageIds, on)} />
              <strong className="font-semibold">{selected.size} selected</strong>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                <Button type="button" variant="secondary" size="sm" disabled={running !== null} loading={running === "publish"} onClick={() => run("publish")}>{running !== "publish" && <Send aria-hidden />}Publish now</Button>
                <Button type="button" variant="secondary" size="sm" disabled={running !== null} loading={running === "draft"} onClick={() => run("draft")}>{running !== "draft" && <FileDown aria-hidden />}Move to draft</Button>
                <Button type="button" variant="danger" size="sm" disabled={running !== null} loading={running === "delete"} onClick={() => run("delete")}>{running !== "delete" && <Trash2 aria-hidden />}Delete</Button>
              </div>
            </div>
          ) : (
            <div className="flex min-h-9 items-center gap-x-4">
              {canEdit && pageIds.length > 0 && <PageCheckbox checked={false} onChange={(on) => select(pageIds, on)} />}
              <FilterChips options={statuses} value={value("status")} onChange={(status) => go({ status })} />
            </div>
          )}
        </div>

        {data?.total === 0 ? (
          <div className="px-5 py-14 text-center text-sm text-muted">
            {filtered ? (
              <p>No posts match. <Link href="/content/posts" className="font-semibold text-shelf hover:underline">Clear filters</Link></p>
            ) : (
              <>
                <Newspaper className="mx-auto size-8 text-faint" aria-hidden />
                <p className="mt-3 text-base font-semibold text-ink">No blog posts yet</p>
                <p className="mx-auto mt-1 max-w-[46ch]">Share news, guides and articles with your customers.</p>
                {canEdit && <Button asChild className="mt-5"><Link href="/content/posts/new">Write the first post</Link></Button>}
              </>
            )}
          </div>
        ) : (
          <table className={cn("w-full text-sm transition-opacity", loading && data && "opacity-50")} aria-busy={loading}>
            <thead>
              <tr className="text-left text-[13px] text-muted">
                {canEdit && <th className="w-10 py-2.5 pl-5"><span className="sr-only">Select</span></th>}
                <th className="px-3 py-2.5 font-medium first:pl-5">Post</th>
                <th className="px-3 py-2.5 font-medium max-lg:hidden">Category</th>
                <th className="px-3 py-2.5 font-medium max-lg:hidden">Author</th>
                <th className="px-3 py-2.5 font-medium max-sm:pr-5">Status</th>
                <th className="px-5 py-2.5 text-right font-medium max-sm:hidden">Date</th>
              </tr>
            </thead>
            <tbody>
              {!data && loading && Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className="border-t border-line-soft"><td colSpan={canEdit ? 6 : 5} className="px-5 py-3"><span className="block h-14 animate-pulse rounded-[var(--radius-control)] bg-line-soft" /></td></tr>
              ))}
              {data?.items.map((p) => (
                <Row key={p.id} post={p} canEdit={canEdit} checked={selected.has(p.id)} onCheck={(on) => select([p.id], on)} />
              ))}
            </tbody>
          </table>
        )}

        {data && data.total > 0 && <div className="border-t border-line-soft px-5 py-3"><Pager data={data} noun="post" onPage={(page) => go({ page: String(page) })} /></div>}
      </Panel>
    </div>
  );
}

function Row({ post, canEdit, checked, onCheck }: { post: PostSummary; canEdit: boolean; checked: boolean; onCheck: (on: boolean) => void }) {
  const [when, date] =
    post.status === "draft" ? ["Changed", timeAgo(post.updatedAt)]
    : [isScheduled(post) ? "Goes live" : "Published", formatDateTime(post.publishedAt)];
  return (
    <tr className={cn("relative border-t border-line-soft", checked ? "bg-shelf-tint/60" : "hover:bg-canvas/60")}>
      {canEdit && (
        <td className="pl-5">
          {/* Above the link that covers the row, and bigger than the box so it is easy to hit. */}
          <label className="relative z-10 -ml-3 grid size-10 cursor-pointer place-items-center">
            <input type="checkbox" className="size-4 accent-shelf" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${post.title}`} />
          </label>
        </td>
      )}
      <td className="w-full max-w-0 px-3 py-3 first:pl-5">
        <div className="flex items-center gap-4">
          <span className="grid h-14 w-[84px] shrink-0 place-items-center overflow-hidden rounded-[var(--radius-control)] border border-line-soft bg-canvas max-sm:hidden">
            {post.coverId ? <img src={mediaThumbUrl(post.coverId)} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
          </span>
          <span className="min-w-0">
            <Link href={`/content/posts/${post.id}`} className="block truncate text-[15px] font-semibold after:absolute after:inset-0">{post.title}</Link>
            <span className="block truncate text-[13px] text-muted">{post.summary || "No summary"}</span>
            <span className="block truncate text-[13px] text-muted lg:hidden">{[post.category, post.author].filter(Boolean).join(", ")}</span>
            <span className="block truncate text-[13px] text-muted sm:hidden">{when} {date}</span>
          </span>
        </div>
      </td>
      <td className="max-w-[160px] truncate px-3 py-3 text-ink-soft max-lg:hidden">{post.category ?? "—"}</td>
      <td className="max-w-[160px] truncate px-3 py-3 text-ink-soft max-lg:hidden">{post.author || "—"}</td>
      <td className="px-3 py-3 max-sm:pr-5"><StatusBadge {...post} /></td>
      <td className="whitespace-nowrap px-5 py-3 text-right max-sm:hidden">
        <span className="block text-[13px] text-muted">{when}</span>
        <span className="block text-ink-soft">{date}</span>
      </td>
    </tr>
  );
}
