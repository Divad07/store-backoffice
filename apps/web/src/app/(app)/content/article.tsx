"use client";

import { Textarea } from "@/components/ui/form";
import { Panel } from "@/components/ui/panel";
import { mediaUrl } from "@/lib/content";
import { cn } from "@/lib/utils";
import { TextEditor } from "./text-editor";

interface Article { title: string; body: string; summary?: string }

/** Fields that look like the text they hold. */
const plainField = "border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 disabled:bg-transparent disabled:text-ink";
/** Grows with its text where the browser can; elsewhere `rows` is the height. */
const growing = "resize-none [field-sizing:content]";

/** The sheet a page or post is written on. `summary` is only there for posts. */
export function ArticleEditor({ form, onChange, canEdit, isNew, placeholder }: { form: Article; onChange: (patch: { title?: string; summary?: string; body?: string }) => void; canEdit: boolean; isNew: boolean; placeholder: string }) {
  return (
    <Panel className="p-5">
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
      <div className="mt-4">
        <h2 className="sr-only">Content</h2>
        {canEdit || form.body ? <TextEditor value={form.body} onChange={canEdit ? (body) => onChange({ body }) : undefined} /> : <p className="py-4 text-sm text-muted">It is empty.</p>}
      </div>
    </Panel>
  );
}

/** What has been written so far, without the fields. The store's own design decides the fonts and colours. */
export function ArticlePreview({ form, coverId, meta }: { form: Article; coverId?: string | null; meta?: string }) {
  return (
    <Panel className="p-5">
      <article aria-label="Preview" className="break-words">
        {meta && <p className="mb-1 text-note text-muted">{meta}</p>}
        <h2 className="text-[28px] font-semibold leading-9 tracking-[-0.02em]">{form.title.trim() || "Untitled"}</h2>
        {form.summary?.trim() && <p className="mt-2 text-base leading-7 text-muted">{form.summary}</p>}
        {coverId && <img src={mediaUrl(coverId)} alt="" className="mt-5 max-h-96 w-full rounded-control bg-canvas object-cover" />}
        <div className="mt-6">{form.body ? <TextEditor value={form.body} /> : <p className="text-sm text-muted">No content yet.</p>}</div>
      </article>
      <p className="mt-8 border-t border-line-soft pt-3 text-note text-muted">This shows the content and its order. Your store&apos;s design decides the fonts and colours.</p>
    </Panel>
  );
}
