"use client";

import { ArrowDown, ArrowUp, Heading, HelpCircle, ImageIcon, List, Plus, RectangleHorizontal, Trash2, Type, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import type { Block, BlockType } from "@/lib/content";
import { cn } from "@/lib/utils";
import { ImageChoice } from "./media-picker";

/** A block while it is being edited. The key keeps each block's fields in place when blocks move. */
export interface BlockDraft { key: string; block: Block }

let nextKey = 0;
export const toDraft = (block: Block): BlockDraft => ({ key: `block-${++nextKey}`, block });

/** Lists are edited one item per line; empty lines are dropped on save. */
export const fromDraft = ({ block }: BlockDraft): Block =>
  block.type === "list" ? { ...block, items: block.items.map((i) => i.trim()).filter(Boolean) } : block;

const TYPES: Record<BlockType, { label: string; icon: LucideIcon; empty: Block }> = {
  text: { label: "Text", icon: Type, empty: { type: "text", text: "" } },
  heading: { label: "Heading", icon: Heading, empty: { type: "heading", text: "" } },
  list: { label: "List", icon: List, empty: { type: "list", items: [] } },
  image: { label: "Image", icon: ImageIcon, empty: { type: "image", mediaId: "", caption: "" } },
  question: { label: "Question and answer", icon: HelpCircle, empty: { type: "question", question: "", answer: "" } },
  button: { label: "Button", icon: RectangleHorizontal, empty: { type: "button", label: "", link: "" } },
};
const ALL_TYPES = Object.keys(TYPES) as BlockType[];
const MAX_BLOCKS = 100;

/** Fields that look like the text they hold. The block around them shows the focus. */
export const plainField = "border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 disabled:bg-transparent disabled:text-ink";
/** Grows with its text where the browser can; elsewhere `rows` is the height. */
export const growing = "resize-none [field-sizing:content]";

export function BlocksEditor({ blocks, onChange, canEdit }: { blocks: BlockDraft[]; onChange: (blocks: BlockDraft[]) => void; canEdit: boolean }) {
  const full = blocks.length >= MAX_BLOCKS;

  function move(from: number, to: number) {
    const next = [...blocks];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  }

  function add(type: BlockType, at = blocks.length) {
    const draft = toDraft(TYPES[type].empty);
    onChange([...blocks.slice(0, at), draft, ...blocks.slice(at)]);
    // Once it is on screen (and a menu has given the focus back), start typing straight away.
    setTimeout(() => document.getElementById(draft.key)?.focus(), 50);
  }

  return (
    <div>
      <h2 className="sr-only">Content</h2>
      {blocks.length === 0 && <p className="py-4 text-sm text-muted">{canEdit ? "Nothing here yet. Add the first block below." : "It is empty."}</p>}
      <ol className="-mx-3 space-y-1">
        {blocks.map(({ key, block }, i) => {
          const { label } = TYPES[block.type];
          const name = `block ${i + 1}, ${label.toLowerCase()}`;
          return (
            <li key={key} className="group rounded-control border border-transparent px-3 pb-2 pt-1 focus-within:border-line-strong hover:border-line focus-within:hover:border-line-strong">
              <div className="flex h-8 items-center justify-between gap-3">
                <span className="text-xs text-muted">{label}</span>
                {canEdit && (
                  <span className="flex opacity-60 focus-within:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100">
                    <Menu trigger={<Button type="button" variant="ghost" size="icon" className="size-7" disabled={full} aria-label={`Add a block below ${name}`} title="Add a block below"><Plus aria-hidden /></Button>}>
                      {ALL_TYPES.map((type) => {
                        const Icon = TYPES[type].icon;
                        return <MenuItem key={type} onSelect={() => add(type, i + 1)}><Icon aria-hidden />{TYPES[type].label}</MenuItem>;
                      })}
                    </Menu>
                    <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${name} up`} title="Move up"><ArrowUp aria-hidden /></Button>
                    <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === blocks.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${name} down`} title="Move down"><ArrowDown aria-hidden /></Button>
                    <Button type="button" variant="ghost" size="icon" className="size-7 hover:text-danger" onClick={() => onChange(blocks.filter((b) => b.key !== key))} aria-label={`Remove ${name}`} title="Remove"><Trash2 aria-hidden /></Button>
                  </span>
                )}
              </div>
              <fieldset disabled={!canEdit} className="min-w-0">
                <legend className="sr-only">{name}</legend>
                <BlockFields id={key} block={block} onChange={(next) => onChange(blocks.map((b) => (b.key === key ? { key, block: next } : b)))} />
              </fieldset>
            </li>
          );
        })}
      </ol>
      {canEdit && (
        <div role="group" aria-label="Add a block" className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-4">
          <span className="mr-1 text-note text-muted">Add</span>
          {ALL_TYPES.map((type) => {
            const Icon = TYPES[type].icon;
            return <Button key={type} type="button" variant="secondary" size="sm" disabled={full} onClick={() => add(type)}><Icon aria-hidden />{TYPES[type].label}</Button>;
          })}
        </div>
      )}
    </div>
  );
}

