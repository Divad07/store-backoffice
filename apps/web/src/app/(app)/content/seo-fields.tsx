import { SearchPreview } from "@/components/search-preview";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader, RailSection } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

interface Seo { seoTitle: string; seoDescription: string }

export function SeoFields({ form, onChange, canEdit, titleHelp, folder }: { form: Seo & { title: string; slug: string }; onChange: (patch: Partial<Seo>) => void; canEdit: boolean; titleHelp: string; folder: string }) {
  return (
    <Panel>
      <PanelHeader title="Search engines" description={`How it looks in Google. ${titleHelp}`} />
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4 p-4 pt-3">
        <SearchPreview title={form.seoTitle || form.title} description={form.seoDescription} path={`${folder}${form.slug.trim() || "…"}`} />
        <Field label="SEO title" htmlFor="seoTitle" hint={`${form.seoTitle.length} characters. Google shows about 60.`}>
          <Input id="seoTitle" value={form.seoTitle} onChange={(e) => onChange({ seoTitle: e.target.value })} maxLength={200} placeholder={form.title} />
        </Field>
        <Field label="SEO description" htmlFor="seoDescription" hint={`${form.seoDescription.length} characters. Google shows about 160.`}>
          <Textarea id="seoDescription" value={form.seoDescription} onChange={(e) => onChange({ seoDescription: e.target.value })} rows={3} maxLength={500} />
        </Field>
      </fieldset>
    </Panel>
  );
}

/** `live` is the address customers use now, when there is one. */
export function SlugSection({ slug, live, isNew, folder, onChange, canEdit }: { slug: string; live: string | null; isNew: boolean; folder: string; onChange: (slug: string) => void; canEdit: boolean }) {
  const breaks = live !== null && slug !== live;
  return (
    <RailSection title="Web address">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-muted">{folder}</span>
        <Input id="slug" aria-label="Web address" aria-describedby="slug-help" disabled={!canEdit} value={slug} onChange={(e) => onChange(e.target.value)} maxLength={100} />
      </div>
      <p id="slug-help" className={cn("mt-1.5 text-note", breaks ? "text-warning" : "text-muted")}>{breaks ? "Links to the old address will stop working." : isNew ? "Leave empty to make it from the title." : "The last part of the address."}</p>
    </RailSection>
  );
}
