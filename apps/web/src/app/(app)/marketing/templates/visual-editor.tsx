"use client";

import { AlignCenter, AlignLeft, Bold, ImageIcon, Italic, Link2, List, ListOrdered, MousePointerClick, RemoveFormatting, Underline } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { cn } from "@/lib/utils";

/**
 * Writing an email like in a word processor. The email is edited in a frame of its own, so it looks like an email and
 * not like the back office. The frame's policy forbids scripts: the HTML may be someone else's.
 */

export interface VisualEditorHandle {
  insertText: (text: string) => void;
  insertImage: (image: { id: string; alt: string }) => void;
}

// ---------- Between the saved HTML and what is on screen ----------

const thumb = (id: string) => `/api/content/media/${id}/thumb`;
const MARK = /\{\{[#/]\s*\w+\s*\}\}/g;
/** After one of these, text isn't allowed until the next cell. */
const IN_TABLE = /<(table|thead|tbody|tfoot|tr|\/tr|\/td|\/th|\/thead|\/tbody|\/tfoot|colgroup|\/colgroup|col)\b[^>]*>[^<]*$/i;

/** A {{#field}} between table rows would be moved out of the table by the browser, so there it becomes a comment. */
const hideMarks = (html: string) => html.replace(MARK, (mark, at: number) => (IN_TABLE.test(html.slice(0, at)) ? `<!--${mark}-->` : mark));
const showMarks = (html: string) => html.replace(/<!--(\{\{[#/]\s*\w+\s*\}\})-->/g, "$1");

function toScreen(html: string): Node[] {
  // Parsed apart from any page first: nothing in it runs or loads.
  const { body } = new DOMParser().parseFromString(`<!doctype html><body>${hideMarks(html)}`, "text/html");
  // These never reach a customer, the server removes them too.
  body.querySelectorAll("script, iframe, object, embed, meta, base, link, form").forEach((el) => el.remove());
  for (const img of body.querySelectorAll("img")) {
    const id = /^media:([\w-]+)$/.exec(img.getAttribute("src") ?? "")?.[1];
    if (id) {
      img.dataset.media = id;
      img.setAttribute("src", thumb(id));
    }
  }
  return [...body.childNodes];
}

const BLOCK = "p, ul, ol, table, h1, h2, h3, h4, div, blockquote, hr";

/** Browsers put a new list inside the paragraph it came from. That isn't valid, and some email apps show gaps around it. */
function liftBlocks(root: HTMLElement) {
  for (const p of root.querySelectorAll("p")) {
    if (![...p.children].some((el) => el.matches(BLOCK))) continue;
    const parts: Node[] = [];
    let text: HTMLElement | null = null;
    for (const node of [...p.childNodes]) {
      if (node instanceof Element && node.matches(BLOCK)) {
        text = null;
        parts.push(node);
      } else if (text) text.append(node);
      else if (node.nodeType === Node.ELEMENT_NODE || node.textContent?.trim()) {
        text = p.cloneNode(false) as HTMLElement;
        text.append(node);
        parts.push(text);
      }
    }
    p.replaceWith(...parts);
  }
}

function fromScreen(body: HTMLElement): string {
  // In a document of this page, so its elements are of the kinds this code knows.
  const copy = document.implementation.createHTMLDocument("").importNode(body, true);
  liftBlocks(copy);
  for (const img of copy.querySelectorAll<HTMLImageElement>("img[data-media]")) {
    img.setAttribute("src", `media:${img.dataset.media}`);
    img.removeAttribute("data-media");
  }
  if (!copy.textContent?.trim() && !copy.querySelector("img, hr, table")) return "";
  return showMarks(copy.innerHTML);
}

/** Pasted from Word or a website: keep the structure, not the looks. */
const KEEP = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "A", "UL", "OL", "LI", "H1", "H2", "H3"]);
const DROP = new Set(["SCRIPT", "STYLE", "TITLE", "META", "LINK", "HEAD", "TEMPLATE", "SVG"]);
function cleanPaste(html: string): string {
  const out = document.implementation.createHTMLDocument("");
  const copy = (from: Node, to: HTMLElement) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) to.append(node.textContent ?? "");
      if (!(node instanceof Element) && node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const name = el.tagName.toUpperCase();
      if (DROP.has(name)) continue;
      const href = name === "A" ? el.getAttribute("href") ?? "" : "";
      if (!KEEP.has(name) || (name === "A" && !/^(https?:|mailto:|tel:)/i.test(href))) {
        copy(el, to);
        continue;
      }
      const kept = out.createElement(name);
      if (href) kept.setAttribute("href", href);
      const style = STYLES[name.toLowerCase()];
      if (style) kept.setAttribute("style", style);
      to.append(kept);
      copy(el, kept);
    }
  };
  copy(new DOMParser().parseFromString(html, "text/html").body, out.body);
  return out.body.innerHTML;
}

// ---------- Looks ----------

/** In each element, because many email apps ignore style sheets. The same as in the emails that come with the back office. */
const STYLES: Record<string, string> = {
  p: "margin:0 0 16px;",
  h1: "margin:0 0 16px;font-size:22px;line-height:1.3;color:#16202a;",
  h2: "margin:0 0 12px;font-size:18px;line-height:1.3;color:#16202a;",
};
const BUTTON = "display:inline-block;padding:12px 22px;background-color:#1d6b57;color:#ffffff;font-weight:bold;text-decoration:none;border-radius:6px;";
const BLOCKS = [{ value: "p", label: "Text" }, { value: "h1", label: "Heading" }, { value: "h2", label: "Small heading" }];

const frame = () => `<!doctype html><html lang="en"><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${window.location.origin} https: http: data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<style>html{height:100%}body{box-sizing:border-box;min-height:100%;margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#2a3642;outline:none;overflow-wrap:anywhere}a{cursor:text}</style>
</head><body></body></html>`;

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** "shop.com" → "https://shop.com". Null = not something an email can link to. */
function toHref(typed: string): string | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^(https?:\/\/|mailto:|tel:)./i.test(text)) return text;
  if (/^[^@/:]+@[^@/:]+\.\w+$/.test(text)) return `mailto:${text}`;
  return /^[\w-]+(\.[\w-]+)+([/?#:].*)?$/.test(text) ? `https://${text}` : null;
}

interface State { block: string; bold: boolean; italic: boolean; underline: boolean; bullets: boolean; numbers: boolean; center: boolean; link: boolean }
const PLAIN: State = { block: "p", bold: false, italic: false, underline: false, bullets: false, numbers: false, center: false, link: false };

export function VisualEditor({ value, onChange, disabled, onPickImage, ref }: {
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
  /** Left out = no button for images. */
  onPickImage?: () => void;
  ref?: React.Ref<VisualEditorHandle>;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [srcDoc, setSrcDoc] = useState<string>();
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>(PLAIN);
  const [linking, setLinking] = useState<{ kind: "link" | "button"; href: string; text: string; needsText: boolean } | null>(null);
  /** What this editor last reported, to tell its own changes from others. */
  const reported = useRef<string | null>(null);
  const range = useRef<Range | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  // Not on the server: it needs the address of this site.
  useEffect(() => setSrcDoc(frame()), []);

  const doc = () => iframe.current?.contentDocument ?? null;

  function report() {
    const body = doc()?.body;
    if (!body) return;
    const html = fromScreen(body);
    reported.current = html;
    // At once: when typing fast, an older text would otherwise come back as `value` and replace the newer one.
    flushSync(() => change.current(html));
  }

  /** The element around the cursor that matches, inside the email. */
  function around(selector: string): HTMLElement | null {
    const node = doc()?.getSelection()?.anchorNode;
    const el = node && (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement);
    return el?.closest<HTMLElement>(selector) ?? null;
  }

  function look() {
    const d = doc();
    if (!d) return;
    const selection = d.getSelection();
    if (selection?.rangeCount) range.current = selection.getRangeAt(0).cloneRange();
    const on = (command: string) => d.queryCommandState(command);
    setState({
      block: around("h1, h2")?.tagName.toLowerCase() ?? "p",
      bold: on("bold"), italic: on("italic"), underline: on("underline"),
      bullets: on("insertUnorderedList"), numbers: on("insertOrderedList"), center: on("justifyCenter"), link: Boolean(around("a")),
    });
  }

  function setUp() {
    const d = doc();
    if (!d?.body) return;
    d.execCommand("defaultParagraphSeparator", false, "p");
    d.addEventListener("selectionchange", look);
    d.addEventListener("input", (e) => {
      // A new paragraph after a heading has no looks of its own yet.
      if ((e as InputEvent).inputType === "insertParagraph") {
        const p = around("p");
        if (p && !p.hasAttribute("style")) p.setAttribute("style", STYLES.p!);
      }
      report();
    });
    d.addEventListener("paste", (e) => {
      e.preventDefault();
      const html = e.clipboardData?.getData("text/html");
      const text = e.clipboardData?.getData("text/plain");
      if (html) d.execCommand("insertHTML", false, cleanPaste(html));
      else if (text) d.execCommand("insertText", false, text);
    });
    // A dropped file would open in the frame, and dragged text brings its looks along.
    for (const type of ["dragover", "drop"]) d.addEventListener(type, (e) => e.preventDefault());
    setReady(true);
  }

  // Show the text, also when it changes outside: another version, undo, or the HTML view.
  useEffect(() => {
    const body = doc()?.body;
    if (!ready || !body || value === reported.current) return;
    body.replaceChildren(...toScreen(value).map((n) => body.ownerDocument.importNode(n, true)));
    reported.current = value;
    range.current = null;
  }, [value, ready]);

  useEffect(() => {
    const body = doc()?.body;
    if (!ready || !body) return;
    body.contentEditable = disabled ? "false" : "true";
    body.setAttribute("role", "textbox");
    body.setAttribute("aria-multiline", "true");
    body.setAttribute("aria-label", "Email text");
  }, [ready, disabled]);

  /** Back to where the cursor was, or to the end. */
  function focus() {
    const d = doc();
    if (!d) return null;
    const last = range.current;
    iframe.current?.contentWindow?.focus();
    d.body.focus();
    const selection = d.getSelection();
    if (last && d.body.contains(last.startContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(last);
    } else {
      selection?.selectAllChildren(d.body.lastElementChild ?? d.body);
      selection?.collapseToEnd();
    }
    return d;
  }

  function run(command: string, argument?: string, withCss = false) {
    const d = focus();
    if (!d) return;
    d.execCommand("styleWithCSS", false, String(withCss));
    d.execCommand(command, false, argument);
    report();
    look();
  }

  function setBlock(name: string) {
    run("formatBlock", `<${name}>`);
    const { body } = doc() ?? {};
    const selection = doc()?.getSelection();
    if (!body || !selection) return;
    for (const el of body.querySelectorAll<HTMLElement>(name)) {
      if (!selection.containsNode(el, true)) continue;
      // Keep the alignment, replace the rest.
      const align = el.style.textAlign;
      el.setAttribute("style", STYLES[name]!);
      if (align) el.style.textAlign = align;
    }
    report();
  }

  useImperativeHandle(ref, () => ({
    insertText: (text) => run("insertText", text),
    insertImage: ({ id, alt }) => run("insertHTML", `<img src="${thumb(id)}" data-media="${id}" alt="${escapeHtml(alt.replace(/[{}]/g, ""))}" width="400" style="max-width:100%;height:auto;">`),
  }));

  function askLink(kind: "link" | "button") {
    look();
    const link = around("a");
    const selected = doc()?.getSelection()?.toString() ?? "";
    setLinking({ kind, href: kind === "link" ? link?.getAttribute("href") ?? "" : "", text: kind === "button" ? selected : "", needsText: kind === "button" || (!selected && !link) });
  }

  function link(href: string, text: string) {
    const kind = linking?.kind;
    setLinking(null);
    // After the dialog has closed and given the focus back.
    setTimeout(() => {
      if (!focus()) return;
      const existing = kind === "link" ? around("a") : null;
      if (existing) {
        existing.setAttribute("href", href);
        report();
      } else if (kind === "button") run("insertHTML", `<a href="${escapeHtml(href)}" style="${BUTTON}">${escapeHtml(text)}</a>&nbsp;`);
      else if (text) run("insertHTML", `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`);
      else run("createLink", href);
    });
  }

  function unlink() {
    setLinking(null);
    setTimeout(() => {
      focus();
      const a = around("a");
      a?.replaceWith(...a.childNodes);
      report();
      look();
    });
  }

  const tool = (label: string, Icon: typeof Bold, onClick: () => void, on?: boolean) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      // Otherwise the text loses the selection the button is about.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("grid size-8 shrink-0 place-items-center rounded text-ink-soft hover:bg-line-soft hover:text-ink [&_svg]:size-4", on && "bg-primary-tint text-primary-strong")}
    >
      <Icon aria-hidden />
    </button>
  );
  /** The browser's "change" comes once, when the colour is chosen. React's onChange comes at every move, and would close the picker. */
  const colour = (el: HTMLInputElement | null) => { if (el) el.onchange = () => run("foreColor", el.value, true); };
  const gap = <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />;

  return (
    <div className="overflow-hidden rounded-control border border-line-strong bg-white shadow-control focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/20">
      {!disabled && (
        <div role="toolbar" aria-label="Text style" className="flex flex-wrap items-center gap-0.5 border-b border-line bg-canvas px-1.5 py-1">
          <Select aria-label="Kind of text" value={state.block} onChange={(e) => setBlock(e.target.value)} className="mr-1 h-8 w-[136px]">
            {BLOCKS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </Select>
          {tool("Bold", Bold, () => run("bold"), state.bold)}
          {tool("Italic", Italic, () => run("italic"), state.italic)}
          {tool("Underline", Underline, () => run("underline"), state.underline)}
          <input ref={colour} type="color" defaultValue="#2a3642" title="Text colour" aria-label="Text colour" className="mx-1 size-6 shrink-0 cursor-pointer rounded border border-line-strong bg-white p-0.5" />
          {gap}
          {tool("Align left", AlignLeft, () => run("justifyLeft", undefined, true), !state.center)}
          {tool("Centre", AlignCenter, () => run("justifyCenter", undefined, true), state.center)}
          {tool("Bullet list", List, () => run("insertUnorderedList"), state.bullets)}
          {tool("Numbered list", ListOrdered, () => run("insertOrderedList"), state.numbers)}
          {gap}
          {tool("Link", Link2, () => askLink("link"), state.link)}
          {tool("Add a button", MousePointerClick, () => askLink("button"))}
          {onPickImage && tool("Insert image", ImageIcon, onPickImage)}
          {gap}
          {tool("Clear formatting", RemoveFormatting, () => run("removeFormat"))}
        </div>
      )}
      {srcDoc && <iframe ref={iframe} id="html" srcDoc={srcDoc} onLoad={setUp} title="Email text" className="block h-[460px] w-full bg-white" />}
      {linking && <LinkDialog {...linking} canRemove={linking.kind === "link" && Boolean(linking.href)} onClose={() => setLinking(null)} onRemove={unlink} onSave={link} />}
    </div>
  );
}

/** Also used by the editor for pages and posts, which can link to more than an email can. */
export function LinkDialog({ kind, href, text, needsText, canRemove, toHref: parse = toHref, hint, help = "Enter a web or email address, for example https://example.com.", onSave, onRemove, onClose }: {
  kind: "link" | "button"; href: string; text: string; needsText: boolean; canRemove: boolean;
  /** Null = not an address it can link to; `help` then says what is. */
  toHref?: (typed: string) => string | null; hint?: string; help?: string;
  onSave: (href: string, text: string) => void; onRemove: () => void; onClose: () => void;
}) {
  const [address, setAddress] = useState(href);
  const [label, setLabel] = useState(text);
  const [error, setError] = useState<string | null>(null);

  function save(e: React.FormEvent) {
    e.preventDefault();
    const valid = parse(address);
    if (!valid) return setError(help);
    onSave(valid, needsText ? label.trim() : "");
  }

  return (
    <Dialog
      title={kind === "button" ? (href ? "Change button link" : "Add a button") : href ? "Change link" : "Add a link"}
      onClose={onClose}
      footer={
        <>
          {canRemove && <Button type="button" variant="danger" className="mr-auto" onClick={onRemove}>Remove link</Button>}
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="link-form" disabled={!address.trim() || (needsText && !label.trim())}>{href ? "Save link" : "Add"}</Button>
        </>
      }
    >
      <form id="link-form" onSubmit={save} noValidate className="space-y-4">
        {needsText && <Field label="Text" htmlFor="link-text" required><Input id="link-text" value={label} maxLength={200} autoComplete="off" onChange={(e) => setLabel(e.target.value)} /></Field>}
        <Field label="Goes to" htmlFor="link-address" required hint={hint} error={error}><Input id="link-address" value={address} maxLength={2000} autoComplete="off" placeholder="https://" onChange={(e) => { setAddress(e.target.value); setError(null); }} /></Field>
      </form>
    </Dialog>
  );
}
