"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Select } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { contentError, type ContentStatus } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { StatusBadge } from "./content-heading";

interface Saved { id: string; title: string; status: ContentStatus; publishedAt?: string | null; updatedAt: string }
interface Editor<T, F> { form: F; saved: T | null; change: (patch: Partial<F>) => void; canEdit: boolean }
interface FormBase { title: string; status: ContentStatus }

const NAMES = { page: "Page", banner: "Banner", post: "Post" };
/** The list each editor goes back to. */
const HOME = { page: "/content", banner: "/content", post: "/content/posts" };
const CREATED_KEY = "content.created";

/** What the page, banner and post editors share: loading, saving, unsaved changes, status and deleting. */
export function ContentEditor<T extends Saved, F extends FormBase>({ id, noun, empty, toForm, toBody, liveHint, createdNotice, aside, children }: {
  id: string | null;
  noun: "page" | "banner" | "post";
  empty: F;
  toForm: (saved: T) => F;
  toBody: (form: F) => object;
  liveHint: string | ((form: F) => string);
  createdNotice: string;
  /** More fields in the Status panel. */
  aside?: (editor: Editor<T, F>) => React.ReactNode;
  children: (editor: Editor<T, F>) => React.ReactNode;
}) {
  const { me } = useSession();
  const router = useRouter();
  const canEdit = me.permissions.content === "edit";
  const allowed = id ? canView(me.permissions, "content") : canEdit;
  // The same in the API and on screen.
  const path = `/content/${noun}s`;

  const [saved, setSaved] = useState<T | null>(null);
  const [form, setForm] = useState<F | null>(id ? null : empty);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
    // Arriving from the "new" screen: the notice was set before the address changed.
    if (sessionStorage.getItem(CREATED_KEY) === id) {
      sessionStorage.removeItem(CREATED_KEY);
      setNotice(createdNotice);
    }
  }, [id, allowed, path]);

  // Closing the tab or reloading with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!canView(me.permissions, "content")) return <ModulePlaceholder moduleKey="content" />;
  if (!allowed) return <Message title={`You can't add ${noun}s`} text="Your role can look at content but not change it. Ask the store owner if you need to." />;
  if (missing) return <Message title={`This ${noun} doesn't exist any more`} text="Someone may have deleted it." />;

  function change(patch: Partial<F>) {
    setForm((f) => f && { ...f, ...patch });
    setDirty(true);
    setNotice(null);
  }

  function fail(text: string, reload = false) {
    setError({ text, reload });
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setNotice(null);
    setError(null);
    setBusy(true);
    try {
      if (saved) {
        show(await api<T>(`${path}/${saved.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: saved.updatedAt } }));
        setNotice(`${NAMES[noun]} saved.`);
      } else {
        const created = await api<T>(path, { method: "POST", json: toBody(form) });
        setDirty(false);
        sessionStorage.setItem(CREATED_KEY, created.id);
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
    setBusy(true);
    try {
      await api(`${path}/${saved.id}`, { method: "DELETE" });
      setDirty(false);
      router.replace(HOME[noun]);
    } catch (err) {
      setBusy(false);
      fail(contentError(err, `The ${noun} couldn't be deleted. Try again.`));
    }
  }

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div>
        <BackLink href={HOME[noun]}>Back to {noun === "post" ? "blog posts" : "content"}</BackLink>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-[28px] font-semibold tracking-[-0.02em]">{saved?.title ?? (id ? NAMES[noun] : `New ${noun}`)}</h1>
          {saved && <StatusBadge {...saved} />}
          {!canEdit && <Badge>View only</Badge>}
        </div>
      </div>

      <div ref={messages} className="space-y-3 empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-semibold underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        {notice && <Alert tone="success">{notice}</Alert>}
      </div>

      {!form ? (
        !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading {noun}…</p></Panel>
      ) : (
        <form onSubmit={save} noValidate>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-6">{children({ form, saved, change, canEdit })}</div>
            <div className="space-y-6">
              <Panel>
                <PanelHeader title="Status" />
                <div className="p-5">
                  <Select aria-label="Status" value={form.status} disabled={!canEdit} onChange={(e) => change({ status: e.target.value as ContentStatus } as Partial<F>)}>
                    <option value="draft">Draft</option>
                    <option value="live">Live</option>
                  </Select>
                  <p className="mt-2 text-[13px] text-muted">{form.status === "draft" ? "Only staff can see it." : typeof liveHint === "string" ? liveHint : liveHint(form)}</p>
                  {aside?.({ form, saved, change, canEdit })}
                </div>
              </Panel>
              {saved && canEdit && (
                <Panel className="p-5">
                  {confirmDelete ? (
                    <div className="space-y-3 text-sm">
                      <p><strong className="font-semibold">Delete {saved.title}?</strong> This can&apos;t be undone.</p>
                      <div className="flex gap-2">
                        <Button type="button" variant="danger" size="sm" loading={busy} onClick={remove}>Delete {noun}</Button>
                        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep it</Button>
                      </div>
                    </div>
                  ) : (
                    <Button type="button" variant="danger" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden />Delete {noun}</Button>
                  )}
                </Panel>
              )}
            </div>
          </div>

          {canEdit && (
            <div
              className={cn(
                "mt-6 flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3",
                dirty && "sticky bottom-4 z-20 shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]",
              )}
            >
              <p className="min-w-0 truncate text-sm text-muted">{dirty ? "Unsaved changes" : saved ? `Last saved ${formatDateTime(saved.updatedAt)}` : ""}</p>
              <div className="ml-auto flex shrink-0 gap-2">
                {dirty && saved && <Button type="button" variant="ghost" disabled={busy} onClick={() => { show(saved); setError(null); }}>Discard</Button>}
                <Button type="submit" loading={busy} disabled={!dirty}>{saved ? "Save changes" : `Create ${noun}`}</Button>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-muted">{text}</p>
      <Button asChild className="mt-6"><Link href="/content">Back to content</Link></Button>
    </div>
  );
}
