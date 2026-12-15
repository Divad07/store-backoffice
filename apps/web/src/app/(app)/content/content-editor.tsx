"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Select } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton, SaveBar, Segmented } from "@/components/ui/page";
import { Badge, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { contentError, type ContentStatus } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime } from "@/lib/utils";
import { StatusBadge } from "./content-heading";

interface Saved { id: string; title: string; status: ContentStatus; publishedAt?: string | null; updatedAt: string }
interface Editor<T, F> { form: F; saved: T | null; change: (patch: Partial<F>) => void; canEdit: boolean }
interface FormBase { title: string; status: ContentStatus }

const NAMES = { page: "Page", banner: "Banner", post: "Post" };
/** The list each editor goes back to. */
const HOME = { page: "/content", banner: "/content", post: "/content/posts" };
const MODES = [{ value: "write", label: "Write" }, { value: "preview", label: "Preview" }] as const;

/** What the page, banner and post editors share: loading, saving, unsaved changes, status and deleting. */
export function ContentEditor<T extends Saved, F extends FormBase>({ id, noun, empty, toForm, toBody, liveHint, createdNotice, aside, rail, preview, children }: {
  id: string | null;
  noun: "page" | "banner" | "post";
  empty: F;
  toForm: (saved: T) => F;
  toBody: (form: F) => object;
  liveHint: string | ((form: F) => string);
  createdNotice: string;
  /** More fields under Status. */
  aside?: (editor: Editor<T, F>) => React.ReactNode;
  /** More sections in the side column. */
  rail?: (editor: Editor<T, F>) => React.ReactNode;
  /** Takes the place of the fields while someone looks at the result. */
  preview?: (form: F) => React.ReactNode;
  children: (editor: Editor<T, F>) => React.ReactNode;
}) {
  const { me } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const canEdit = me.permissions.content === "edit";
  const allowed = id ? canView(me.permissions, "content") : canEdit;
  // The same in the API and on screen.
  const path = `/content/${noun}s`;

  const [saved, setSaved] = useState<T | null>(null);
  const [form, setForm] = useState<F | null>(id ? null : empty);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [missing, setMissing] = useState(false);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const messages = useRef<HTMLDivElement>(null);

  function show(item: T) {
    setSaved(item);
    setForm(toForm(item));
    setDirty(false);
  }

  useEffect(() => {
    if (!allowed || !id) return;
    api<T>(`${path}/${id}`)
      .then(show)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: (e as Error).message })));
  }, [id, allowed, path]);

  useUnsavedWarning(dirty);

  if (!canView(me.permissions, "content")) return <ModulePlaceholder moduleKey="content" />;
  if (!allowed) return <PageMessage title={`You can't add ${noun}s`} href="/content" link="Back to content">Your role can look at content but not change it. Ask the store owner if you need to.</PageMessage>;
  if (missing) return <PageMessage title={`This ${noun} doesn't exist any more`} href={HOME[noun]} link="Back to content">Someone may have deleted it.</PageMessage>;

  function change(patch: Partial<F>) {
    setForm((f) => f && { ...f, ...patch });
    setDirty(true);
  }

  function fail(text: string, reload = false) {
    setError({ text, reload });
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError(null);
    setBusy(true);
    try {
      if (saved) {
        show(await api<T>(`${path}/${saved.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: saved.updatedAt } }));
        toast(`${NAMES[noun]} saved.`);
      } else {
        const created = await api<T>(path, { method: "POST", json: toBody(form) });
        setDirty(false);
        toast(createdNotice);
        router.replace(`${path}/${created.id}`);
      }
    } catch (err) {
      fail(contentError(err, `The ${noun} couldn't be saved. Try again.`), err instanceof ApiError && err.code === "CONTENT_CHANGED");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved) return;
    if (!(await confirm({ title: `Delete ${saved.title}?`, text: "This can't be undone.", confirm: `Delete ${noun}`, cancel: "Keep it", danger: true }))) return;
    setBusy(true);
    try {
      await api(`${path}/${saved.id}`, { method: "DELETE" });
      setDirty(false);
      toast(`${saved.title} is deleted.`);
      router.replace(HOME[noun]);
    } catch (err) {
      setBusy(false);
      fail(contentError(err, `The ${noun} couldn't be deleted. Try again.`));
    }
  }

  const editor = form && { form, saved, change, canEdit };

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title={saved?.title ?? (id ? NAMES[noun] : `New ${noun}`)}
        badges={<>{saved && <StatusBadge {...saved} />}{!canEdit && <Badge>View only</Badge>}</>}
        actions={
          <>
            {form && preview && <Segmented label="Show" options={MODES} value={mode} onChange={setMode} />}
            {saved && canEdit && <Button type="button" variant="danger" disabled={busy} onClick={remove}><Trash2 aria-hidden />Delete</Button>}
          </>
        }
      />

      <div ref={messages} className="empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
      </div>

      {!editor ? (
        !error && <RecordSkeleton label={`Loading ${noun}`} />
      ) : (
        <form onSubmit={save} noValidate>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-6">{preview && mode === "preview" ? preview(editor.form) : children(editor)}</div>
            <Rail>
              <RailSection title="Status">
                <Select aria-label="Status" value={editor.form.status} disabled={!canEdit} onChange={(e) => change({ status: e.target.value as ContentStatus } as Partial<F>)}>
                  <option value="draft">Draft</option>
                  <option value="live">Live</option>
                </Select>
                <p className="mt-2 text-note text-muted">{editor.form.status === "draft" ? "Only staff can see it." : typeof liveHint === "string" ? liveHint : liveHint(editor.form)}</p>
                {aside?.(editor)}
              </RailSection>
              {rail?.(editor)}
            </Rail>
          </div>

          {canEdit && (
            <SaveBar dirty={dirty} status={saved ? `Last saved ${formatDateTime(saved.updatedAt)}` : "Enter a title to start"}>
              {dirty && saved && <Button type="button" variant="secondary" disabled={busy} onClick={() => { show(saved); setError(null); }}>Discard</Button>}
              <Button type="submit" loading={busy} disabled={!dirty}>{saved ? "Save changes" : `Create ${noun}`}</Button>
            </SaveBar>
          )}
        </form>
      )}
    </div>
  );
}
