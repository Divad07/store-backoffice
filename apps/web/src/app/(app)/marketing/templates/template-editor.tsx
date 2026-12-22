"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Input } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { emailError, SUPPORT_REPLY, toAffiliate, TRIGGERS, type Preview, type Template, type TemplateText, type Trigger } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { cn, formatDateTime } from "@/lib/utils";
import { EmailTextFields, PreviewPanel } from "./email-text-fields";

const same = (a: TemplateText, b: TemplateText) => a.subject === b.subject && a.html === b.html;
const EMPTY: TemplateText = { subject: "", html: "" };
/** What opens in the editor. */
const textOf = (t: Template): TemplateText => t.draft ?? t.published ?? EMPTY;

export function TemplateEditor({ templateKey }: { templateKey: string }) {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const canEdit = me.permissions.marketing === "edit";
  const isLayout = templateKey === "layout";
  // Like the layout, always on.
  const alwaysOn = isLayout || templateKey === SUPPORT_REPLY;
  const path = `/marketing/templates/${templateKey}`;
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();

  const [saved, setSaved] = useState<Template | null>(null);
  const [form, setForm] = useState<TemplateText | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "publish" | "test" | "discard" | "switch" | "name" | "delete" | null>(null);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [missing, setMissing] = useState(false);
  /** The name being typed, or null when it isn't being changed. */
  const [name, setName] = useState<string | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const messages = useRef<HTMLDivElement>(null);

  function show(t: Template) {
    setSaved(t);
    setForm(textOf(t));
  }

  useEffect(() => {
    if (!allowed) return;
    api<Template>(path)
      .then(show)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: emailError(e, "The email couldn't load. Try again."), reload: true })));
  }, [path, allowed]);

  // The preview follows shortly after typing stops.
  useEffect(() => {
    if (!form) return;
    let current = true;
    const timer = setTimeout(() => {
      api<Preview>(`${path}/preview`, { method: "POST", json: form })
        .then((p) => { if (current) { setPreview(p); setPreviewError(null); } })
        .catch((e) => { if (current) setPreviewError(emailError(e, "The preview couldn't load.")); });
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [form, path]);

  const current = saved && textOf(saved);
  const dirty = Boolean(form && current && !same(form, current));

  useUnsavedWarning(dirty);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;
  if (missing) return <PageMessage title="This email doesn't exist" href="/marketing/templates" link="Back to email templates" />;

  function change(patch: Partial<TemplateText>) {
    setForm((f) => f && { ...f, ...patch });
  }

  async function run(action: "draft" | "publish" | "test" | "discard") {
    if (!saved || !form) return;
    setBusy(action);
    setError(null);
    const json = { ...form, editedAt: saved.editedAt };
    try {
      if (action === "test") {
        const { to } = await api<{ to: string }>(`${path}/test`, { method: "POST", json: form });
        toast(`Test email sent to ${to}.`);
      } else {
        show(await api<Template>(`${path}/${action}`, { method: action === "draft" ? "PUT" : "POST", json }));
        const off = !alwaysOn && !saved.enabled;
        toast(
          action === "draft" ? (saved.published ? "Draft saved. Customers still get the published version." : "Draft saved. Publish it when it's ready.")
          : action === "publish" ? (off ? "Published. This email is off: switch it on to use it." : "Published. New emails use this version.")
          : "Draft discarded.",
        );
      }
    } catch (err) {
      setError({ text: emailError(err, "That didn't work. Try again."), reload: err instanceof ApiError && err.code === "TEMPLATE_CHANGED" });
      messages.current?.scrollIntoView({ block: "center" });
    }
    setBusy(null);
  }

  /** The name, the switch and deleting leave the text in the editor alone. */
  async function manage(action: "switch" | "name" | "delete", work: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError({ text: emailError(err, "That didn't work. Try again.") });
    }
    setBusy(null);
  }
  const toggle = () => manage("switch", async () => {
    const { enabled } = await api<{ enabled: boolean }>(`${path}/enabled`, { method: "PUT", json: { enabled: !saved?.enabled } });
    setSaved((t) => t && { ...t, enabled });
  });
  const rename = () => manage("name", async () => {
    const { name: next } = await api<{ name: string }>(`${path}/name`, { method: "PUT", json: { name } });
    setSaved((t) => t && { ...t, name: next });
    setName(null);
  });
  async function remove() {
    if (!saved || !(await confirm({ title: `Delete ${saved.name}?`, text: "Emails already sent stay in the log. This can't be undone.", confirm: "Delete template", danger: true }))) return;
    void manage("delete", async () => {
      await api(path, { method: "DELETE" });
      toast(`${saved.name} is deleted.`);
      router.replace("/marketing/templates");
    });
  }

  async function load(text: TemplateText, name: string) {
    if (dirty && !(await confirm({ title: "Replace your unsaved changes?", text: `${name} takes their place in the editor.`, confirm: "Replace", cancel: "Keep editing", danger: true }))) return;
    setForm({ subject: text.subject, html: text.html });
    setError(null);
    toast(`${name} is in the editor. Publish it to use it again.`);
    editor.current?.scrollIntoView({ block: "start" });
  }

  const problems = preview?.problems ?? [];
  const publishable = Boolean(form && saved && !(saved.published && same(form, saved.published)));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={saved?.name ?? "Email template"}
        badges={
          <>
            {saved && !alwaysOn && <Badge dot tone={saved.enabled ? "good" : "neutral"}>{saved.enabled ? "On" : "Off"}</Badge>}
            {saved?.draft && <Badge tone="warn">Unpublished draft</Badge>}
            {!canEdit && <Badge>View only</Badge>}
          </>
        }
        description={isLayout ? "The header, footer and colours around every email." : saved?.trigger === SUPPORT_REPLY ? "Around every reply staff send from a support ticket. {{reply}} is where the reply goes." : saved && `${TRIGGERS[saved.trigger as Trigger]}.`}
        actions={saved && canEdit && !isLayout && name === null && (
          <>
            {!alwaysOn && (saved.published || saved.enabled) && <Button type="button" variant="secondary" loading={busy === "switch"} disabled={busy !== null} onClick={toggle}>{saved.enabled ? "Switch off" : "Switch on"}</Button>}
            <Menu trigger={<Button type="button" variant="secondary" size="icon" disabled={busy !== null} aria-label="More actions"><MoreHorizontal aria-hidden /></Button>}>
              <MenuItem onSelect={() => setName(saved.name)}><Pencil aria-hidden />Rename</MenuItem>
              {!saved.original && <MenuItem danger onSelect={remove}><Trash2 aria-hidden />Delete template</MenuItem>}
            </Menu>
          </>
        )}
      >
        {name !== null && (
          <form onSubmit={(e) => { e.preventDefault(); void rename(); }} className="flex w-full max-w-xl flex-wrap gap-2">
            <Input aria-label="Name" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 basis-52" />
            <Button type="submit" loading={busy === "name"} disabled={busy !== null || !name.trim()}>Save name</Button>
            <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setName(null)}>Cancel</Button>
          </form>
        )}
      </PageHeader>

      <div ref={messages} className="empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
      </div>

      {!saved || !form ? !error && <RecordSkeleton label="Loading email" /> : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <div ref={editor} className="min-w-0 scroll-mt-20 space-y-4">
              <EmailTextFields text={form} fields={saved.fields} canEdit={canEdit} isLayout={isLayout} onChange={change} />
            </div>

            <div className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-20">
              <PreviewPanel before="publishing" sample={toAffiliate(saved.trigger) ? "affiliate" : saved.trigger === SUPPORT_REPLY ? "reply" : "order"} preview={preview} error={previewError} problems={problems} />
            </div>
          </div>

          {(saved.versions.length > 0 || saved.original) && <History template={saved} canEdit={canEdit} onLoad={load} />}

          {canEdit && (
            <div className={cn("z-20 flex flex-wrap items-center gap-3 rounded-panel border bg-surface px-4 py-2.5 sm:sticky sm:bottom-4", dirty ? "border-line-strong sm:shadow-overlay" : "border-line")}>
              <p className="min-w-0 text-note text-muted">
                {dirty ? "Unsaved changes" : saved.draft || !saved.published ? "Draft saved, not published" : "Published"}
                {problems.length > 0 && <span className="block font-medium text-warning">{problems.length === 1 ? "1 thing" : `${problems.length} things`} to fix before publishing, see the preview</span>}
              </p>
              <div className="ml-auto flex flex-wrap gap-2">
                {dirty ? (
                  <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => { show(saved); setError(null); }}>Undo changes</Button>
                ) : saved.draft && saved.published && (
                  <Button type="button" variant="ghost" loading={busy === "discard"} disabled={busy !== null} onClick={() => run("discard")}>Discard draft</Button>
                )}
                <Button type="button" variant="secondary" loading={busy === "test"} disabled={busy !== null} onClick={() => run("test")}>Send me a test</Button>
                <Button type="button" variant="secondary" loading={busy === "draft"} disabled={busy !== null || !dirty} onClick={() => run("draft")}>Save draft</Button>
                <Button type="button" loading={busy === "publish"} disabled={busy !== null || !publishable || problems.length > 0} onClick={() => run("publish")}>Publish</Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function History({ template, canEdit, onLoad }: { template: Template; canEdit: boolean; onLoad: (text: TemplateText, name: string) => void }) {
  const rows = [
    ...template.versions.map((v) => ({ key: v.number, name: `Version ${v.number}`, detail: `${formatDateTime(v.createdAt)}${v.by ? `, ${v.by}` : ""}`, text: v as TemplateText })),
    ...(template.original ? [{ key: 0, name: "Original text", detail: "Comes with the back office", text: template.original }] : []),
  ];
  return (
    <Panel>
      <PanelHeader title="History" description="Go back to an earlier version by opening it and publishing it again." />
      <ul className="mt-3 divide-y divide-line-soft border-t border-line">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-medium">{r.name}{i === 0 && <Badge tone="info">In use</Badge>}</p>
              <p className="text-note text-muted">{r.detail}</p>
            </div>
            {canEdit && <Button type="button" variant="secondary" size="sm" onClick={() => onLoad(r.text, r.name)}>Open in editor</Button>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
