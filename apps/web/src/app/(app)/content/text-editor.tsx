"use client";

import { Node as TiptapNode, createDocument, type Editor } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, ImageIcon, Italic, Link2, List, ListOrdered, Minus, MousePointerClick, Quote, Redo2, Strikethrough, Underline, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Select } from "@/components/ui/form";
import { isLink, mediaUrl, toLink } from "@/lib/content";
import { cn } from "@/lib/utils";
import { LinkDialog } from "../marketing/templates/visual-editor";
import { MediaPicker } from "./media-picker";

/**
 * Writing a page or post like in a word processor. The text is kept as HTML with structure but no styles; the API
 * (src/content/content.ts) removes anything this editor doesn't make, so a new kind of text has to be added there too.
 */

/** Enter in a caption or button goes on with normal text below it. */
function continueBelow(editor: Editor, name: string) {
  const { $from } = editor.state.selection;
  if ($from.parent.type.name !== name) return false;
  const below = $from.after();
  return editor.chain().insertContentAt(below, { type: "paragraph" }).setTextSelection(below + 1).run();
}

/** The cursor is in an empty caption or button. */
function inEmpty(editor: Editor, name: string) {
  const { empty, $from } = editor.state.selection;
  return empty && $from.parent.type.name === name && $from.parent.content.size === 0;
}

/** An image from the media library, with its caption as the text inside. Saved as media:<id>. */
const Figure = TiptapNode.create({
  name: "figure",
  group: "block",
  content: "text*",
  marks: "",
  isolating: true,
  addAttributes: () => ({ mediaId: { default: "", rendered: false } }),
  parseHTML: () => [
    {
      tag: "figure",
      getAttrs: (el) => {
        const mediaId = /^media:([\w-]+)$/.exec(el.querySelector("img")?.getAttribute("src") ?? "")?.[1];
        return mediaId ? { mediaId } : false;
      },
      contentElement: (el) => (el as HTMLElement).querySelector("figcaption") ?? document.createElement("figcaption"),
    },
  ],
  renderHTML: ({ node }) => ["figure", ["img", { src: `media:${node.attrs.mediaId}` }], ["figcaption", 0]],
  addNodeView: () => ({ node, editor, getPos }) => {
    const dom = document.createElement("figure");
    const img = document.createElement("img");
    const contentDOM = document.createElement("figcaption");
    img.src = mediaUrl(node.attrs.mediaId);
    img.alt = "";
    img.draggable = false;
    img.contentEditable = "false";
    // Selected as a whole, so Delete removes it and the image button replaces it.
    img.addEventListener("click", () => {
      const at = getPos();
      if (editor.isEditable && at !== undefined) editor.chain().focus().setNodeSelection(at).run();
    });
    dom.append(img, contentDOM);
    return { dom, contentDOM };
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => continueBelow(this.editor, this.name),
      Backspace: () => inEmpty(this.editor, this.name) && this.editor.commands.setNodeSelection(this.editor.state.selection.$from.before()),
    };
  },
});

/** A link that looks like a button, on a line of its own. */
const LinkButton = TiptapNode.create({
  name: "button",
  group: "block",
  content: "text*",
  marks: "",
  addAttributes: () => ({ href: { default: "" } }),
  parseHTML: () => [{ tag: "a.button", priority: 100, getAttrs: (el) => isLink(el.getAttribute("href") ?? "") && null }],
  renderHTML: ({ HTMLAttributes }) => ["a", { class: "button", ...HTMLAttributes }, 0],
  addKeyboardShortcuts() {
    return {
      Enter: () => continueBelow(this.editor, this.name),
      Backspace: () => inEmpty(this.editor, this.name) && this.editor.commands.setNode("paragraph"),
    };
  },
});

