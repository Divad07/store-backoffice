"use client";

import { FileDown, ImageIcon, Search, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Input, Select } from "@/components/ui/form";
import { EmptyState, Skeleton } from "@/components/ui/page";
import { PAGE_SIZE, Pagination } from "@/components/ui/pager";
import { api } from "@/lib/api";
import { contentError, isScheduled, mediaThumbUrl, type PostPage, type PostSummary } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import { ContentHeading, ContentTabs, StatusBadge } from "./content-heading";
import { FilterChips, PageCheckbox } from "./list-tools";

const FILTERS = ["q", "status", "category", "sort", "page"] as const;
type Filter = (typeof FILTERS)[number];
type BulkAction = "publish" | "draft" | "delete";

const posts = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "post" : "posts"}`;

/** Filters live in the address, so Back returns to the same list. */
export function PostList() {
  const { me } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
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
  const [notice, setNotice] = useState<{ tone: "warning" | "error"; text: string } | null>(null);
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
    const params = new URLSearchParams({ pageSize: String(PAGE_SIZE) });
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
    const one = ids.length === 1;
    const these = one ? "this post" : `these ${ids.length} posts`;
    const question = {
      publish: { title: `Publish ${these} now?`, text: "Scheduled posts go live straight away instead of on their date.", confirm: "Publish now" },
      draft: { title: `Move ${these} to draft?`, text: `Customers won't see ${one ? "it" : "them"} any more.`, confirm: "Move to draft" },
      delete: { title: `Delete ${these}?`, text: "This can't be undone.", confirm: one ? "Delete post" : `Delete ${ids.length} posts`, danger: true },
    }[action];
    if (!(await confirm(question))) return;
    setRunning(action);
    setNotice(null);
    try {
      const { changed, skipped } = await api<{ changed: number; skipped: number }>("/content/posts/bulk", { method: "POST", json: { ids, action } });
      const done = { publish: "published", draft: "moved to draft", delete: "deleted" }[action];
      const why = action === "publish" ? "no content yet, or changed by someone else just now" : "changed by someone else just now";
      const text = [(changed > 0 || !skipped) && (changed ? `${posts(changed)} ${done}.` : "Nothing needed to change."), skipped > 0 && `${posts(skipped)} skipped: ${why}.`].filter(Boolean).join(" ");
      if (skipped) setNotice({ tone: "warning", text });
      else toast(text);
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
    <div className="flex flex-col gap-4">
      <ContentHeading actions={canEdit && <Button asChild><Link href="/content/posts/new">Add blog post</Link></Button>} />

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <section className="list-card">
        <ContentTabs current="/content/posts" />
        <div className="page-x sticky top-14 z-20 border-b border-line bg-surface py-1.5 text-sm">
          {selected.size > 0 ? (
            <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
              <PageCheckbox checked={allOnPage} onChange={(on) => select(pageIds, on)} />
              <strong className="font-medium">{selected.size} selected</strong>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                <Button type="button" variant="secondary" size="sm" disabled={running !== null} loading={running === "publish"} onClick={() => run("publish")}>{running !== "publish" && <Send aria-hidden />}Publish now</Button>
                <Button type="button" variant="secondary" size="sm" disabled={running !== null} loading={running === "draft"} onClick={() => run("draft")}>{running !== "draft" && <FileDown aria-hidden />}Move to draft</Button>
                <Button type="button" variant="danger" size="sm" disabled={running !== null} loading={running === "delete"} onClick={() => run("delete")}>{running !== "delete" && <Trash2 aria-hidden />}Delete</Button>
              </div>
            </div>
          ) : (
            <div className="flex min-h-8 items-center gap-x-4">
              {canEdit && pageIds.length > 0 && <PageCheckbox checked={false} onChange={(on) => select(pageIds, on)} />}
              <FilterChips options={statuses} value={value("status")} onChange={(status) => go({ status })} />
            </div>
          )}
        </div>
        <div className="page-x flex flex-wrap items-center gap-2 border-b border-line py-2.5">
          <form className="relative min-w-0 flex-1 basis-full lg:max-w-sm lg:basis-64" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
            <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-faint" aria-hidden />
            <Input type="search" enterKeyHint="search" aria-label="Search posts" placeholder="Search by title or author" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
            <button type="submit" className="sr-only">Search</button>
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
          {filtered && <Button asChild variant="ghost"><Link href="/content/posts">Clear</Link></Button>}
        </div>

        {data?.total === 0 ? (
          filtered
            ? <p className="px-4 py-14 text-center text-sm text-muted">No posts match. <Link href="/content/posts" className="font-medium text-primary hover:underline">Clear filters</Link></p>
            : <EmptyState title="No blog posts yet" action={canEdit && <Button asChild variant="secondary"><Link href="/content/posts/new">Write the first post</Link></Button>}>Share news, guides and articles with your customers.</EmptyState>
        ) : (
          <table className={cn("w-full text-sm transition-opacity", loading && data && "opacity-50")} aria-busy={loading}>
            <thead className="border-b border-line bg-sunken">
              <tr className="text-left text-xs text-muted">
                {canEdit && <th className="w-10 pl-[var(--page-x)]"><span className="sr-only">Select</span></th>}
                <th className="h-9 px-3 font-medium first:pl-[var(--page-x)]">Post</th>
                <th className="px-3 font-medium max-lg:hidden">Category</th>
                <th className="px-3 font-medium max-lg:hidden">Author</th>
                <th className="px-3 font-medium max-sm:pr-[var(--page-x)]">Status</th>
                <th className="pl-3 pr-[var(--page-x)] text-right font-medium max-sm:hidden">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {!data && loading && Array.from({ length: 6 }, (_, i) => (
                <tr key={i}><td colSpan={canEdit ? 6 : 5} className="page-x py-3"><Skeleton className="h-10" /></td></tr>
              ))}
              {data?.items.map((p) => (
                <Row key={p.id} post={p} canEdit={canEdit} checked={selected.has(p.id)} onCheck={(on) => select([p.id], on)} />
              ))}
            </tbody>
          </table>
        )}

        {data && data.total > 0 && <Pagination className="page-x" page={data.page} pages={data.pages} total={data.total} shown={data.items.length} noun="post" onPage={(page) => go({ page: String(page) })} />}
      </section>
    </div>
  );
}