function BlockFields({ id, block, onChange }: { id: string; block: Block; onChange: (block: Block) => void }) {
  switch (block.type) {
    case "heading":
      return <Input id={id} aria-label="Heading" placeholder="Heading" className={cn(plainField, "text-lg font-semibold")} maxLength={200} value={block.text} onChange={(e) => onChange({ ...block, text: e.target.value })} />;
    case "text":
      return <Textarea id={id} aria-label="Text" placeholder="Write something. Leave an empty line between paragraphs." rows={4} className={cn(plainField, growing, "py-0 text-[15px] leading-7")} maxLength={10000} value={block.text} onChange={(e) => onChange({ ...block, text: e.target.value })} />;
    case "list":
      return (
        <Textarea
          id={id}
          aria-label="List items, one per line"
          placeholder="One item per line"
          rows={4}
          className={cn(plainField, growing, "rounded-none border-l-2 border-line py-0 pl-4 text-[15px] leading-7 focus-visible:border-line")}
          value={block.items.join("\n")}
          onChange={(e) => onChange({ ...block, items: e.target.value ? e.target.value.split("\n") : [] })}
        />
      );
    case "question":
      return (
        <div>
          <Input id={id} aria-label="Question" placeholder="Question" className={cn(plainField, "text-[15px] font-semibold")} maxLength={300} value={block.question} onChange={(e) => onChange({ ...block, question: e.target.value })} />
          <Textarea aria-label="Answer" placeholder="Answer" rows={3} className={cn(plainField, growing, "py-0 text-[15px] leading-7")} maxLength={5000} value={block.answer} onChange={(e) => onChange({ ...block, answer: e.target.value })} />
        </div>
      );
    case "image":
      return (
        <div className="space-y-2">
          <ImageChoice id={id} mediaId={block.mediaId || null} onChange={(mediaId) => onChange({ ...block, mediaId: mediaId ?? "" })} />
          <Input aria-label="Caption" placeholder="Caption (optional)" className={cn(plainField, "text-note text-muted")} maxLength={300} value={block.caption} onChange={(e) => onChange({ ...block, caption: e.target.value })} />
        </div>
      );
    case "button":
      return (
        <div className="grid gap-3 pb-1 sm:grid-cols-2">
          <Field label="Button text" htmlFor={id}><Input id={id} maxLength={60} placeholder="Contact us" value={block.label} onChange={(e) => onChange({ ...block, label: e.target.value })} /></Field>
          <Field label="Link" htmlFor={`${id}-link`} hint="Like /pages/contact or https://…"><Input id={`${id}-link`} maxLength={500} value={block.link} onChange={(e) => onChange({ ...block, link: e.target.value })} /></Field>
        </div>
      );
  }
}
