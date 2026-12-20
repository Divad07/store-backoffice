"use client";

import { ArrowDown, ArrowUp, ImageIcon, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input } from "@/components/ui/form";
import { EmptyState, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { bannerImageUrl, contentError, type Banner, type PageSummary } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { timeAgo } from "@/lib/utils";
import { ContentHeading, StatusBadge } from "./content-heading";

export function ContentOverview() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "content");
  const canEdit = me.permissions.content === "edit";
  const [pages, setPages] = useState<PageSummary[] | null>(null);
  const [banners, setBanners] = useState<Banner[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [find, setFind] = useState("");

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

  // The API sends every page at once, so finding one happens here.
  const wanted = find.trim().toLowerCase();
  const shown = pages?.filter((p) => !wanted || p.title.toLowerCase().includes(wanted) || p.slug.includes(wanted));
  const loading = !error && <div role="status" aria-label="Loading" className="space-y-3 p-4">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div>;

  return (
    <div className="flex flex-col gap-4">
      <ContentHeading current="/content" />

      {error && <Alert tone="error">{error}</Alert>}

      <Panel>
        <PanelHeader
          title="Pages"
          description="Information pages, like About, FAQ and your store policies."
          action={canEdit && <Button size="sm" asChild><Link href="/content/pages/new"><Plus aria-hidden />New page</Link></Button>}
        />
        {pages === null && loading}
        {pages?.length === 0 && <EmptyState title="No pages yet" />}
        {pages && pages.length > 0 && (
          <>
            <div className="relative mx-4 mt-3 max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-faint" aria-hidden />
              <Input type="search" aria-label="Find a page" placeholder="Find a page" value={find} onChange={(e) => setFind(e.target.value)} className="pl-8" />
            </div>
            {shown?.length === 0 ? <p className="px-4 py-10 text-center text-sm text-muted">No pages match.</p> : (
              <table className="mt-3 w-full text-sm">
                <thead className="border-y border-line-soft bg-sunken text-left text-xs text-muted">
                  <tr>
                    <th scope="col" className="h-8 pl-4 pr-3 font-medium">Title</th>
                    <th scope="col" className="px-3 font-medium max-md:hidden">Web address</th>
                    <th scope="col" className="px-3 font-medium max-sm:pr-4">Status</th>
                    <th scope="col" className="pl-3 pr-4 text-right font-medium max-sm:hidden">Changed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {shown?.map((p) => (
                    <tr key={p.id} className="relative h-11 hover:bg-sunken">
                      {/* The link covers the whole row. */}
                      <td className="w-full max-w-0 pl-4 pr-3"><Link href={`/content/pages/${p.id}`} className="block truncate font-medium after:absolute after:inset-0">{p.title}</Link></td>
                      <td className="px-3 text-ink-soft max-md:hidden"><span className="block max-w-[280px] truncate">/pages/{p.slug}</span></td>
                      <td className="px-3 max-sm:pr-4"><StatusBadge status={p.status} /></td>
                      <td className="whitespace-nowrap pl-3 pr-4 text-right text-ink-soft max-sm:hidden">{timeAgo(p.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Panel>

      <Panel>
        <PanelHeader
          title="Homepage banners"
          description="Live banners show on the homepage in this order."
          action={canEdit && <Button size="sm" variant="secondary" asChild><Link href="/content/banners/new"><Plus aria-hidden />New banner</Link></Button>}
        />
        {banners === null && loading}
        {banners?.length === 0 && <EmptyState title="No banners yet" />}
        {banners && banners.length > 0 && (
          <ol className="mt-3 divide-y divide-line-soft border-t border-line">
            {banners.map((b, i) => (
              <li key={b.id} className="relative flex items-center gap-4 px-4 py-3 text-sm hover:bg-sunken">
                <span className="grid aspect-[5/2] w-40 shrink-0 place-items-center overflow-hidden rounded-control border border-line bg-canvas max-sm:hidden">
                  {b.imageId ? <img src={bannerImageUrl(b.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <Link href={`/content/banners/${b.id}`} className="block truncate font-medium after:absolute after:inset-0">{b.title}</Link>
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