const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [2, 3] }, // the title is the first heading
    code: false,
    codeBlock: false,
    // It would change the text, and so ask to save, as soon as someone clicks in it.
    trailingNode: false,
    link: { openOnClick: false, defaultProtocol: "https", isAllowedUri: (url) => isLink(url), HTMLAttributes: { target: null, rel: null } },
  }),
  Figure,
  LinkButton,
  Placeholder.configure({ showOnlyCurrent: false, placeholder: ({ editor }) => (editor.isEmpty ? "Write something, or paste your text here" : "") }),
];

const KINDS = [{ value: "p", label: "Text" }, { value: "h2", label: "Heading" }, { value: "h3", label: "Subheading" }];

/** Without `onChange` it only shows the text. */
export function TextEditor({ value, onChange }: { value: string; onChange?: (html: string) => void }) {
  const [initial] = useState(value);
  /** What this editor last reported, to tell its own changes from others. */
  const reported = useRef(value);
  const editor = useEditor({
    extensions: EXTENSIONS,
    content: initial,
    editable: Boolean(onChange),
    immediatelyRender: false, // not on the server
    editorProps: {
      attributes: { class: "article-body", ...(onChange ? { role: "textbox", "aria-multiline": "true", "aria-label": "Content" } : {}) },
      // Links are for customers; here they would leave the page.
      handleDOMEvents: { click: (_, e) => { if ((e.target as Element).closest?.("a")) e.preventDefault(); return false; } },
      // Other sizes of heading, from Word or a website, become the nearest one there is here.
      transformPastedHTML: (html) => html.replace(/(<\/?)h1\b/gi, "$1h2").replace(/(<\/?)h[4-6]\b/gi, "$1h3"),
      // The browser would open a dropped file and leave the page.
      handleDrop: (_, e) => { if (!e.dataTransfer?.files.length) return false; e.preventDefault(); return true; },
    },
    onUpdate: ({ editor: e }) => {
      const html = e.isEmpty ? "" : e.getHTML();
      reported.current = html;
      // At once: when typing fast, an older text would otherwise come back as `value` and replace the newer one.
      flushSync(() => onChange?.(html));
    },
  });

  // Changed outside: saved, or changes discarded. The same text keeps the cursor and undo.
  useEffect(() => {
    if (!editor || value === reported.current) return;
    reported.current = value;
    if (!createDocument(value, editor.schema).eq(editor.state.doc)) editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  if (!onChange) return <EditorContent editor={editor} />;
  return (
    <div className="rounded-control border border-line-strong bg-surface shadow-control focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/20">
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} className="[&>.article-body]:px-4 [&>.article-body]:py-4" />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const [picking, setPicking] = useState(false);
  const [linking, setLinking] = useState<{ kind: "link" | "button"; href: string; text: string; needsText: boolean } | null>(null);
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      kind: e.isActive("heading", { level: 2 }) ? "h2" : e.isActive("heading", { level: 3 }) ? "h3" : "p",
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
      bullets: e.isActive("bulletList"), numbers: e.isActive("orderedList"), quote: e.isActive("blockquote"),
      link: e.isActive("link"), button: e.isActive("button"), image: e.isActive("figure"),
      undo: e.can().undo(), redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();

  function setKind(kind: string) {
    if (kind === "p") run().setParagraph().run();
    else run().setHeading({ level: kind === "h2" ? 2 : 3 }).run();
  }

  /** At the cursor, or below the image or button it is in. */
  function insertBlock(...content: object[]) {
    const { $from, from, to } = editor.state.selection;
    const at = ["figure", "button"].includes($from.parent.type.name) ? $from.after() : { from, to };
    run().insertContentAt(at, content).run();
  }

  function askLink(kind: "link" | "button") {
    const { from, to, empty } = editor.state.selection;
    const current = editor.isActive(kind);
    const selected = empty ? "" : editor.state.doc.textBetween(from, to, " ");
    setLinking({ kind, href: current ? editor.getAttributes(kind).href ?? "" : "", text: kind === "button" ? selected : "", needsText: !current && (kind === "button" || !selected) });
  }

  function saveLink(href: string, text: string) {
    const kind = linking?.kind;
    setLinking(null);
    // After the dialog has closed and given the focus back.
    setTimeout(() => {
      if (kind === "button") {
        if (text) insertBlock({ type: "button", attrs: { href }, content: [{ type: "text", text }] }, { type: "paragraph" });
        else run().updateAttributes("button", { href }).run();
      } else if (text) run().insertContent({ type: "text", text, marks: [{ type: "link", attrs: { href } }] }).run();
      else run().extendMarkRange("link").setLink({ href }).run();
    });
  }

  function removeLink() {
    setLinking(null);
    setTimeout(() => run().extendMarkRange("link").unsetLink().run());
  }

  const tool = (label: string, Icon: typeof Bold, onClick: () => void, pressed?: boolean, disabled?: boolean) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      // Otherwise the text loses the selection the button is about.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("grid size-7 shrink-0 place-items-center rounded text-ink-soft hover:bg-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4", pressed && "bg-primary-tint text-primary-strong")}
    >
      <Icon aria-hidden />
    </button>
  );
  const gap = <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />;
  // Captions and button texts are plain.
  const plain = on.image || on.button;

  return (
    <>
      {/* Stays in view under the top bar while a long text scrolls. */}
      <div role="toolbar" aria-label="Text style" className="sticky top-14 z-10 flex flex-wrap items-center gap-0.5 rounded-t-control border-b border-line bg-canvas px-1.5 py-1">
        <Select aria-label="Kind of text" value={on.kind} disabled={on.image} onChange={(e) => setKind(e.target.value)} className="mr-1 h-8 w-[118px]">
          {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </Select>
        {tool("Bold", Bold, () => run().toggleBold().run(), on.bold, plain)}
        {tool("Italic", Italic, () => run().toggleItalic().run(), on.italic, plain)}
        {tool("Underline", Underline, () => run().toggleUnderline().run(), on.underline, plain)}
        {tool("Strikethrough", Strikethrough, () => run().toggleStrike().run(), on.strike, plain)}
        {gap}
        {tool("Bullet list", List, () => run().toggleBulletList().run(), on.bullets, plain)}
        {tool("Numbered list", ListOrdered, () => run().toggleOrderedList().run(), on.numbers, plain)}
        {tool("Quote", Quote, () => run().toggleBlockquote().run(), on.quote, plain)}
        {gap}
        {tool("Link", Link2, () => askLink("link"), on.link, plain)}
        {tool(on.image ? "Change image" : "Insert image", ImageIcon, () => setPicking(true), on.image)}
        {tool(on.button ? "Change button link" : "Add a button", MousePointerClick, () => askLink("button"), on.button)}
        {tool("Dividing line", Minus, () => insertBlock({ type: "horizontalRule" }, { type: "paragraph" }))}
        {gap}
        {tool("Undo", Undo2, () => run().undo().run(), undefined, !on.undo)}
        {tool("Redo", Redo2, () => run().redo().run(), undefined, !on.redo)}
      </div>
      {linking && (
        <LinkDialog
          {...linking}
          toHref={toLink}
          hint="A page on your store, like /pages/contact, or a full address."
          help="Enter a page on your store that starts with /, or a web or email address."
          canRemove={linking.kind === "link" && Boolean(linking.href)}
          onClose={() => setLinking(null)}
          onRemove={removeLink}
          onSave={saveLink}
        />
      )}
      {picking && (
        <MediaPicker
          selectedId={on.image ? editor.getAttributes("figure").mediaId : null}
          onClose={() => setPicking(false)}
          onPick={({ id }) => {
            setPicking(false);
            setTimeout(() => (editor.isActive("figure") ? run().updateAttributes("figure", { mediaId: id }).run() : insertBlock({ type: "figure", attrs: { mediaId: id } }, { type: "paragraph" })));
          }}
        />
      )}
    </>
  );
}
