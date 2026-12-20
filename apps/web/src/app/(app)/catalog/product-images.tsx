"use client";

import { ArrowLeft, ArrowRight, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/feedback";
import { Alert, Input } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { catalogError, imageUrl, type ProductImage } from "@/lib/catalog";
import { DescribeImages } from "./describe-images";

const MAX_BYTES = 5 * 1024 * 1024;

/** Uploading, ordering and describing images. Every change is saved straight away. */
export function ProductImages({ productId, images, onChange, canEdit }: { productId: string | null; images: ProductImage[]; onChange: (images: ProductImage[]) => void; canEdit: boolean }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The description boxes keep their own text, so they are made again after the AI's texts are saved.
  const [filled, setFilled] = useState(0);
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
    setFilled((n) => n + 1);
  }

  function move(from: number, to: number) {
    const next = [...images];
    next.splice(to, 0, ...next.splice(from, 1));
    void arrange(next);
  }

  async function remove(image: ProductImage) {
    if (await confirm({ title: "Delete this image?", text: "This can't be undone.", confirm: "Delete image", danger: true })) void run(() => api(`/catalog/images/${image.id}`, { method: "DELETE" }));
  }

  return (
    <Panel>
      <PanelHeader
        className="max-sm:flex-col"
        title="Images"
        description={productId ? "JPG, PNG or WebP, up to 5 MB each. Image changes save straight away." : undefined}
        action={
          canEdit && productId && (
            <div className="flex shrink-0 flex-wrap justify-end gap-2">
              {images.length > 0 && <DescribeImages productId={productId} images={images} disabled={busy} onSave={describe} />}
              <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => picker.current?.click()}>
                {!busy && <Upload aria-hidden />}Upload
              </Button>
            </div>
          )
        }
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
      <div className="space-y-4 p-4 pt-3">
        {error && <Alert tone="error">{error}</Alert>}
        {!productId && <p className="text-sm text-muted">Create the product first, then add its images here.</p>}
        {productId && images.length === 0 && <p className="text-sm text-muted">No images yet.</p>}
        {images.length > 0 && (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {images.map((image, i) => (
              <li key={image.id} className="space-y-2">
                <div className="relative aspect-square overflow-hidden rounded-control border border-line bg-canvas">
                  <img src={imageUrl(image.id)} alt={image.alt} className="size-full object-contain" />
                  {i === 0 && <Badge className="absolute left-2 top-2">Main</Badge>}
                </div>
                <Input
                  key={filled}
                  aria-label={`Description of image ${i + 1}`}
                  placeholder="Describe the image"
                  title="Read out to people who can't see the image, and used by Google"
                  className="h-8 px-2 text-note"
                  maxLength={250}
                  disabled={!canEdit}
                  defaultValue={image.alt}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                  onBlur={(e) => {
                    const alt = e.target.value.trim();
                    if (alt !== image.alt) void arrange(images.map((x) => (x.id === image.id ? { ...x, alt } : x)));
                  }}
                />
                {canEdit && (
                  <div className="flex gap-1">
                    <Button type="button" variant="ghost" size="icon" disabled={busy || i === 0} onClick={() => move(i, i - 1)} aria-label={`Move image ${i + 1} earlier`}><ArrowLeft /></Button>
                    <Button type="button" variant="ghost" size="icon" disabled={busy || i === images.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move image ${i + 1} later`}><ArrowRight /></Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="ml-auto hover:text-danger"
                      disabled={busy}
                      onClick={() => remove(image)}
                      aria-label={`Delete image ${i + 1}`}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
