"use client";

import { ArrowDown, ArrowUp, ImageIcon, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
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

  const loading = !error && <p className="px-5 py-5 text-sm text-muted">Loading…</p>;

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <ContentHeading current="/content" />

      {error && <Alert tone="error">{error}</Alert>}

      <Panel>
        <PanelHeader
          title="Pages"
          description="Information pages, like About, FAQ and your store policies."
          action={canEdit && <Button size="sm" variant="secondary" asChild><Link href="/content/pages/new"><Plus aria-hidden />New page</Link></Button>}
        />
        {pages === null && loading}
        {pages?.length === 0 && <p className="px-5 py-5 text-sm text-muted">No pages yet.</p>}
        <ul>
          {pages?.map((p) => (
            <li key={p.id} className="relative flex items-center gap-4 border-t border-line-soft px-5 py-3 text-sm first:border-t-0 hover:bg-canvas/60">
              <span className="min-w-0 flex-1">
                {/* The link covers the whole row. */}
                <Link href={`/content/pages/${p.id}`} className="block truncate font-semibold after:absolute after:inset-0">{p.title}</Link>
                <span className="block truncate text-[13px] text-muted">/pages/{p.slug}</span>
              </span>
              <StatusBadge status={p.status} />
              <span className="hidden w-24 shrink-0 text-right text-ink-soft sm:block">{timeAgo(p.updatedAt)}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel>
        <PanelHeader
          title="Homepage banners"
          description="Live banners show on the homepage in this order."
          action={canEdit && <Button size="sm" variant="secondary" asChild><Link href="/content/banners/new"><Plus aria-hidden />New banner</Link></Button>}
        />
        {banners === null && loading}
        {banners?.length === 0 && <p className="px-5 py-5 text-sm text-muted">No banners yet.</p>}
        <ul>
          {banners?.map((b, i) => (
            <li key={b.id} className="relative flex items-center gap-4 border-t border-line-soft px-5 py-3 text-sm first:border-t-0 hover:bg-canvas/60">
              <span className="grid h-12 w-24 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-control)] border border-line-soft bg-canvas max-sm:hidden">
                {b.imageId ? <img src={bannerImageUrl(b.imageId)} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <Link href={`/content/banners/${b.id}`} className="block truncate font-semibold after:absolute after:inset-0">{b.title}</Link>
                {b.text && <span className="block truncate text-[13px] text-muted">{b.text}</span>}
              </span>
              <StatusBadge status={b.status} />
              {canEdit && (
                <span className="relative z-10 flex shrink-0">
                  <Button variant="ghost" size="icon" disabled={moving || i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${b.title} up`}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon" disabled={moving || i === banners.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${b.title} down`}><ArrowDown /></Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
