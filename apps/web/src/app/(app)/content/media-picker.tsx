"use client";

import { ImageIcon, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Input } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { LoadMore } from "@/components/ui/pager";
import { api } from "@/lib/api";
import { contentError, mediaThumbUrl, mediaUrl, type Media, type MediaPage } from "@/lib/content";
import { cn } from "@/lib/utils";
import { IMAGE_TYPES, useMediaUpload } from "./use-media-upload";

/** Shows the chosen library image, with buttons to choose another. Inside a disabled fieldset it is view only. */
export function ImageChoice({ id, mediaId, onChange, removable = false }: { id: string; mediaId: string | null; onChange: (mediaId: string | null) => void; removable?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      {mediaId ? (
        <img src={mediaUrl(mediaId)} alt="" className="max-h-64 max-w-full rounded-control border border-line bg-canvas object-contain" />
      ) : (
        <span className="grid h-28 place-items-center rounded-control border border-dashed border-line-strong bg-canvas"><ImageIcon className="size-5 text-faint" aria-hidden /></span>
      )}
      <div className="flex gap-2">
        <Button id={id} type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>{mediaId ? "Change image" : "Choose image"}</Button>
        {removable && mediaId && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Remove</Button>}
      </div>
      {open && <MediaPicker selectedId={mediaId} onClose={() => setOpen(false)} onPick={(m) => { onChange(m.id); setOpen(false); }} />}
    </div>
  );
}

/** Only opens for people who can edit. */
export function MediaPicker({ selectedId, onPick, onClose }: { selectedId: string | null; onPick: (media: Media) => void; onClose: () => void }) {
  const files = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [data, setData] = useState<MediaPage | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState({ q: "", page: 1 });
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const { upload, progress, problems } = useMediaUpload((uploaded) => {
    if (uploaded.length === 1) return onPick(uploaded[0]!);
    setQuery("");
    setFilter({ q: "", page: 1 }); // a new object, so the list loads again
  });

  const load = useCallback(async () => {
    // A slow answer to an earlier search must not replace a newer one.
    const request = ++latest.current;
    const params = new URLSearchParams({ page: String(filter.page), ...(filter.q ? { q: filter.q } : {}) });
    try {
      const next = await api<MediaPage>(`/content/media?${params}`);
      if (request !== latest.current) return;
      // Later batches go under the images already shown, without showing one twice.
      setData((shown) => {
        if (filter.page === 1 || !shown) return next;
        const seen = new Set(shown.items.map((m) => m.id));
        return { ...next, items: [...shown.items, ...next.items.filter((m) => !seen.has(m.id))] };
      });
    } catch (err) {
      if (request === latest.current) setError(contentError(err, "The images couldn't load. Try again."));
    }
    if (request === latest.current) setLoadingMore(false);
  }, [filter]);
  useEffect(() => void load(), [load]);

  // Search shortly after typing stops.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.q === query.trim() ? f : { q: query.trim(), page: 1 })), 300);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <Dialog size="lg" title="Choose an image" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-3">
          <Input type="search" aria-label="Search images" placeholder="Search by name or description" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button type="button" variant="secondary" className="shrink-0" loading={Boolean(progress)} onClick={() => files.current?.click()}>
            {!progress && <Upload aria-hidden />}{progress && progress.total > 1 ? `${progress.done} of ${progress.total}` : "Upload"}
          </Button>
        </div>
        <input
          ref={files}
          type="file"
          accept={IMAGE_TYPES}
          multiple
          hidden
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            e.target.value = ""; // so the same file can be chosen again
            void upload(chosen);
          }}
        />
        {(error || problems.length > 0) && <Alert tone="error">{error ?? problems.slice(0, 5).join(" ")}</Alert>}
        {!data && !error && <div role="status" aria-label="Loading images" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</div>}
        {data?.total === 0 && <p className="py-4 text-sm text-muted">{filter.q ? "No images match." : "No images yet. Upload a JPG, PNG or WebP, up to 5 MB each."}</p>}
        {data && data.items.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {data.items.map((m) => (
              <li key={m.id}>
                <button type="button" aria-pressed={m.id === selectedId} onClick={() => onPick(m)} className="block w-full rounded-control text-left">
                  <span className={cn("block aspect-square overflow-hidden rounded-control border bg-canvas", m.id === selectedId ? "border-primary ring-3 ring-primary/25" : "border-line hover:border-muted")}>
                    <img src={mediaThumbUrl(m.id)} alt={m.alt} loading="lazy" className="size-full object-cover" />
                  </span>
                  <span className="mt-1 block truncate text-note text-ink-soft">{m.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {data && <LoadMore shown={data.items.length} total={data.total} noun="image" loading={loadingMore} onMore={() => { setLoadingMore(true); setFilter((f) => ({ ...f, page: (data.page ?? f.page) + 1 })); }} label="Load more images" />}
      </div>
    </Dialog>
  );
}
