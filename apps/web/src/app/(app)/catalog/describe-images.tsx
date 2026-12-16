"use client";

import { Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/feedback";
import { Alert, Textarea } from "@/components/ui/form";
import { api } from "@/lib/api";
import { catalogError, imageUrl, type ProductImage } from "@/lib/catalog";

interface Suggestions { images: { id: string; alt: string }[]; sample: boolean }

/** Suggests a description for every image without one. Staff can change them before they are saved. */
export function DescribeImages({ productId, images, disabled, onSave }: {
  productId: string;
  images: ProductImage[];
  disabled: boolean;
  onSave: (texts: Record<string, string>) => Promise<void>;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [texts, setTexts] = useState<Record<string, string> | null>(null);
  const [sample, setSample] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An answer that comes after the dialog was closed is dropped.
  const request = useRef(0);

  const blank = images.filter((image) => !image.alt.trim());
  const shown = texts ? blank.filter((image) => image.id in texts) : [];
  const ready = shown.filter((image) => texts?.[image.id]?.trim());

  function close() {
    request.current++;
    setOpen(false);
    setBusy(false);
    setTexts(null);
    setError(null);
  }

  async function write() {
    const id = ++request.current;
    setBusy(true);
    setError(null);
    try {
      const res = await api<Suggestions>(`/catalog/products/${productId}/image-text`, { method: "POST" });
      if (id !== request.current) return;
      setTexts(Object.fromEntries(res.images.map((image) => [image.id, image.alt])));
      setSample(res.sample);
    } catch (err) {
      if (id === request.current) setError(catalogError(err, "The AI couldn't answer. Try again in a moment."));
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  async function save() {
    if (!texts) return;
    const id = ++request.current;
    setBusy(true);
    setError(null);
    try {
      await onSave(Object.fromEntries(ready.map((image) => [image.id, (texts[image.id] ?? "").trim()])));
      toast(ready.length === 1 ? "Image description saved." : "Image descriptions saved.");
      if (id === request.current) close();
    } catch (err) {
      if (id !== request.current) return;
      setBusy(false);
      setError(catalogError(err, "The descriptions couldn't be saved. Try again."));
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={disabled || !blank.length} title={blank.length ? undefined : "Every image already has a description"} onClick={() => setOpen(true)}>
        <Sparkles aria-hidden />Describe images
      </Button>
      {open && (
        <Dialog
          title="Describe images with AI"
          description={`For ${blank.length === 1 ? "1 image" : `${blank.length} images`} without a description`}
          size="md"
          onClose={close}
          footer={texts ? (
            <>
              <Button type="button" variant="secondary" disabled={busy} onClick={write}>Try again</Button>
              <Button type="button" loading={busy} disabled={sample || !ready.length} onClick={save}>Save descriptions</Button>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
              <Button type="button" data-autofocus loading={busy} onClick={write}>{busy ? "Writing…" : "Write"}</Button>
            </>
          )}
        >
          <div className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}
            {texts ? (
              <>
                {sample
                  ? <Alert tone="warning">These are examples, not written by AI, so they can&apos;t be saved: no AI account is connected yet.</Alert>
                  : <Alert tone="info">AI can make mistakes. Check each text against its image. Empty ones are skipped.</Alert>}
                {shown.map((image) => (
                  <div key={image.id} className="flex gap-3">
                    <img src={imageUrl(image.id)} alt="" className="size-20 shrink-0 rounded-control border border-line bg-canvas object-contain" />
                    <Textarea
                      aria-label={`Description of image ${images.indexOf(image) + 1}`}
                      rows={3}
                      maxLength={250}
                      className="min-w-0 flex-1"
                      value={texts[image.id]}
                      disabled={busy}
                      onChange={(e) => setTexts({ ...texts, [image.id]: e.target.value })}
                    />
                  </div>
                ))}
              </>
            ) : (
              <p className="text-sm text-ink-soft">
                The AI suggests a short text for each image, for people who can&apos;t see it and for Google search. Small copies of these images and the product&apos;s
                saved title are sent to Google, so don&apos;t use this for photos that show customers or anything confidential. You check the texts before they are saved.
              </p>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
