"use client";

import { Textarea } from "@/components/ui/form";
import { Panel } from "@/components/ui/panel";
import { mediaUrl, type Block } from "@/lib/content";
import { cn } from "@/lib/utils";
import { BlocksEditor, fromDraft, growing, plainField, type BlockDraft } from "./blocks-editor";

interface Article { title: string; blocks: BlockDraft[]; summary?: string }

/** The sheet a page or post is written on. `summary` is only there for posts. */
export function ArticleEditor({ form, onChange, canEdit, isNew, placeholder }: { form: Article; onChange: (patch: { title?: string; summary?: string; blocks?: BlockDraft[] }) => void; canEdit: boolean; isNew: boolean; placeholder: string }) {
  return (
    <Panel className="px-5 py-6 sm:px-10 sm:py-8">
      <div className="mx-auto max-w-[68ch]">
        <Textarea
          id="title"
          aria-label="Title"
          aria-required
          rows={1}
          maxLength={200}
          placeholder={placeholder}
          autoFocus={isNew}
          disabled={!canEdit}
          value={form.title}
          // A title is one line: Enter would put a line break in it.
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
          onChange={(e) => onChange({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
          className={cn(plainField, growing, "py-0 text-[28px] font-semibold leading-9 tracking-[-0.02em]")}
        />
        {form.summary !== undefined && (
          <Textarea
            id="summary"
            aria-label="Summary"
            rows={2}
            maxLength={500}
            placeholder="Summary: one or two sentences, shown in the list of posts"
            disabled={!canEdit}
            value={form.summary}
            onChange={(e) => onChange({ summary: e.target.value })}
            className={cn(plainField, growing, "mt-2 py-0 text-base leading-7 text-muted disabled:text-muted")}
          />
        )}
        <div className="mt-4 border-t border-line-soft pt-3"><BlocksEditor blocks={form.blocks} onChange={(blocks) => onChange({ blocks })} canEdit={canEdit} /></div>
      </div>
    </Panel>
  );
}

/** What has been written so far, without the fields. The store's own design decides the fonts and colours. */
export function ArticlePreview({ form, coverId, meta }: { form: Article; coverId?: string | null; meta?: string }) {
  return (
    <Panel className="px-5 py-6 sm:px-10 sm:py-8">
      <article aria-label="Preview" className="mx-auto max-w-[68ch] break-words">
        {meta && <p className="mb-1 text-note text-muted">{meta}</p>}
        <h2 className="text-[28px] font-semibold leading-9 tracking-[-0.02em]">{form.title.trim() || "Untitled"}</h2>
        {form.summary?.trim() && <p className="mt-2 text-base leading-7 text-muted">{form.summary}</p>}
        {coverId && <img src={mediaUrl(coverId)} alt="" className="mt-5 max-h-96 w-full rounded-control bg-canvas object-cover" />}
        <div className="mt-6 space-y-5">{form.blocks.length ? form.blocks.map((b) => <BlockView key={b.key} block={fromDraft(b)} />) : <p className="text-sm text-muted">No content yet.</p>}</div>
      </article>
      <p className="mx-auto mt-8 max-w-[68ch] border-t border-line-soft pt-3 text-note text-muted">This shows the content and its order. Your store&apos;s design decides the fonts and colours.</p>
    </Panel>
  );
}

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim()).map((p, i) => <p key={i} className="whitespace-pre-line text-[15px] leading-7">{p}</p>);

function BlockView({ block: b }: { block: Block }) {
  switch (b.type) {
    case "heading":
      return <h3 className="pt-2 text-lg font-semibold">{b.text || <Missing>Empty heading</Missing>}</h3>;
    case "text":
      return <div className="space-y-4">{b.text.trim() ? paragraphs(b.text) : <Missing>Empty text</Missing>}</div>;
    case "list":
      return b.items.length ? <ul className="list-disc space-y-1 pl-5 text-[15px] leading-7">{b.items.map((item, i) => <li key={i}>{item}</li>)}</ul> : <Missing>Empty list</Missing>;
    case "question":
      return <div><p className="text-[15px] font-semibold leading-7">{b.question || <Missing>Empty question</Missing>}</p>{paragraphs(b.answer)}</div>;
    case "image":
      return b.mediaId ? <figure><img src={mediaUrl(b.mediaId)} alt="" className="max-h-[480px] max-w-full rounded-control" />{b.caption && <figcaption className="mt-2 text-note text-muted">{b.caption}</figcaption>}</figure> : <Missing>No image chosen</Missing>;
    case "button":
      return <p><span title={b.link} className="inline-flex h-10 items-center rounded-control bg-ink px-4 text-sm font-medium text-white">{b.label || "Button"}</span>{!b.link.trim() && <Missing> Without a link</Missing>}</p>;
  }
}

const Missing = ({ children }: { children: React.ReactNode }) => <span className="text-note text-warning">{children}</span>;
