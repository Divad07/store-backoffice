"use client";

import { ImagePlus, LayoutGrid, List, Trash2, Upload, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { Panel } from "@/components/ui/panel";
import { Pager } from "@/components/ui/pager";
import { api } from "@/lib/api";
import { contentError, mediaThumbUrl, type MediaPage } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { ContentHeading } from "./content-heading";
import { FilterChips, PageCheckbox } from "./list-tools";
import { formatBytes, MediaDetails } from "./media-details";
import { IMAGE_TYPES, useMediaUpload } from "./use-media-upload";

const FILTERS = ["q", "show", "sort", "page"] as const;
type Filter = (typeof FILTERS)[number];
type Item = MediaPage["items"][number];
type View = "grid" | "list";

const PAGE_SIZE = "48";
const VIEW_KEY = "backoffice:media-view";

/** Built for large libraries: small previews, filters in the address, and deleting in bulk. */
export function MediaLibrary() {
  const { me } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const allowed = canView(me.permissions, "content");
  const canEdit = me.permissions.content === "edit";
  const key = search.toString();
  const value = (f: Filter) => search.get(f) ?? "";

  const [data, setData] = useState<MediaPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(value("q"));
  const [view, setView] = useState<View>("grid");
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  const go = useCallback((changes: Partial<Record<Filter, string>>) => {
    const next = new URLSearchParams(key);
    if (!("page" in changes)) next.delete("page");
    for (const [f, v] of Object.entries(changes)) if (v) next.set(f, v); else next.delete(f);
    router.push(next.size ? `/content/media?${next}` : "/content/media", { scroll: false });
    if ("page" in changes) window.scrollTo({ top: 0 });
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
      // Deleting everything on the last page leaves it empty: go to the new last page.
      if (next.page > next.pages) return go({ page: String(next.pages) });
      setData(next);
    } catch (err) {
      if (request === latest.current) setNotice({ tone: "error", text: contentError(err, "The images couldn't load. Try again.") });
    }
    if (request === latest.current) setLoading(false);
  }, [key, go]);

  useEffect(() => {
    if (allowed) void load();
  }, [load, allowed]);
  useEffect(() => setQuery(new URLSearchParams(key).get("q") ?? ""), [key]);
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === "list") setView("list");
  }, []);

  const { upload, progress, problems, clearProblems } = useMediaUpload((uploaded) => {
    setNotice({ tone: "success", text: uploaded.length === 1 ? `${uploaded[0]!.name} is uploaded.` : `${uploaded.length.toLocaleString("en")} images are uploaded.` });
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
    if (!window.confirm(`Delete ${ids.length === 1 ? "this image" : `these ${ids.length} images`}? Images that are still used in a page or post are kept. This can't be undone.`)) return;
    setDeleting(true);
    setNotice(null);
    try {
      let deleted = 0;
      let kept = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const result = await api<{ deleted: number; kept: number }>("/content/media/delete", { method: "POST", json: { ids: ids.slice(i, i + 500) } });
        deleted += result.deleted;
        kept += result.kept;
      }
      const count = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "image" : "images"}`;
      setNotice({
        tone: deleted ? "success" : "error",
        text: [deleted && `${count(deleted)} deleted.`, kept && `${count(kept)} kept, because ${kept === 1 ? "it is" : "they are"} still in use.`].filter(Boolean).join(" ") || "Those images were already deleted.",
      });
      setSelected(new Set());
      setOpenId(null);
    } catch (err) {
      setNotice({ tone: "error", text: contentError(err, "The images couldn't be deleted. Try again.") });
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
    <div className="mx-auto max-w-[1180px] space-y-5">
      <ContentHeading current="/content/media" />

      <div className="flex flex-wrap items-center gap-3">
        <form className="flex min-w-0 flex-1 basis-full gap-2 sm:basis-auto" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: query.trim() }); }}>
          <Input type="search" aria-label="Search images" placeholder="Search by name or description" value={query} onChange={(e) => setQuery(e.target.value)} className="sm:max-w-sm" />
          <Button type="submit">Search</Button>
        </form>
        <Select aria-label="Sort by" value={value("sort")} onChange={(e) => go({ sort: e.target.value })} className="w-auto">
          <option value="">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name">Name A–Z</option>
          <option value="largest">Largest files</option>
        </Select>
        <div role="group" aria-label="View" className="flex rounded-[var(--radius-control)] border border-line bg-surface p-0.5">
          {([["grid", "Grid view", LayoutGrid], ["list", "List view", List]] as const).map(([v, label, Icon]) => (
            <button key={v} type="button" aria-label={label} title={label} aria-pressed={view === v} onClick={() => changeView(v)} className={cn("grid size-[34px] place-items-center rounded-[4px]", view === v ? "bg-shelf-tint text-shelf-strong" : "text-muted hover:text-ink")}>
              <Icon className="size-4" aria-hidden />
            </button>
          ))}
        </div>
        {canEdit && (
          <Button type="button" loading={Boolean(progress)} onClick={() => files.current?.click()}>
            {!progress && <Upload aria-hidden />}Upload images
          </Button>
        )}
      </div>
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
        <Panel className="space-y-2 px-5 py-4 text-sm">
          <p role="status"><strong className="font-semibold">Uploading images:</strong> {progress.done.toLocaleString("en")} of {progress.total.toLocaleString("en")}. Keep this page open.</p>
          <div className="h-2 overflow-hidden rounded-full bg-line-soft"><div className="h-full bg-shelf transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
        </Panel>
      )}
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {problems.length > 0 && (
        <Alert tone="error">
          <p className="font-semibold">{problems.length === 1 ? "1 image wasn't uploaded" : `${problems.length} images weren't uploaded`}</p>
          <ul className="max-h-32 overflow-y-auto">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          <button type="button" className="font-semibold underline" onClick={clearProblems}>Dismiss</button>
        </Alert>
      )}

      <div className={cn("grid grid-cols-1 items-start gap-6", openId && "lg:grid-cols-[minmax(0,1fr)_320px]")}>
        <Panel
          onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(e) => { if (!canEdit) return; e.preventDefault(); setDragging(false); void upload([...e.dataTransfer.files]); }}
        >
          <div className="sticky top-16 z-20 rounded-t-[var(--radius-panel)] border-b border-line-soft bg-surface px-5 py-3">
            {selected.size > 0 ? (
              <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <PageCheckbox checked={allOnPage} onChange={(on) => select(pageIds, on)} />
                <strong className="font-semibold">{selected.size.toLocaleString("en")} selected</strong>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
                <Button type="button" variant="danger" size="sm" className="ml-auto" loading={deleting} onClick={removeSelected}>{!deleting && <Trash2 aria-hidden />}Delete selected</Button>
              </div>
            ) : (
              <div className="flex min-h-9 items-center gap-x-4 text-sm">
                {canEdit && pageIds.length > 0 && <PageCheckbox checked={false} onChange={(on) => select(pageIds, on)} />}
                <FilterChips options={shows} value={value("show")} onChange={(show) => go({ show })} />
                {library && !openId && <span className="ml-auto shrink-0 text-muted max-md:hidden">{formatBytes(library.bytes)} in total</span>}
              </div>
            )}
          </div>

          <div className={cn("p-5 transition-opacity", loading && data && "opacity-50")} aria-busy={loading}>
            {!data && loading && (
              <div role="status" aria-label="Loading images" className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4">
                {Array.from({ length: 18 }, (_, i) => <span key={i} className="aspect-square animate-pulse rounded-[var(--radius-control)] bg-line-soft" />)}
              </div>
            )}
            {data?.total === 0 && (
              <div className="py-14 text-center text-sm text-muted">
                {filtered ? (
                  <p>No images match. <button type="button" className="font-semibold text-shelf hover:underline" onClick={() => router.push("/content/media")}>Clear filters</button></p>
                ) : (
                  <>
                    <ImagePlus className="mx-auto size-8 text-faint" aria-hidden />
                    <p className="mt-3 text-base font-semibold text-ink">No images yet</p>
                    {canEdit && <p className="mt-1">Drop images here, or use Upload images. JPG, PNG or WebP, up to 5 MB each.</p>}
                  </>
                )}
              </div>
            )}
            {data && data.items.length > 0 && (view === "grid" ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4">
                {data.items.map((m) => <Tile key={m.id} {...itemProps(m)} />)}
              </ul>
            ) : (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[13px] text-muted">
                      {canEdit && <th className="w-10 py-2.5 pl-5"><span className="sr-only">Select</span></th>}
                      <th className="px-3 py-2.5 font-medium">Image</th>
                      <th className="px-3 py-2.5 font-medium max-md:hidden">Used</th>
                      <th className="px-3 py-2.5 text-right font-medium">Size</th>
                      <th className={cn("px-5 py-2.5 text-right font-medium max-md:hidden", openId && "lg:hidden")}>Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>{data.items.map((m) => <Row key={m.id} {...itemProps(m)} narrow={Boolean(openId)} />)}</tbody>
                </table>
              </div>
            ))}
          </div>

          {data && data.total > 0 && <div className="border-t border-line-soft px-5 py-3"><Pager data={data} noun="image" onPage={(page) => go({ page: String(page) })} /></div>}

          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-[var(--radius-panel)] border-2 border-dashed border-shelf bg-shelf-tint/90">
              <p className="text-lg font-semibold text-shelf-strong">Drop the images to upload them</p>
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
            onDeleted={(name) => { select([openId], false); setOpenId(null); setNotice({ tone: "success", text: `${name} is deleted.` }); void load(); }}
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
      <button type="button" aria-pressed={open} onClick={onOpen} className="block w-full rounded-[var(--radius-control)] text-left">
        <span className={cn("block aspect-square overflow-hidden rounded-[var(--radius-control)] border bg-canvas", open || checked ? "border-shelf ring-3 ring-shelf/25" : "border-line group-hover:border-muted")}>
          <img src={mediaThumbUrl(media.id)} alt={media.alt} loading="lazy" decoding="async" className="size-full object-cover" />
        </span>
        <span className="mt-1.5 block truncate text-[13px] font-medium" title={media.name}>{media.name}</span>
        <span className="block truncate text-[12px] text-muted">{formatBytes(media.size)}{!media.used && ", not used"}</span>
      </button>
      {canEdit && (
        // The label is bigger than the box, so it is easy to hit.
        <label className="absolute left-0 top-0 grid size-10 cursor-pointer place-items-center">
          <input type="checkbox" className="size-[18px] rounded-[4px] accent-shelf shadow-[0_0_0_3px_rgba(255,255,255,0.85)]" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${media.name}`} />
        </label>
      )}
    </li>
  );
}

function Row({ media, canEdit, open, checked, onOpen, onCheck, narrow }: ItemProps & { narrow: boolean }) {
  return (
    <tr className={cn("border-t border-line-soft", open || checked ? "bg-shelf-tint/60" : "hover:bg-canvas/60")}>
      {canEdit && <td className="py-2 pl-5"><input type="checkbox" className="block size-4 accent-shelf" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${media.name}`} /></td>}
      <td className="w-full max-w-0 px-3 py-2">
        <button type="button" aria-pressed={open} onClick={onOpen} className="flex w-full items-center gap-3 text-left">
          <img src={mediaThumbUrl(media.id)} alt="" loading="lazy" decoding="async" className="size-11 shrink-0 rounded-[var(--radius-control)] border border-line-soft bg-canvas object-cover" />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{media.name}</span>
            <span className={cn("block truncate text-[13px]", media.alt ? "text-muted" : "text-amber")}>{media.alt || "No description"}</span>
          </span>
        </button>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-ink-soft max-md:hidden">{media.used ? "In use" : "Not used"}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right text-ink-soft">{formatBytes(media.size)}</td>
      <td className={cn("whitespace-nowrap px-5 py-2 text-right text-ink-soft max-md:hidden", narrow && "lg:hidden")}>{formatDateTime(media.createdAt)}</td>
    </tr>
  );
}
