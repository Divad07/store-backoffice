"use client";

import { LayoutGrid, List, Search, Trash2, Upload } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Input, Select } from "@/components/ui/form";
import { EmptyState, Segmented, Skeleton } from "@/components/ui/page";
import { Panel } from "@/components/ui/panel";
import { LoadMore } from "@/components/ui/pager";
import { api } from "@/lib/api";
import { contentError, mediaThumbUrl, type MediaPage } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { ContentHeading, ContentTabs } from "./content-heading";
import { FilterChips, PageCheckbox } from "./list-tools";
import { formatBytes, MediaDetails } from "./media-details";
import { IMAGE_TYPES, useMediaUpload } from "./use-media-upload";

const FILTERS = ["q", "show", "sort"] as const;
type Filter = (typeof FILTERS)[number];
type Item = MediaPage["items"][number];
type View = "grid" | "list";

const PAGE_SIZE = "48";
const VIEWS = [
  { value: "grid", label: "Grid view", icon: <LayoutGrid aria-hidden /> },
  { value: "list", label: "List view", icon: <List aria-hidden /> },
] as const;
const VIEW_KEY = "backoffice:media-view";

/** Built for large libraries: small previews, filters in the address, and deleting in bulk. */
export function MediaLibrary() {
  const { me } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const search = useSearchParams();
  const allowed = canView(me.permissions, "content");
  const canEdit = me.permissions.content === "edit";
  const key = search.toString();
  const value = (f: Filter) => search.get(f) ?? "";

  const [data, setData] = useState<MediaPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState(value("q"));
  const [view, setView] = useState<View>("grid");
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  const go = useCallback((changes: Partial<Record<Filter, string>>) => {
    const next = new URLSearchParams(key);
    next.delete("page"); // Old links: the grid now loads more in place.
    for (const [f, v] of Object.entries(changes)) if (v) next.set(f, v); else next.delete(f);
    router.push(next.size ? `/content/media?${next}` : "/content/media", { scroll: false });
  }, [key, router]);

  const load = useCallback(async () => {
    // A slow answer to an earlier filter must not replace a newer one.
    const request = ++latest.current;
    const from = new URLSearchParams(key);
    const params = new URLSearchParams({ pageSize: PAGE_SIZE });
    for (const f of FILTERS) if (from.get(f)) params.set(f, from.get(f)!);
    setLoading(true);
    try {
      const next = await api<MediaPage>(`/content/media?${params}`);
      if (request !== latest.current) return;
      setData(next);
    } catch (err) {
      if (request === latest.current) setError(contentError(err, "The images couldn't load. Try again."));
    }
    if (request === latest.current) setLoading(false);
  }, [key]);

  /** The next batch, added under the images already shown. */
  const loadMore = useCallback(async () => {
    if (!data) return;
    const request = ++latest.current;
    const from = new URLSearchParams(key);
    const params = new URLSearchParams({ pageSize: PAGE_SIZE, page: String(data.page + 1) });
    for (const f of FILTERS) if (from.get(f)) params.set(f, from.get(f)!);
    setLoadingMore(true);
    try {
      const next = await api<MediaPage>(`/content/media?${params}`);
      if (request !== latest.current) return;
      // An image uploaded meanwhile shifts the pages; don't show one twice.
      const seen = new Set(data.items.map((m) => m.id));
      setData({ ...next, items: [...data.items, ...next.items.filter((m) => !seen.has(m.id))] });
    } catch (err) {
      if (request === latest.current) setError(contentError(err, "More images couldn't load. Try again."));
    }
    setLoadingMore(false);
  }, [data, key]);

  useEffect(() => {
    if (allowed) void load();
  }, [load, allowed]);
  useEffect(() => setQuery(new URLSearchParams(key).get("q") ?? ""), [key]);
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === "list") setView("list");
  }, []);

  const { upload, progress, problems, clearProblems } = useMediaUpload((uploaded) => {
    toast(uploaded.length === 1 ? `${uploaded[0]!.name} is uploaded.` : `${uploaded.length.toLocaleString("en")} images are uploaded.`);
    if (uploaded.length === 1) setOpenId(uploaded[0]!.id); // ready to describe
    // Show the new images: newest first, without filters.
    if (key) router.push("/content/media", { scroll: false });
    else void load();
  });

  if (!allowed) return <ModulePlaceholder moduleKey="content" />;

  function changeView(next: View) {
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  }

  function select(ids: string[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  async function removeSelected() {
    const ids = [...selected];
    if (!(await confirm({ title: `Delete ${ids.length === 1 ? "this image" : `these ${ids.length} images`}?`, text: "Images that are still used in a page or post are kept. This can't be undone.", confirm: ids.length === 1 ? "Delete image" : `Delete ${ids.length} images`, danger: true }))) return;
    setDeleting(true);
    setError(null);
    try {
      let deleted = 0;
      let kept = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const result = await api<{ deleted: number; kept: number }>("/content/media/delete", { method: "POST", json: { ids: ids.slice(i, i + 500) } });
        deleted += result.deleted;
        kept += result.kept;
      }
      const count = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "image" : "images"}`;
      toast([deleted && `${count(deleted)} deleted.`, kept && `${count(kept)} kept, because ${kept === 1 ? "it is" : "they are"} still in use.`].filter(Boolean).join(" ") || "Those images were already deleted.", deleted ? "success" : "error");
      setSelected(new Set());
      setOpenId(null);
    } catch (err) {
      setError(contentError(err, "The images couldn't be deleted. Try again."));
    }
    setDeleting(false);
    await load();
  }

  const library = data?.library;
  const pageIds = data?.items.map((m) => m.id) ?? [];
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const filtered = Boolean(value("q") || value("show"));
  const shows = [
    { value: "", label: "All", count: library?.count },
    { value: "unused", label: "Not used", count: library?.unused },
    { value: "undescribed", label: "No description", count: library?.undescribed },
  ];

  const itemProps = (m: Item) => ({
    media: m,
    canEdit,
    open: m.id === openId,
    checked: selected.has(m.id),
    onOpen: () => setOpenId(m.id),
    onCheck: (on: boolean) => select([m.id], on),
  });

  return (
    <div className="flex flex-col gap-4">
      <ContentHeading
        actions={canEdit && (
          <Button type="button" loading={Boolean(progress)} onClick={() => files.current?.click()}>
            {!progress && <Upload aria-hidden />}Upload images
          </Button>
        )}
      />

      <input
        ref={files}
        type="file"
        accept={IMAGE_TYPES}
        multiple
        hidden
        onChange={(e) => {
          const chosen = [...(e.target.files ?? [])];
          e.target.value = ""; // so the same files can be chosen again
          void upload(chosen);
        }}
      />

      {progress && (
        <Panel className="space-y-2 px-4 py-3 text-sm">
          <p role="status"><strong className="font-medium">Uploading images:</strong> {progress.done.toLocaleString("en")} of {progress.total.toLocaleString("en")}. Keep this page open.</p>
          <div className="h-1.5 overflow-hidden rounded-full bg-line-soft"><div className="h-full bg-primary transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
        </Panel>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {problems.length > 0 && (
        <Alert tone="error">
          <p className="font-medium">{problems.length === 1 ? "1 image wasn't uploaded" : `${problems.length} images weren't uploaded`}</p>
          <ul className="max-h-32 overflow-y-auto">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          <button type="button" className="font-medium underline" onClick={clearProblems}>Dismiss</button>
        </Alert>
      )}

      <div className={cn("grid grid-cols-1 items-start gap-4", openId && "lg:grid-cols-[minmax(0,1fr)_320px]")}>
        <Panel
          onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(e) => { if (!canEdit) return; e.preventDefault(); setDragging(false); void upload([...e.dataTransfer.files]); }}
        >
          <ContentTabs current="/content/media" />
          <div className="sticky top-14 z-20 border-b border-line bg-surface px-4 py-1.5">
            {selected.size > 0 ? (
              <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <PageCheckbox checked={allOnPage} onChange={(on) => select(pageIds, on)} />
                <strong className="font-medium">{selected.size.toLocaleString("en")} selected</strong>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
                <Button type="button" variant="danger" size="sm" className="ml-auto" loading={deleting} onClick={removeSelected}>{!deleting && <Trash2 aria-hidden />}Delete selected</Button>
              </div>
            ) : (
              <div className="flex min-h-8 items-center gap-x-4 text-sm">
                {canEdit && pageIds.length > 0 && <PageCheckbox checked={false} onChange={(on) => select(pageIds, on)} />}
                <FilterChips options={shows} value={value("show")} onChange={(show) => go({ show })} />
                {library && !openId && <span className="ml-auto shrink-0 text-note text-muted max-md:hidden">{formatBytes(library.bytes)} in total</span>}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
            <form className="relative min-w-0 flex-1 basis-full sm:max-w-sm sm:basis-56" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
              <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-faint" aria-hidden />
              <Input type="search" enterKeyHint="search" aria-label="Search images" placeholder="Search by name or description" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
              <button type="submit" className="sr-only">Search</button>
            </form>
            <Select aria-label="Sort by" value={value("sort")} onChange={(e) => go({ sort: e.target.value })} className="w-auto max-sm:flex-1">
              <option value="">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name A–Z</option>
              <option value="largest">Largest files</option>
            </Select>
            <div className="sm:ml-auto"><Segmented label="View" options={VIEWS} value={view} onChange={changeView} /></div>
          </div>

          <div className={cn("p-4 transition-opacity", loading && data && "opacity-50")} aria-busy={loading}>
            {!data && loading && (
              <div role="status" aria-label="Loading images" className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4">
                {Array.from({ length: 18 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}
              </div>
            )}
            {data?.total === 0 && (
              filtered
                ? <p className="py-10 text-center text-sm text-muted">No images match. <button type="button" className="font-medium text-primary hover:underline" onClick={() => router.push("/content/media")}>Clear filters</button></p>
                : <EmptyState title="No images yet">{canEdit && "Drop images here, or use Upload images. JPG, PNG or WebP, up to 5 MB each."}</EmptyState>
            )}
            {data && data.items.length > 0 && (view === "grid" ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4">
                {data.items.map((m) => <Tile key={m.id} {...itemProps(m)} />)}
              </ul>
            ) : (
              <div className="-mx-4 -my-5 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-line-soft bg-sunken">
                    <tr className="text-left text-xs text-muted">
                      {canEdit && <th className="w-10 h-8 pl-4"><span className="sr-only">Select</span></th>}
                      <th className="h-8 px-3 font-medium">Image</th>
                      <th className="h-8 px-3 font-medium max-md:hidden">Used</th>
                      <th className="h-8 px-3 text-right font-medium">Size</th>
                      <th className={cn("px-4 text-right font-medium max-md:hidden", openId && "lg:hidden")}>Uploaded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">{data.items.map((m) => <Row key={m.id} {...itemProps(m)} narrow={Boolean(openId)} />)}</tbody>
                </table>
              </div>
            ))}
          </div>

          {data && data.total > 0 && <LoadMore className="px-4" shown={data.items.length} total={data.total} noun="image" loading={loadingMore} onMore={() => void loadMore()} label="Load more images" />}

          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-panel border-2 border-dashed border-primary bg-primary-tint/90">
              <p className="text-section text-primary-strong">Drop the images to upload them</p>
            </div>
          )}
        </Panel>

        {openId && (
          <MediaDetails
            key={openId}
            id={openId}
            canEdit={canEdit}
            onClose={() => setOpenId(null)}
            onChanged={() => void load()}
            onDeleted={(name) => { select([openId], false); setOpenId(null); toast(`${name} is deleted.`); void load(); }}
          />
        )}
      </div>
    </div>
  );
}

