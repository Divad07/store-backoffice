"use client";

import { ArrowDown, ArrowUp, ImageIcon, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Input } from "@/components/ui/form";
import { EmptyState, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { bannerImageUrl, contentError, type Banner, type PageSummary } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { cn, timeAgo } from "@/lib/utils";
import { ContentHeading, ContentTabs, StatusBadge } from "./content-heading";

const pagesText = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "page" : "pages"}`;

export function ContentOverview() {
  const { me } = useSession();
  const confirm = useConfirm();
  const toast = useToast();
  const allowed = canView(me.permissions, "content");
  const canEdit = me.permissions.content === "edit";
  const [pages, setPages] = useState<PageSummary[] | null>(null);
  const [banners, setBanners] = useState<Banner[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [find, setFind] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const [p, b] = await Promise.all([api<PageSummary[]>("/content/pages"), api<Banner[]>("/content/banners")]);
      setPages(p);
      setBanners(b);
    } catch (err) {
      setError(contentError(err, "The content couldn't load. Try again."));
    }
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [load, allowed]);
  // Only pages you can see stay selected, so Delete never reaches a hidden one.
  useEffect(() => setSelected(new Set()), [find]);

  if (!allowed) return <ModulePlaceholder moduleKey="content" />;

  async function move(from: number, to: number) {
    if (!banners) return;
    const next = [...banners];
    next.splice(to, 0, ...next.splice(from, 1));
    setBanners(next);
    setMoving(true);
    setError(null);
    try {
      await api("/content/banners/order", { method: "PUT", json: { ids: next.map((b) => b.id) } });
    } catch (err) {
      setError(contentError(err, "The order couldn't be saved. Try again."));
      await load();
    } finally {
      setMoving(false);
    }
  }

  function select(ids: string[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  /** There is no bulk endpoint for pages, so each one is deleted (and audited) on its own. */
  async function removeSelected() {
    const ids = [...selected];
    const one = ids.length === 1;
    const ok = await confirm({
      title: one ? "Delete this page?" : `Delete these ${ids.length} pages?`,
      text: "Links to them on the website will stop working. This can't be undone.",
      confirm: one ? "Delete page" : `Delete ${ids.length} pages`,
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    setError(null);
    const results = await Promise.allSettled(ids.map((id) => api(`/content/pages/${id}`, { method: "DELETE" })));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    const done = ids.length - failed.length;
    if (failed.length) {
      const why = contentError(failed[0].reason, "Something went wrong. Try again.");
      setError(`${done ? `${pagesText(done)} deleted. ` : ""}${pagesText(failed.length)} couldn't be deleted: ${why}`);
    } else {
      toast(`${pagesText(done)} deleted.`);
    }
    setSelected(new Set());
    setDeleting(false);
    await load();
  }

  // The API sends every page at once, so finding one happens here.
  const wanted = find.trim().toLowerCase();
  const shown = pages?.filter((p) => !wanted || p.title.toLowerCase().includes(wanted) || p.slug.includes(wanted)) ?? [];
  const shownIds = shown.map((p) => p.id);
  const allShown = shownIds.length > 0 && shownIds.every((id) => selected.has(id));
  const someShown = !allShown && shownIds.some((id) => selected.has(id));
  const loading = (label: string) => !error && (
    <div role="status" aria-label={label} className="space-y-3 p-4">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div>
  );
  const cols = canEdit ? 5 : 4;

  return (
    <div className="flex flex-col gap-4">
      <ContentHeading
        actions={canEdit && (
          <>
            <Button variant="secondary" asChild><Link href="/content/posts/new">Add blog post</Link></Button>
            <Button asChild><Link href="/content/pages/new">Add page</Link></Button>
          </>
        )}
      />

      {error && <Alert tone="error">{error}</Alert>}

      <section className="list-card" aria-label="Pages">
        <ContentTabs current="/content">
          {pages && pages.length > 0 && (
            <div className="relative w-full sm:max-w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-faint" aria-hidden />
              <Input type="search" aria-label="Find a page" placeholder="Find a page" value={find} onChange={(e) => setFind(e.target.value)} className="pl-8" />
            </div>
          )}
        </ContentTabs>

        {pages === null && loading("Loading pages")}
        {pages?.length === 0 && (
          <EmptyState
            title="Add your first page"
            action={canEdit && <Button asChild><Link href="/content/pages/new">Add page</Link></Button>}
          >
            Pages hold information that rarely changes, like About us, FAQ and your store policies.
          </EmptyState>
        )}
        {pages && pages.length > 0 && (shown.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted">
            No pages match “{find.trim()}”. <button type="button" className="font-medium text-primary hover:underline" onClick={() => setFind("")}>Clear search</button>
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-line-soft bg-sunken text-left text-xs text-muted">
              {selected.size > 0 ? (
                <tr className="h-10">
                  <th scope="col" className="w-11 pl-[var(--page-x)]">
                    <SelectBox checked={allShown} mixed={someShown} onChange={(on) => select(shownIds, on)} label="Select all pages" />
                  </th>
                  <th scope="col" colSpan={cols - 1} className="pr-[var(--page-x)] font-medium">
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-ink">{selected.size.toLocaleString("en")} selected</span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
                      <Button type="button" variant="danger" size="sm" className="ml-auto" loading={deleting} onClick={removeSelected}>
                        {!deleting && <Trash2 aria-hidden />}Delete
                      </Button>
                    </div>
                  </th>
                </tr>
              ) : (
                <tr className="h-10">
                  {canEdit && (
                    <th scope="col" className="w-11 pl-[var(--page-x)]">
                      <SelectBox checked={false} onChange={(on) => select(shownIds, on)} label="Select all pages" />
                    </th>
                  )}
                  <th scope="col" className="px-3 font-medium first:pl-4">Title</th>
                  <th scope="col" className="px-3 font-medium max-md:hidden">URL</th>
                  <th scope="col" className="px-3 font-medium max-sm:pr-4">Visibility</th>
                  <th scope="col" className="pl-3 pr-4 font-medium max-sm:hidden">Updated</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-line-soft">
              {shown.map((p) => {
                const checked = selected.has(p.id);
                return (
                  <tr key={p.id} className={cn("relative h-12", checked ? "bg-primary-tint/60" : "hover:bg-sunken")}>
                    {canEdit && (
                      <td className="pl-[var(--page-x)]">
                        <SelectBox checked={checked} onChange={(on) => select([p.id], on)} label={`Select ${p.title}`} />
                      </td>
                    )}
                    {/* The link covers the whole row; the checkbox sits above it. */}
                    <td className="w-[45%] max-w-0 px-3 first:pl-4 max-md:w-full">
                      <Link href={`/content/pages/${p.id}`} className="block truncate font-semibold after:absolute after:inset-0">{p.title}</Link>
                      <span className="block truncate text-note text-muted md:hidden">/pages/{p.slug}</span>
                    </td>
                    <td className="max-w-0 px-3 text-ink-soft max-md:hidden"><span className="block truncate">/pages/{p.slug}</span></td>
                    <td className="px-3 max-sm:pr-4"><StatusBadge status={p.status} /></td>
                    <td className="whitespace-nowrap pl-3 pr-4 text-ink-soft max-sm:hidden">{timeAgo(p.updatedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
      </section>

      <Panel>
        <PanelHeader
          className="items-center border-b border-line-soft pb-4"
          title="Homepage banners"
          description="Live banners show on the homepage in this order."
          action={canEdit && banners && banners.length > 0 && <Button variant="secondary" asChild><Link href="/content/banners/new">Add banner</Link></Button>}
        />
        {banners === null && loading("Loading banners")}
        {banners?.length === 0 && (
          <EmptyState
            title={canEdit ? "Add a banner to your homepage" : "No homepage banners yet"}
            illustration={<BannerSketch />}
            action={canEdit && <Button asChild><Link href="/content/banners/new">Add banner</Link></Button>}
          >
            Use banners to promote a sale, a new collection or free shipping.
          </EmptyState>
        )}
        {banners && banners.length > 0 && (
          <ol className="divide-y divide-line-soft">
            {banners.map((b, i) => (
              <li key={b.id} className="relative flex items-center gap-4 px-4 py-3 text-sm hover:bg-sunken">
                <span className="w-6 shrink-0 text-center text-note tabular-nums text-muted" aria-label={`Position ${i + 1}`}>{i + 1}</span>
                <span className="grid aspect-[5/2] w-36 shrink-0 place-items-center overflow-hidden rounded-control border border-line-soft bg-canvas max-sm:hidden">
                  {b.imageId ? <img src={bannerImageUrl(b.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <Link href={`/content/banners/${b.id}`} className="block truncate font-semibold after:absolute after:inset-0">{b.title}</Link>
                  {b.text && <span className="block truncate text-note text-muted">{b.text}</span>}
                  {b.buttonLabel && <span className="block truncate text-note text-muted">Button: {b.buttonLabel}</span>}
                </span>
                <StatusBadge status={b.status} />
                {canEdit && (
                  <span className="relative z-10 flex shrink-0">
                    <Button variant="ghost" size="icon" disabled={moving || i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${b.title} up`}><ArrowUp aria-hidden /></Button>
                    <Button variant="ghost" size="icon" disabled={moving || i === banners.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${b.title} down`}><ArrowDown aria-hidden /></Button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

/** A checkbox that sits above the link covering its row, with a target bigger than the box. */
function SelectBox({ checked, mixed, onChange, label }: { checked: boolean; mixed?: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="relative z-10 -ml-2.5 grid size-9 cursor-pointer place-items-center">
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

/** A small drawing of a banner: two lines of text and a button. */
function BannerSketch() {
  return (
    <div className="w-[272px] max-w-full rounded-panel border border-line bg-sunken p-4 text-left shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      <span className="block h-2.5 w-[60%] rounded-full bg-line" />
      <span className="mt-3 block h-2 w-[40%] rounded-full bg-line" />
      <span className="mt-4 block h-5 w-[72px] rounded-[6px] bg-brand" />
    </div>
  );
}
