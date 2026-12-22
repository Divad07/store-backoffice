"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Textarea } from "@/components/ui/form";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/page";
import { api, ApiError } from "@/lib/api";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { REPLY_FIELDS, type CannedReply } from "@/lib/tickets";
import { formatDate } from "@/lib/utils";

/** Answers support staff give often, to put in a reply with one choice. */
export function CannedReplies() {
  const { me } = useSession();
  const confirm = useConfirm();
  const toast = useToast();
  const allowed = canView(me.permissions, "support");
  const canEdit = me.permissions.support === "edit";
  const [items, setItems] = useState<CannedReply[] | null>(null);
  // null = closed, "new" = adding one.
  const [editing, setEditing] = useState<CannedReply | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (allowed) api<CannedReply[]>("/support/replies").then(setItems).catch((e) => setError(orderError(e, "The canned replies couldn't load. Try again.")));
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="support" />;

  async function remove(reply: CannedReply) {
    if (!(await confirm({ title: `Delete ${reply.title}?`, text: "Replies already sent with it stay as they are. This can't be undone.", confirm: "Delete canned reply", danger: true }))) return;
    setBusy(reply.id);
    setError(null);
    try {
      await api(`/support/replies/${reply.id}`, { method: "DELETE" });
      setItems((list) => list && list.filter((r) => r.id !== reply.id));
      toast(`${reply.title} is deleted.`);
    } catch (err) {
      setError(orderError(err, "That didn't work. Try again."));
    }
    setBusy(null);
  }

  function saved(reply: CannedReply) {
    setItems((list) => list && [...list.filter((r) => r.id !== reply.id), reply].sort((a, b) => a.title.localeCompare(b.title)));
    toast(editing === "new" ? `${reply.title} is added.` : `${reply.title} is saved.`);
    setEditing(null);
  }

  const add = canEdit && <Button type="button" onClick={() => setEditing("new")}><Plus aria-hidden />New canned reply</Button>;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Canned replies"
        description={canEdit ? "Answers you give often. Choose one in the reply box of a ticket, check it, and send." : "You can look at canned replies but not change them."}
        actions={add}
      />
      {error && <Alert tone="error">{error}</Alert>}

      <div className="list-card">
        {!items ? (
          !error && <div role="status" aria-label="Loading canned replies" className="space-y-3 p-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : items.length === 0 ? (
          <EmptyState title="No canned replies yet" action={canEdit && <Button type="button" variant="secondary" onClick={() => setEditing("new")}>Add the first one</Button>}>
            Save the answers you type again and again, like where a parcel is or how returns work.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line-soft">
            {items.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{r.title}</p>
                  <p className="mt-0.5 line-clamp-2 whitespace-pre-line break-words text-note text-muted">{r.text}</p>
                  <p className="mt-1 text-xs text-muted">Changed {formatDate(r.updatedAt)}{r.createdBy ? `, added by ${r.createdBy}` : ""}</p>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 gap-1">
                    <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${r.title}`} disabled={busy !== null} onClick={() => setEditing(r)}><Pencil aria-hidden /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${r.title}`} disabled={busy !== null} loading={busy === r.id} onClick={() => void remove(r)}>{busy !== r.id && <Trash2 aria-hidden />}</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing && <ReplyDialog reply={editing === "new" ? null : editing} onSaved={saved} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ReplyDialog({ reply, onSaved, onClose }: { reply: CannedReply | null; onSaved: (reply: CannedReply) => void; onClose: () => void }) {
  const [title, setTitle] = useState(reply?.title ?? "");
  const [text, setText] = useState(reply?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  /** Put a field where the cursor is. */
  function insert(key: string) {
    const el = box.current;
    const field = `{{${key}}}`;
    const [start, end] = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    setText(text.slice(0, start) + field + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + field.length, start + field.length);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !text.trim()) return setError({ text: !title.trim() ? "Enter a title." : "Enter the reply.", reload: false });
    setBusy(true);
    setError(null);
    try {
      onSaved(reply
        ? await api<CannedReply>(`/support/replies/${reply.id}`, { method: "PUT", json: { title, text, updatedAt: reply.updatedAt } })
        : await api<CannedReply>("/support/replies", { method: "POST", json: { title, text } }));
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && err.code === "REPLY_CHANGED" });
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={reply ? "Edit canned reply" : "New canned reply"}
      size="md"
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="canned-reply" loading={busy}>{reply ? "Save" : "Add canned reply"}</Button>
        </>
      }
    >
      <form id="canned-reply" className="space-y-4" onSubmit={submit} noValidate>
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        <Field label="Title" htmlFor="reply-title" required hint="Only staff see it, in the list to choose from.">
          <Input id="reply-title" value={title} maxLength={80} required onChange={(e) => setTitle(e.target.value)} placeholder="For example: Delivery times" />
        </Field>
        <Field label="Reply" htmlFor="reply-text" required hint="The email adds the greeting and sign-off, so start with what you want to say.">
          <Textarea ref={box} id="reply-text" rows={8} maxLength={5000} required value={text} onChange={(e) => setText(e.target.value)} className="block resize-y" />
        </Field>
        <div>
          <p className="text-sm font-medium">Fields</p>
          <p className="text-xs text-muted">Filled in from the ticket when you choose the reply. One the ticket has nothing for, like an order number, has to be written in before sending.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {REPLY_FIELDS.map((f) => (
              <Button key={f.key} type="button" variant="secondary" size="sm" title={`Insert {{${f.key}}}`} onClick={() => insert(f.key)}>{f.label}</Button>
            ))}
          </div>
        </div>
      </form>
    </Dialog>
  );
}