interface ItemProps { media: Item; canEdit: boolean; open: boolean; checked: boolean; onOpen: () => void; onCheck: (on: boolean) => void }

function Tile({ media, canEdit, open, checked, onOpen, onCheck }: ItemProps) {
  // Opening the details makes the grid narrower, which can move this image off the screen.
  const tile = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (open) tile.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <li ref={tile} className="group relative scroll-mb-6 scroll-mt-36">
      <button type="button" aria-pressed={open} onClick={onOpen} className="block w-full rounded-control text-left">
        <span className={cn("block aspect-square overflow-hidden rounded-control border bg-canvas", open || checked ? "border-primary ring-3 ring-primary/25" : "border-line group-hover:border-muted")}>
          <img src={mediaThumbUrl(media.id)} alt={media.alt} loading="lazy" decoding="async" className="size-full object-cover" />
        </span>
        <span className="mt-1.5 block truncate text-note font-medium" title={media.name}>{media.name}</span>
        <span className="block truncate text-xs text-muted">{formatBytes(media.size)}{!media.used && ", not used"}</span>
      </button>
      {canEdit && (
        // The label is bigger than the box, so it is easy to hit.
        <label className="absolute left-0 top-0 grid size-10 cursor-pointer place-items-center">
          <input type="checkbox" className="rounded-sm ring-3 ring-surface/85" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${media.name}`} />
        </label>
      )}
    </li>
  );
}

function Row({ media, canEdit, open, checked, onOpen, onCheck, narrow }: ItemProps & { narrow: boolean }) {
  return (
    <tr className={open || checked ? "bg-primary-tint/60" : "hover:bg-sunken"}>
      {canEdit && <td className="py-2 pl-4"><input type="checkbox" className="block" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${media.name}`} /></td>}
      <td className="w-full max-w-0 px-3 py-2">
        <button type="button" aria-pressed={open} onClick={onOpen} className="flex w-full items-center gap-3 text-left">
          <img src={mediaThumbUrl(media.id)} alt="" loading="lazy" decoding="async" className="size-10 shrink-0 rounded-control border border-line-soft bg-canvas object-cover" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{media.name}</span>
            <span className={cn("block truncate text-note", media.alt ? "text-muted" : "text-warning")}>{media.alt || "No description"}</span>
          </span>
        </button>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-ink-soft max-md:hidden">{media.used ? "In use" : "Not used"}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right text-ink-soft">{formatBytes(media.size)}</td>
      <td className={cn("whitespace-nowrap px-4 py-2 text-right text-ink-soft max-md:hidden", narrow && "lg:hidden")}>{formatDateTime(media.createdAt)}</td>
    </tr>
  );
}
