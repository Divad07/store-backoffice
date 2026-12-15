"use client";

import { Field, Input } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import type { ContentPage, ContentStatus } from "@/lib/content";
import { BlocksEditor, fromDraft, toDraft, type BlockDraft } from "./blocks-editor";
import { ContentEditor } from "./content-editor";
import { SeoFields } from "./seo-fields";

interface Form {
  title: string;
  slug: string;
  blocks: BlockDraft[];
  status: ContentStatus;
  seoTitle: string;
  seoDescription: string;
}

const EMPTY: Form = { title: "", slug: "", blocks: [], status: "draft", seoTitle: "", seoDescription: "" };

const toForm = (p: ContentPage): Form => ({
  title: p.title,
  slug: p.slug,
  blocks: p.blocks.map(toDraft),
  status: p.status,
  seoTitle: p.seoTitle ?? "",
  seoDescription: p.seoDescription ?? "",
});

const toBody = (f: Form) => ({ ...f, slug: f.slug.trim(), blocks: f.blocks.map(fromDraft) });

export function PageEditor({ id }: { id: string | null }) {
  return (
    <ContentEditor<ContentPage, Form>
      id={id}
      noun="page"
      empty={EMPTY}
      toForm={toForm}
      toBody={toBody}
      liveHint="Customers can read it on the store."
      createdNotice="Page created."
    >
      {({ form, saved, change, canEdit }) => (
        <>
          <Panel>
            <PanelHeader title="Details" />
            <fieldset disabled={!canEdit} className="space-y-4 p-5">
              <Field label="Title" htmlFor="title">
                <Input id="title" value={form.title} onChange={(e) => change({ title: e.target.value })} maxLength={200} placeholder="About us" autoFocus={!id} />
              </Field>
              <Field
                label="Web address"
                htmlFor="slug"
                hint={saved?.status === "live" && form.slug !== saved.slug ? "Links to the old address will stop working." : id ? "The last part of the page's address." : "Leave empty to make it from the title."}
              >
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-sm text-muted">/pages/</span>
                  <Input id="slug" value={form.slug} onChange={(e) => change({ slug: e.target.value })} maxLength={100} />
                </div>
              </Field>
            </fieldset>
          </Panel>

          <BlocksEditor blocks={form.blocks} onChange={(blocks) => change({ blocks })} canEdit={canEdit} />

          <SeoFields form={form} onChange={change} canEdit={canEdit} titleHelp="Leave the title empty to use the page title." />
        </>
      )}
    </ContentEditor>
  );
}
