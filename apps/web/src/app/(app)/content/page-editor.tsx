"use client";

import type { ContentPage, ContentStatus } from "@/lib/content";
import { ArticleEditor, ArticlePreview } from "./article";
import { ContentEditor } from "./content-editor";
import { SeoFields, SlugSection } from "./seo-fields";

interface Form {
  title: string;
  slug: string;
  body: string;
  status: ContentStatus;
  seoTitle: string;
  seoDescription: string;
}

const EMPTY: Form = { title: "", slug: "", body: "", status: "draft", seoTitle: "", seoDescription: "" };

const toForm = (p: ContentPage): Form => ({
  title: p.title,
  slug: p.slug,
  body: p.body,
  status: p.status,
  seoTitle: p.seoTitle ?? "",
  seoDescription: p.seoDescription ?? "",
});

const toBody = (f: Form) => ({ ...f, slug: f.slug.trim() });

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
      preview={(form) => <ArticlePreview form={form} />}
      rail={({ form, saved, change, canEdit }) => (
        <SlugSection slug={form.slug} live={saved?.status === "live" ? saved.slug : null} isNew={!id} folder="/pages/" onChange={(slug) => change({ slug })} canEdit={canEdit} />
      )}
    >
      {({ form, change, canEdit }) => (
        <>
          <ArticleEditor form={form} onChange={change} canEdit={canEdit} isNew={!id} placeholder="Page title" />
          <SeoFields form={form} onChange={change} canEdit={canEdit} folder="/pages/" titleHelp="Leave the title empty to use the page title." />
        </>
      )}
    </ContentEditor>
  );
}
