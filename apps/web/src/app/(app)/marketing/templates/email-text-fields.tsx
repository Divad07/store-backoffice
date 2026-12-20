"use client";

import { ImageIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Textarea } from "@/components/ui/form";
import { Segmented } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import type { Preview, TemplateField, TemplateText } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { MediaPicker } from "../../content/media-picker";
import { VisualEditor, type VisualEditorHandle } from "./visual-editor";

const VIEWS = [{ value: "desktop", label: "Desktop" }, { value: "mobile", label: "Mobile" }, { value: "text", label: "Plain text" }] as const;
const MODES = [{ value: "visual", label: "Text" }, { value: "html", label: "HTML" }] as const;
const attribute = (text: string) => text.replace(/[&<>"{}]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The subject and text of an email, with the fields and images that can go in. For templates and campaigns.
 * The layout is a whole page with a place for the text, so it can only be edited as HTML.
 */
export function EmailTextFields({ text, fields, canEdit, isLayout = false, onChange }: {
  text: TemplateText;
  fields: TemplateField[];
  canEdit: boolean;
  isLayout?: boolean;
  onChange: (patch: Partial<TemplateText>) => void;
}) {
  const { me } = useSession();
  const [picking, setPicking] = useState(false);
  const [mode, setMode] = useState<(typeof MODES)[number]["value"]>(isLayout ? "html" : "visual");
  const code = useRef<HTMLTextAreaElement>(null);
  const visual = useRef<VisualEditorHandle>(null);
  const canPick = canEdit && canView(me.permissions, "content");

  /** Put text where the cursor is. execCommand keeps the browser's own undo working. */
  function insert(added: string) {
    if (mode === "visual") return visual.current?.insertText(added);
    const el = code.current;
    if (!el) return;
    el.focus();
    if (!document.execCommand("insertText", false, added)) {
      el.setRangeText(added, el.selectionStart, el.selectionEnd, "end");
      onChange({ html: el.value });
    }
  }

  return (
    <>
      <Panel>
        <PanelHeader title="Content" />
        <div className="space-y-4 p-4 pt-3">
          {!isLayout && (
            <Field label="Subject" htmlFor="subject" required>
              <Input id="subject" value={text.subject} maxLength={200} disabled={!canEdit} onChange={(e) => onChange({ subject: e.target.value })} />
            </Field>
          )}
          <Field
            label={mode === "visual" ? "Text" : "HTML"}
            htmlFor="html"
            action={
              <div className="flex flex-wrap items-center justify-end gap-2">
                {canPick && mode === "html" && <Button type="button" variant="secondary" size="sm" onClick={() => setPicking(true)}><ImageIcon aria-hidden />Insert image</Button>}
                {!isLayout && <Segmented label="Edit as" options={MODES} value={mode} onChange={setMode} />}
              </div>
            }
          >
            {mode === "visual" ? <VisualEditor ref={visual} value={text.html} disabled={!canEdit} onChange={(html) => onChange({ html })} onPickImage={canPick ? () => setPicking(true) : undefined} /> : <Textarea
              ref={code}
              id="html"
              value={text.html}
              onChange={(e) => onChange({ html: e.target.value })}
              rows={24}
              maxLength={100_000}
              spellCheck={false}
              autoCapitalize="off"
              disabled={!canEdit}
              className="resize-y font-mono text-note leading-[1.6]"
            />}
          </Field>
        </div>
      </Panel>

      {canEdit && (
        <Panel>
          <PanelHeader title="Fields" description="Click one to add it where the cursor is. The real value takes its place in each email." />
          <div className="space-y-4 p-4 pt-3">
            <ul className="flex flex-wrap gap-1.5">
              {fields.map((f) => (
                <li key={f.key}>
                  <button type="button" title={`{{${f.key}}}`} onClick={() => insert(`{{${f.key}}}`)} className="h-7 rounded border border-line bg-canvas px-2 text-note hover:border-primary hover:text-primary-strong">{f.label}</button>
                </li>
              ))}
            </ul>
            <p className="text-note text-muted">
              To leave a part out when a field is empty, put it between <code className="font-mono text-ink-soft">{"{{#store_phone}}"}</code> and <code className="font-mono text-ink-soft">{"{{/store_phone}}"}</code>.
            </p>
          </div>
        </Panel>
      )}

      {picking && (
        <MediaPicker
          selectedId={null}
          onClose={() => setPicking(false)}
          onPick={(m) => {
            setPicking(false);
            // After the dialog has closed and given the focus back.
            setTimeout(() => mode === "visual" ? visual.current?.insertImage(m) : insert(`<img src="media:${m.id}" alt="${attribute(m.alt)}" width="200" style="max-width:100%;height:auto;">`));
          }}
        />
      )}
    </>
  );
}

/** `before` is what the problems stand in the way of. */
export function PreviewPanel({ sample, before, preview, error, problems }: { sample: string; before: string; preview: Preview | null; error: string | null; problems: string[] }) {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("desktop");
  return (
    <Panel>
      <PanelHeader
        title="Preview"
        description={`With a made-up ${sample}`}
        action={<Segmented label="Preview as" options={VIEWS} value={view} onChange={setView} />}
      />
      <div className="space-y-3 p-4 pt-3">
        {error && <Alert tone="error">{error}</Alert>}
        {problems.length > 0 && (
          <Alert tone="warning">
            <p className="font-medium">Fix this before {before}</p>
            <ul className="mt-1 space-y-1">{problems.map((p) => <li key={p} className="break-words">{p}</li>)}</ul>
          </Alert>
        )}
        {preview && preview.removed.length > 0 && <Alert>Left out because it isn&apos;t safe or doesn&apos;t work in emails: {preview.removed.join(", ")}</Alert>}
        {!preview ? !error && <p className="text-sm text-muted">Loading preview…</p> : (
          <>
            <p className="break-words text-sm"><span className="text-muted">Subject: </span><span className="font-medium">{preview.subject}</span></p>
            {view === "text" ? (
              <pre className="max-h-[620px] overflow-auto whitespace-pre-wrap break-words rounded-control border border-line bg-canvas p-4 font-mono text-note leading-relaxed">{preview.text}</pre>
            ) : (
              <EmailFrame html={preview.html} title="Email preview" className={view === "mobile" ? "mx-auto max-w-[375px]" : undefined} />
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

/** Shows an email apart from the back office: no scripts, no forms, no access to this page. */
export function EmailFrame({ html, title, className }: { html: string; title: string; className?: string }) {
  return <iframe sandbox="" srcDoc={html} title={title} className={cn("block h-[620px] w-full rounded-control border border-line bg-white", className)} />;
}
