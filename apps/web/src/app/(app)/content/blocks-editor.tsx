"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import type { Block, BlockType } from "@/lib/content";
import { ImageChoice } from "./media-picker";

/** A block while it is being edited. The key keeps each block's fields in place when blocks move. */
export interface BlockDraft { key: string; block: Block }

let nextKey = 0;
export const toDraft = (block: Block): BlockDraft => ({ key: `block-${++nextKey}`, block });

/** Lists are edited one item per line; empty lines are dropped on save. */
export const fromDraft = ({ block }: BlockDraft): Block =>
  block.type === "list" ? { ...block, items: block.items.map((i) => i.trim()).filter(Boolean) } : block;

const LABELS: Record<BlockType, string> = { heading: "Heading", text: "Text", list: "List", question: "Question and answer", button: "Button", image: "Image" };
const NEW: Record<BlockType, Block> = {
  heading: { type: "heading", text: "" },
  text: { type: "text", text: "" },
  list: { type: "list", items: [] },
  question: { type: "question", question: "", answer: "" },
  button: { type: "button", label: "", link: "" },
  image: { type: "image", mediaId: "", caption: "" },
};
const MAX_BLOCKS = 100;

export function BlocksEditor({ blocks, onChange, canEdit }: { blocks: BlockDraft[]; onChange: (blocks: BlockDraft[]) => void; canEdit: boolean }) {
  function move(from: number, to: number) {
    const next = [...blocks];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  }

  function add(type: BlockType) {
    const draft = toDraft(NEW[type]);
    onChange([...blocks, draft]);
    // Once it is on screen, start typing straight away.
    requestAnimationFrame(() => document.getElementById(draft.key)?.focus());
  }

  return (
    <Panel>
      <PanelHeader title="Content" description="Built from blocks, shown from top to bottom." />
      {blocks.length === 0 && <p className="px-5 py-5 text-sm text-muted">{canEdit ? "Nothing here yet. Add the first block below." : "It is empty."}</p>}
      <ol>
        {blocks.map(({ key, block }, i) => {
          const name = `block ${i + 1}, ${LABELS[block.type].toLowerCase()}`;
          return (
            <li key={key} className="border-b border-line-soft px-5 py-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-muted">{i + 1}. {LABELS[block.type]}</span>
                {canEdit && (
                  <span className="flex">
                    <Button type="button" variant="ghost" size="icon" className="size-8" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${name} up`}><ArrowUp /></Button>
                    <Button type="button" variant="ghost" size="icon" className="size-8" disabled={i === blocks.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${name} down`}><ArrowDown /></Button>
                    <Button type="button" variant="ghost" size="icon" className="size-8 hover:text-danger" onClick={() => onChange(blocks.filter((b) => b.key !== key))} aria-label={`Remove ${name}`}><Trash2 /></Button>
                  </span>
                )}
              </div>
              <fieldset disabled={!canEdit}>
                <legend className="sr-only">{name}</legend>
                <BlockFields id={key} block={block} onChange={(next) => onChange(blocks.map((b) => (b.key === key ? { key, block: next } : b)))} />
              </fieldset>
            </li>
          );
        })}
      </ol>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <span className="mr-1 text-sm font-semibold">Add</span>
          {(Object.keys(LABELS) as BlockType[]).map((type) => (
            <Button key={type} type="button" variant="secondary" size="sm" disabled={blocks.length >= MAX_BLOCKS} onClick={() => add(type)}><Plus aria-hidden />{LABELS[type]}</Button>
          ))}
        </div>
      )}
    </Panel>
  );
}

function BlockFields({ id, block, onChange }: { id: string; block: Block; onChange: (block: Block) => void }) {
  switch (block.type) {
    case "heading":
      return <Input id={id} aria-label="Heading" className="font-semibold" maxLength={200} value={block.text} onChange={(e) => onChange({ ...block, text: e.target.value })} />;
    case "text":
      return (
        <Field label="Text" htmlFor={id} hint="Leave an empty line between paragraphs.">
          <Textarea id={id} rows={5} maxLength={10000} value={block.text} onChange={(e) => onChange({ ...block, text: e.target.value })} />
        </Field>
      );
    case "list":
      return (
        <Field label="Items" htmlFor={id} hint="One item per line.">
          <Textarea id={id} rows={4} value={block.items.join("\n")} onChange={(e) => onChange({ ...block, items: e.target.value ? e.target.value.split("\n") : [] })} />
        </Field>
      );
    case "question":
      return (
        <div className="space-y-3">
          <Field label="Question" htmlFor={id}><Input id={id} maxLength={300} value={block.question} onChange={(e) => onChange({ ...block, question: e.target.value })} /></Field>
          <Field label="Answer" htmlFor={`${id}-answer`}><Textarea id={`${id}-answer`} rows={3} maxLength={5000} value={block.answer} onChange={(e) => onChange({ ...block, answer: e.target.value })} /></Field>
        </div>
      );
    case "image":
      return (
        <div className="space-y-3">
          <ImageChoice id={id} mediaId={block.mediaId || null} onChange={(mediaId) => onChange({ ...block, mediaId: mediaId ?? "" })} />
          <Field label="Caption" htmlFor={`${id}-caption`} hint="Optional. Shown under the image."><Input id={`${id}-caption`} maxLength={300} value={block.caption} onChange={(e) => onChange({ ...block, caption: e.target.value })} /></Field>
        </div>
      );
    case "button":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Button text" htmlFor={id}><Input id={id} maxLength={60} placeholder="Contact us" value={block.label} onChange={(e) => onChange({ ...block, label: e.target.value })} /></Field>
          <Field label="Link" htmlFor={`${id}-link`} hint="Like /pages/contact or https://…"><Input id={`${id}-link`} maxLength={500} value={block.link} onChange={(e) => onChange({ ...block, link: e.target.value })} /></Field>
        </div>
      );
  }
}
