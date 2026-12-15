"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { isScheduled, type BlogPost, type ContentStatus } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { BlocksEditor, fromDraft, toDraft, type BlockDraft } from "./blocks-editor";
import { ContentEditor } from "./content-editor";
import { ImageChoice } from "./media-picker";
import { SeoFields } from "./seo-fields";

interface Form {
  title: string;
  slug: string;
  summary: string;
  author: string;
  category: string;
  coverId: string | null;
  blocks: BlockDraft[];
  status: ContentStatus;
  /** ISO time, or null for "when it goes live". */
  publishedAt: string | null;
  seoTitle: string;
  seoDescription: string;
}

const EMPTY: Form = { title: "", slug: "", summary: "", author: "", category: "", coverId: null, blocks: [], status: "draft", publishedAt: null, seoTitle: "", seoDescription: "" };

const toForm = (p: BlogPost): Form => ({
  title: p.title,
  slug: p.slug,
  summary: p.summary,
  author: p.author,
  category: p.category ?? "",
  coverId: p.coverId,
  blocks: p.blocks.map(toDraft),
  status: p.status,
  publishedAt: p.publishedAt,
  seoTitle: p.seoTitle ?? "",
  seoDescription: p.seoDescription ?? "",
});

const toBody = (f: Form) => ({ ...f, slug: f.slug.trim(), blocks: f.blocks.map(fromDraft) });

/** An ISO time as the local "2026-12-15T09:30" a date field needs. */
function toLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function PostEditor({ id }: { id: string | null }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "content");
  const [categories, setCategories] = useState<string[]>([]);
  useEffect(() => {
    if (allowed) api<string[]>("/content/posts/categories").then(setCategories).catch(() => undefined);
  }, [allowed]);

  return (
    <ContentEditor<BlogPost, Form>
      id={id}
      noun="post"
      empty={{ ...EMPTY, author: me.user.name }}
      toForm={toForm}
      toBody={toBody}
      liveHint={(form) => (isScheduled(form) ? "Customers can read it from the publish date." : "Customers can read it on the blog.")}
      createdNotice="Post created."
      aside={({ form, change, canEdit }) => (
        <div className="mt-4">
          <Field label="Publish date" htmlFor="publishedAt" hint={`Your local time (${Intl.DateTimeFormat().resolvedOptions().timeZone}). Leave empty to use the moment it goes live; choose a later date to schedule it.`}>
            <Input
              id="publishedAt"
              type="datetime-local"
              max="9999-12-31T23:59"
              disabled={!canEdit}
              value={toLocal(form.publishedAt)}
              onChange={(e) => change({ publishedAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
            />
          </Field>
        </div>
      )}
    >
      {({ form, saved, change, canEdit }) => (
        <>
          <Panel>
            <PanelHeader title="Details" />
            <fieldset disabled={!canEdit} className="space-y-4 p-5">
              <Field label="Title" htmlFor="title">
                <Input id="title" value={form.title} onChange={(e) => change({ title: e.target.value })} maxLength={200} placeholder="How to care for linen" autoFocus={!id} />
              </Field>
              <Field label="Summary" htmlFor="summary" hint="One or two sentences, shown in the list of posts.">
                <Textarea id="summary" rows={2} maxLength={500} value={form.summary} onChange={(e) => change({ summary: e.target.value })} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Author" htmlFor="author"><Input id="author" maxLength={100} value={form.author} onChange={(e) => change({ author: e.target.value })} /></Field>
                <Field label="Category" htmlFor="category" hint="Choose one you've used, or type a new one.">
                  <Input id="category" list="categories" maxLength={60} placeholder="Articles" value={form.category} onChange={(e) => change({ category: e.target.value })} />
                  <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
                </Field>
              </div>
              <Field
                label="Web address"
                htmlFor="slug"
                hint={saved?.status === "live" && form.slug !== saved.slug ? "Links to the old address will stop working." : id ? "The last part of the post's address." : "Leave empty to make it from the title."}
              >
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-sm text-muted">/blog/</span>
                  <Input id="slug" value={form.slug} onChange={(e) => change({ slug: e.target.value })} maxLength={100} />
                </div>
              </Field>
            </fieldset>
          </Panel>

          <Panel>
            <PanelHeader title="Cover image" description="Shown at the top of the post and in the list of posts." />
            <fieldset disabled={!canEdit} className="p-5">
              <ImageChoice id="cover" mediaId={form.coverId} onChange={(coverId) => change({ coverId })} removable />
            </fieldset>
          </Panel>

          <BlocksEditor blocks={form.blocks} onChange={(blocks) => change({ blocks })} canEdit={canEdit} />
          <SeoFields form={form} onChange={change} canEdit={canEdit} titleHelp="Leave the title empty to use the post title." />
        </>
      )}
    </ContentEditor>
  );
}
