"use client";

import { ImageIcon, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Alert, Input } from "@/components/ui/form";
import { Pager } from "@/components/ui/pager";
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
        <img src={mediaUrl(mediaId)} alt="" className="max-h-64 max-w-full rounded-[var(--radius-control)] border border-line bg-canvas object-contain" />
      ) : (
        <span className="grid h-28 place-items-center rounded-[var(--radius-control)] border border-dashed border-line bg-canvas"><ImageIcon className="size-5 text-faint" aria-hidden /></span>
      )}
      <div className="flex gap-2">
        <Button id={id} type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>{mediaId ? "Change image" : "Choose image"}</Button>
        {removable && mediaId && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Remove</Button>}
      </div>
      {open && <MediaPicker selectedId={mediaId} onClose={() => setOpen(false)} onPick={(m) => { onChange(m.id); setOpen(false); }} />}
    </div>
  );
}

/** Rendered outside the editor's form, so nothing in it can submit that form. Only opens for people who can edit. */
export function MediaPicker({ selectedId, onPick, onClose }: { selectedId: string | null; onPick: (media: Media) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [data, setData] = useState<MediaPage | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState({ q: "", page: 1 });
  const [error, setError] = useState<string | null>(null);
  const { upload, progress, problems } = useMediaUpload((uploaded) => {
    if (uploaded.length === 1) return onPick(uploaded[0]!);
    setQuery("");
    setFilter({ q: "", page: 1 }); // a new object, so the list loads again
  });

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  const load = useCallback(async () => {
    // A slow answer to an earlier search must not replace a newer one.
    const request = ++latest.current;
    const params = new URLSearchParams({ page: String(filter.page), ...(filter.q ? { q: filter.q } : {}) });
    try {
      const next = await api<MediaPage>(`/content/media?${params}`);
      if (request === latest.current) setData(next);
    } catch (err) {
      if (request === latest.current) setError(contentError(err, "The images couldn't load. Try again."));
    }
  }, [filter]);
  useEffect(() => void load(), [load]);

  // Search shortly after typing stops.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.q === query.trim() ? f : { q: query.trim(), page: 1 })), 300);
    return () => clearTimeout(timer);
  }, [query]);

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="media-picker-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto w-[min(920px,calc(100vw-32px))] rounded-[var(--radius-panel)] border border-line bg-surface p-0 text-ink backdrop:bg-ink/50"
    >
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 id="media-picker-title" className="text-lg font-semibold">Choose an image</h2>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X /></Button>
        </div>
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
        {!data && !error && <p className="py-4 text-sm text-muted">Loading images…</p>}
        {data?.total === 0 && <p className="py-4 text-sm text-muted">{filter.q ? "No images match." : "No images yet. Upload a JPG, PNG or WebP, up to 5 MB each."}</p>}
        {data && data.items.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {data.items.map((m) => (
              <li key={m.id}>
                <button type="button" aria-pressed={m.id === selectedId} onClick={() => onPick(m)} className="block w-full rounded-[var(--radius-control)] text-left">
                  <span className={cn("block aspect-square overflow-hidden rounded-[var(--radius-control)] border bg-canvas", m.id === selectedId ? "border-shelf ring-3 ring-shelf/25" : "border-line hover:border-muted")}>
                    <img src={mediaThumbUrl(m.id)} alt={m.alt} loading="lazy" className="size-full object-cover" />
                  </span>
                  <span className="mt-1 block truncate text-[13px] text-ink-soft">{m.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {data && <Pager data={data} noun="image" onPage={(page) => setFilter((f) => ({ ...f, page }))} />}
      </div>
    </dialog>,
    document.body,
  );
}