function Row({ post, canEdit, checked, onCheck }: { post: PostSummary; canEdit: boolean; checked: boolean; onCheck: (on: boolean) => void }) {
  const [when, date] =
    post.status === "draft" ? ["Changed", timeAgo(post.updatedAt)]
    : [isScheduled(post) ? "Goes live" : "Published", formatDateTime(post.publishedAt)];
  return (
    <tr className={cn("relative", checked ? "bg-primary-tint/60" : "hover:bg-sunken")}>
      {canEdit && (
        <td className="pl-[var(--page-x)]">
          {/* Above the link that covers the row, and bigger than the box so it is easy to hit. */}
          <label className="relative z-10 -ml-3 grid size-10 cursor-pointer place-items-center">
            <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${post.title}`} />
          </label>
        </td>
      )}
      <td className="w-full max-w-0 px-3 py-2 first:pl-[var(--page-x)]">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-16 shrink-0 place-items-center overflow-hidden rounded-control border border-line-soft bg-canvas max-sm:hidden">
            {post.coverId ? <img src={mediaThumbUrl(post.coverId)} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
          </span>
          <span className="min-w-0">
            <Link href={`/content/posts/${post.id}`} className="block truncate font-medium after:absolute after:inset-0">{post.title}</Link>
            <span className="block truncate text-note text-muted">{post.summary || "No summary"}</span>
            <span className="block truncate text-note text-muted lg:hidden">{[post.category, post.author].filter(Boolean).join(", ")}</span>
            <span className="block truncate text-note text-muted sm:hidden">{when} {date}</span>
          </span>
        </div>
      </td>
      <td className="max-w-[160px] truncate px-3 py-2 text-ink-soft max-lg:hidden">{post.category ?? "—"}</td>
      <td className="max-w-[160px] truncate px-3 py-2 text-ink-soft max-lg:hidden">{post.author || "—"}</td>
      <td className="px-3 py-2 max-sm:pr-[var(--page-x)]"><StatusBadge {...post} /></td>
      <td className="whitespace-nowrap py-2 pl-3 pr-[var(--page-x)] text-right max-sm:hidden">
        <span className="block text-note text-muted">{when}</span>
        <span className="block text-ink-soft">{date}</span>
      </td>
    </tr>
  );
}
