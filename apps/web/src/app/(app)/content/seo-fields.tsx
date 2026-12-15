import { Field, Input, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";

interface Seo { seoTitle: string; seoDescription: string }

export function SeoFields({ form, onChange, canEdit, titleHelp }: { form: Seo & { title: string }; onChange: (patch: Partial<Seo>) => void; canEdit: boolean; titleHelp: string }) {
  return (
    <Panel>
      <PanelHeader title="Search engines" description={`How it looks in Google. ${titleHelp}`} />
      <fieldset disabled={!canEdit} className="space-y-4 p-5">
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
