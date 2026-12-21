"use client";

import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { catalogError, imageUrl, type ProductImage } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { DescribeImages } from "./describe-images";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 20;

/** Uploading, ordering and describing images. Every change is saved straight away. */
export function ProductImages({ productId, images, onChange, canEdit }: { productId: string | null; images: ProductImage[]; onChange: (images: ProductImage[]) => void; canEdit: boolean }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function run(action: () => Promise<ProductImage[]>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
    } catch (err) {
      setError(catalogError(err, "The images couldn't be changed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: File[]) {
    setBusy(true);
    setError(null);
    const problems: string[] = [];
    for (const file of files) {
      if (file.size > MAX_BYTES) {
        problems.push(`${file.name} is larger than 5 MB.`);
        continue;
      }
      try {
        onChange(await api<ProductImage[]>(`/catalog/products/${productId}/images`, { method: "POST", body: file, headers: { "Content-Type": file.type || "image/jpeg" } }));
      } catch (err) {
        problems.push(`${file.name}: ${catalogError(err, "the upload failed.")}`);
      }
    }
    setError(problems.join(" ") || null);
    setBusy(false);
  }

  const put = (next: ProductImage[]) =>
    api<ProductImage[]>(`/catalog/products/${productId}/images`, { method: "PUT", json: { images: next.map(({ id, alt }) => ({ id, alt })) } });
  const arrange = (next: ProductImage[]) => run(() => put(next));

  async function describe(texts: Record<string, string>) {
    onChange(await put(images.map((image) => ({ ...image, alt: texts[image.id] ?? image.alt }))));
  }

  /** Puts an image in another place, keeping the description that was just typed. */
  function move(image: ProductImage, to: number) {
    const next = images.filter((x) => x.id !== image.id);
    next.splice(to, 0, image);
    void arrange(next);
  }

  async function remove(image: ProductImage) {
    if (!(await confirm({ title: "Delete this image?", text: "This can't be undone.", confirm: "Delete image", danger: true }))) return;
    setOpenId(null);
    void run(() => api(`/catalog/images/${image.id}`, { method: "DELETE" }));
  }

  const at = images.findIndex((x) => x.id === openId);
  const open = images[at];

  return (
    <Panel>
      <PanelHeader
        className="items-center"
        title="Media"
        action={canEdit && productId && images.length > 0 && <DescribeImages productId={productId} images={images} disabled={busy} onSave={describe} />}
      />
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ""; // so the same file can be chosen again
          if (files.length) void upload(files);
        }}
      />
      <div className="space-y-3 p-4 pt-3">
        {error && !open && <Alert tone="error">{error}</Alert>}
        {!productId && <p className="text-sm text-muted">Create the product first, then add its images here.</p>}
        {productId && !canEdit && images.length === 0 && <p className="text-sm text-muted">No images yet.</p>}
        {productId && (canEdit || images.length > 0) && (
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {images.map((image, i) => (
              <li key={image.id} className={cn("aspect-square", i === 0 && "col-span-2 row-span-2")}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`${i === 0 ? "Main image" : `Image ${i + 1}`}${image.alt ? `: ${image.alt}` : ", no description"}`}
                  onClick={() => setOpenId(image.id)}
                  className="block size-full overflow-hidden rounded-control bg-canvas shadow-[0_0_0_1px_var(--color-line)] hover:opacity-90 focus-visible:shadow-focus focus-visible:outline-none"
                >
                  <img src={imageUrl(image.id)} alt="" className={cn("size-full", i === 0 ? "object-contain" : "object-cover")} />
                </button>
              </li>
            ))}
            {canEdit && images.length < MAX_IMAGES && (
              <li className={images.length ? "aspect-square" : "col-span-full h-36"}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => picker.current?.click()}
                  className="flex size-full flex-col items-center justify-center gap-1 rounded-control border border-dashed border-line-strong text-sm font-medium text-primary hover:bg-sunken focus-visible:shadow-focus focus-visible:outline-none"
                >
                  {busy ? <Loader2 className="size-4 animate-spin" aria-label="Working" /> : "Add"}
                  {!images.length && <span className="text-note font-normal text-muted">JPG, PNG or WebP, up to 5 MB each</span>}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      {open && (
        <ImageDialog
          key={open.id}
          image={open}
          at={at}
          count={images.length}
          busy={busy}
          error={error}
          canEdit={canEdit}
          onMove={move}
          onRemove={remove}
          onClose={(alt) => {
            setOpenId(null);
            if (canEdit && alt !== open.alt) void arrange(images.map((x) => (x.id === open.id ? { ...x, alt } : x)));
          }}
        />
      )}
    </Panel>
  );
}

/** One image, large, with its description and place. The description is saved when this closes. */
function ImageDialog({ image, at, count, busy, error, canEdit, onMove, onRemove, onClose }: {
  image: ProductImage;
  at: number;
  count: number;
  busy: boolean;
  error: string | null;
  canEdit: boolean;
  onMove: (image: ProductImage, to: number) => void;
  onRemove: (image: ProductImage) => void;
  onClose: (alt: string) => void;
}) {
  const [text, setText] = useState(image.alt);
  const alt = text.trim();
  const move = (to: number) => onMove({ ...image, alt }, to);
  return (
    <Dialog
      size="md"
      title={at === 0 ? "Main image" : `Image ${at + 1} of ${count}`}
      description={canEdit ? "Image changes save straight away." : undefined}
      onClose={() => onClose(alt)}
      footer={
        <>
          {canEdit && (
            <div className="mr-auto flex flex-wrap gap-2">
              <Button type="button" variant="danger" disabled={busy} onClick={() => onRemove(image)}>Delete</Button>
              <Button type="button" variant="secondary" size="icon" disabled={busy || at === 0} onClick={() => move(at - 1)} aria-label="Move earlier" title="Move earlier"><ArrowLeft /></Button>
              <Button type="button" variant="secondary" size="icon" disabled={busy || at === count - 1} onClick={() => move(at + 1)} aria-label="Move later" title="Move later"><ArrowRight /></Button>
              {at > 0 && <Button type="button" variant="secondary" disabled={busy} onClick={() => move(0)}>Make main</Button>}
            </div>
          )}
          <Button type="button" onClick={() => onClose(alt)}>Done</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <img src={imageUrl(image.id)} alt={image.alt} className="mx-auto max-h-[45vh] rounded-control bg-canvas object-contain" />
        <Field label="Description" htmlFor="image-alt" hint="Read out to people who can't see the image, and used by Google.">
          <Input id="image-alt" maxLength={250} disabled={!canEdit} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onClose(alt); } }} />
        </Field>
      </div>
    </Dialog>
  );
}
