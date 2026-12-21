"use client";

import { ImageIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { formatPrice, imageUrl, type OptionsDraft, type ProductImage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

/** What customers get to see of the product, with the edits that aren't saved yet. The online store has its own design. */
export function ProductPreview({ form, images, currency, onClose }: {
  form: OptionsDraft & { title: string; description: string };
  images: ProductImage[];
  currency: string;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(0);
  const [chosen, setChosen] = useState(form.variants[0]!.optionValues);
  const variant = form.variants.find((v) => v.optionValues.every((value, i) => value === chosen[i]));
  const image = images[shown];
  const price = (text: string) => (text.trim() && !Number.isNaN(Number(text)) ? formatPrice(text, currency) : null);

  return (
    <Dialog
      size="lg"
      title="Preview"
      description="The content customers see, including changes you haven't saved. Your online store has its own design."
      onClose={onClose}
      footer={<Button type="button" data-autofocus onClick={onClose}>Close</Button>}
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <div className="grid aspect-square place-items-center overflow-hidden rounded-control bg-canvas">
            {image ? <img src={imageUrl(image.id)} alt={image.alt} className="size-full object-contain" /> : <ImageIcon className="size-8 text-faint" aria-label="No images yet" />}
          </div>
          {images.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {images.map((x, i) => (
                <button key={x.id} type="button" aria-label={`Show image ${i + 1}`} aria-pressed={i === shown} onClick={() => setShown(i)} className={cn("size-14 overflow-hidden rounded-control bg-canvas", i === shown && "shadow-focus")}>
                  <img src={imageUrl(x.id)} alt="" className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <div>
            <h3 className="break-words text-title">{form.title.trim() || "Untitled product"}</h3>
            {variant ? (
              <p className="mt-1 text-metric">
                {price(variant.price) ?? "No price yet"}
                {price(variant.compareAtPrice) && <s className="ml-2 text-sm font-normal text-muted">{price(variant.compareAtPrice)}</s>}
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted">This combination isn&apos;t sold.</p>
            )}
            {variant && Number(variant.stock) === 0 && <p className="mt-1 text-sm text-danger">Sold out</p>}
          </div>
          {form.options.map((o, i) => (
            <div key={i} role="group" aria-label={o.name}>
              <p className="mb-1.5 text-note font-medium">{o.name}</p>
              <div className="flex flex-wrap gap-1.5">
                {o.values.map((value) => (
                  <Button key={value} type="button" size="sm" variant={chosen[i] === value ? "primary" : "secondary"} aria-pressed={chosen[i] === value} onClick={() => setChosen(chosen.map((old, n) => (n === i ? value : old)))}>{value}</Button>
                ))}
              </div>
            </div>
          ))}
          <p className="whitespace-pre-wrap break-words text-sm">{form.description.trim() || <span className="text-muted">No description yet.</span>}</p>
        </div>
      </div>
    </Dialog>
  );
}
