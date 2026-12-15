"use client";

import { Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/feedback";
import { Alert, Field, Input, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { bannerImageUrl, contentError, type Banner, type ContentStatus } from "@/lib/content";
import { ContentEditor } from "./content-editor";

interface Form {
  title: string;
  text: string;
  buttonLabel: string;
  buttonLink: string;
  imageAlt: string;
  status: ContentStatus;
}

const EMPTY: Form = { title: "", text: "", buttonLabel: "", buttonLink: "", imageAlt: "", status: "draft" };

const toForm = (b: Banner): Form => ({
  title: b.title,
  text: b.text,
  buttonLabel: b.buttonLabel ?? "",
  buttonLink: b.buttonLink ?? "",
  imageAlt: b.imageAlt,
  status: b.status,
});

const toBody = (f: Form) => f;

export function BannerEditor({ id }: { id: string | null }) {
  return (
    <ContentEditor<Banner, Form>
      id={id}
      noun="banner"
      empty={EMPTY}
      toForm={toForm}
      toBody={toBody}
      liveHint="Customers see it on the homepage."
      createdNotice="Banner created. Now add its image."
    >
      {({ form, saved, change, canEdit }) => (
        <>
          <Panel>
            <PanelHeader title="Details" />
            <fieldset disabled={!canEdit} className="space-y-4 p-5 pt-3">
              <Field label="Title" htmlFor="title" required>
                <Input id="title" value={form.title} onChange={(e) => change({ title: e.target.value })} maxLength={120} placeholder="Summer sale" autoFocus={!id} />
              </Field>
              <Field label="Text" htmlFor="text" optional hint="One or two short lines work best.">
                <Textarea id="text" rows={2} maxLength={500} value={form.text} onChange={(e) => change({ text: e.target.value })} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Button text" htmlFor="buttonLabel" optional>
                  <Input id="buttonLabel" value={form.buttonLabel} onChange={(e) => change({ buttonLabel: e.target.value })} maxLength={60} placeholder="Shop now" />
                </Field>
                <Field label="Button link" htmlFor="buttonLink" hint="Like /products/classic-tee or https://…">
                  <Input id="buttonLink" value={form.buttonLink} onChange={(e) => change({ buttonLink: e.target.value })} maxLength={500} />
                </Field>
              </div>
            </fieldset>
          </Panel>

          <BannerImage bannerId={saved?.id ?? null} initial={saved?.imageId ?? null} alt={form.imageAlt} onAlt={(imageAlt) => change({ imageAlt })} canEdit={canEdit} />
        </>
      )}
    </ContentEditor>
  );
}

const MAX_BYTES = 5 * 1024 * 1024;

/** The image itself is saved straight away; its description is saved with the banner. */
function BannerImage({ bannerId, initial, alt, onAlt, canEdit }: { bannerId: string | null; initial: string | null; alt: string; onAlt: (alt: string) => void; canEdit: boolean }) {
  const confirm = useConfirm();
  const [imageId, setImageId] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    try {
      setImageId(await action());
    } catch (err) {
      setError(contentError(err, "The image couldn't be changed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  function upload(file: File) {
    if (file.size > MAX_BYTES) return setError(`${file.name} is larger than 5 MB.`);
    void run(async () => {
      const saved = await api<{ imageId: string }>(`/content/banners/${bannerId}/image`, { method: "PUT", body: file, headers: { "Content-Type": file.type || "image/jpeg" } });
      return saved.imageId;
    });
  }

  async function remove() {
    if (!(await confirm({ title: "Delete this image?", text: "This can't be undone.", confirm: "Delete image", danger: true }))) return;
    void run(async () => {
      await api(`/content/banners/${bannerId}/image`, { method: "DELETE" });
      return null;
    });
  }

  return (
    <Panel>
      <PanelHeader
        title="Image"
        description={bannerId ? "A wide JPG, PNG or WebP, up to 5 MB. Image changes save straight away." : undefined}
        action={
          canEdit && bannerId && (
            <div className="flex shrink-0 gap-2">
              {imageId && <Button type="button" variant="ghost" size="icon" className="hover:text-danger" disabled={busy} onClick={remove} aria-label="Delete image"><Trash2 /></Button>}
              <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => picker.current?.click()}>
                {!busy && <Upload aria-hidden />}{imageId ? "Replace" : "Upload"}
              </Button>
            </div>
          )
        }
      />
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be chosen again
          if (file) upload(file);
        }}
      />
      <div className="space-y-4 p-5 pt-3">
        {error && <Alert tone="error">{error}</Alert>}
        {!bannerId && <p className="text-sm text-muted">Create the banner first, then add its image here.</p>}
        {bannerId && !imageId && <p className="text-sm text-muted">No image yet.</p>}
        {imageId && (
          <>
            <img src={bannerImageUrl(imageId)} alt={alt} className="max-h-80 w-full rounded-control border border-line bg-canvas object-contain" />
            <Field label="Image description" htmlFor="imageAlt" hint="Read out to people who can't see the image. Saved with the banner.">
              <Input id="imageAlt" value={alt} disabled={!canEdit} maxLength={250} onChange={(e) => onAlt(e.target.value)} />
            </Field>
          </>
        )}
      </div>
    </Panel>
  );
}
