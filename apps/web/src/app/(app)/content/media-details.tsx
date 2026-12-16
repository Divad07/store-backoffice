"use client";

import { Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Textarea } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { contentError, mediaUrl, type Media, type MediaDetail } from "@/lib/content";
import { formatDateTime } from "@/lib/utils";

export function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** Beside the list on a wide screen; a sheet over the bottom of a small one. */
export function MediaDetails({ id, canEdit, onClose, onChanged, onDeleted }: { id: string; canEdit: boolean; onClose: () => void; onChanged: () => void; onDeleted: (name: string) => void }) {
  const [media, setMedia] = useState<MediaDetail | null>(null);
  const [dimensions, setDimensions] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [alt, setAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const toast = useToast();

  useEffect(() => {
    api<MediaDetail>(`/content/media/${id}`)
      .then((m) => { setMedia(m); setName(m.name); setAlt(m.alt); })
      .catch((err) => setError(contentError(err, "The image couldn't load.")));
  }, [id]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(contentError(err, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      const saved = await api<Media>(`/content/media/${id}`, { method: "PUT", json: { name, alt } });
      setMedia((m) => m && { ...m, ...saved });
      setName(saved.name);
      setAlt(saved.alt);
      toast("Image details saved.");
      onChanged();
    });
  }

  async function remove() {
    if (!media || !(await confirm({ title: `Delete ${media.name}?`, text: "This can't be undone.", confirm: "Delete image", danger: true }))) return;
    void run(async () => {
      await api(`/content/media/${id}`, { method: "DELETE" });
      onDeleted(media.name);
    });
  }

  return (
    <Panel className="max-h-[calc(100vh-96px)] overflow-y-auto max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:max-h-[85vh] max-lg:rounded-b-none max-lg:shadow-overlay lg:sticky lg:top-20">
      <PanelHeader title="Image details" className="sticky top-0 z-10 items-center border-b border-line-soft bg-surface py-2.5" action={<Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close details"><X /></Button>} />
      <form onSubmit={save} noValidate className="space-y-4 p-5">
        {error && <Alert tone="error">{error}</Alert>}
        {!media && !error && <div role="status" aria-label="Loading image" className="space-y-3"><Skeleton className="h-48" /><Skeleton className="h-9" /></div>}
        {media && (
          <>
            <a href={mediaUrl(id)} target="_blank" rel="noreferrer" title="Open full size" className="block">
              <img
                src={mediaUrl(id)}
                alt={media.alt}
                onLoad={(e) => setDimensions(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight} px`)}
                className="max-h-56 w-full rounded-control border border-line bg-canvas object-contain"
              />
            </a>
            <p className="text-note text-muted">{dimensions && `${dimensions}, `}{formatBytes(media.size)}<br />Uploaded {formatDateTime(media.createdAt)}</p>
            <fieldset disabled={!canEdit} className="space-y-4">
              <Field label="Name" htmlFor="media-name"><Input id="media-name" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Description" htmlFor="media-alt" hint="Read out to people who can't see the image, and used by Google."><Textarea id="media-alt" rows={2} maxLength={250} value={alt} onChange={(e) => setAlt(e.target.value)} /></Field>
            </fieldset>
            <div className="text-sm">
              <h3 className="text-note font-medium">Used in</h3>
              {media.uses.length === 0 && <p className="text-muted">No pages, posts or emails.</p>}
              <ul className="max-h-32 overflow-y-auto">
                {media.uses.map((u) => (
                  <li key={u.id} className="truncate"><Link href={u.kind === "email" ? `/marketing/templates/${u.id}` : u.kind === "campaign" ? `/marketing/campaigns/${u.id}` : `/content/${u.kind}s/${u.id}`} className="text-primary hover:underline">{u.title}</Link></li>
                ))}
              </ul>
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <Button type="submit" size="sm" loading={busy} disabled={name === media.name && alt === media.alt}>Save</Button>
                <Button type="button" variant="danger" size="sm" disabled={busy || media.uses.length > 0} title={media.uses.length ? media.uses.some((u) => u.kind === "email" || u.kind === "campaign") ? "Customers may still open emails that show it" : "Remove it from the pages and posts above first" : undefined} onClick={remove}><Trash2 aria-hidden />Delete</Button>
              </div>
            )}
          </>
        )}
      </form>
    </Panel>
  );
}
