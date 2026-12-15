"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Alert, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { customerError, type Note } from "@/lib/customers";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { cn, formatDateTime } from "@/lib/utils";

/** Something that happened to the record, shown between the notes. */
export interface ActivityEvent { at: string; label: React.ReactNode; detail?: React.ReactNode }

/** What happened to a customer or an order, newest first, with the notes staff wrote. Notes are saved straight away; `path` is where the API keeps them. */
export function Activity({ path, initial, events, canEdit, placeholder, more }: { path: string; initial: Note[]; events: ActivityEvent[]; canEdit: boolean; placeholder: string; more?: React.ReactNode }) {
  const confirm = useConfirm();
  const [notes, setNotes] = useState(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsaved = Boolean(text.trim());
  useUnsavedWarning(unsaved);

  async function add() {
    setBusy("add");
    setError(null);
    try {
      const note = await api<Note>(path, { method: "POST", json: { text } });
      setNotes((list) => [note, ...list]);
      setText("");
    } catch (err) {
      setError(customerError(err, "The note couldn't be saved. Try again."));
    }
    setBusy(null);
  }

  async function remove(note: Note) {
    if (!(await confirm({ title: "Delete this note?", text: "This can't be undone.", confirm: "Delete note", danger: true }))) return;
    setBusy(note.id);
    setError(null);
    try {
      await api(`${path}/${note.id}`, { method: "DELETE" });
      setNotes((list) => list.filter((n) => n.id !== note.id));
    } catch (err) {
      setError(customerError(err, "The note couldn't be deleted. Try again."));
    }
    setBusy(null);
  }

  // Events come oldest first; of two at the same moment the later step goes on top.
  const feed = [
    ...notes.map((note) => ({ at: note.createdAt, note, event: null })),
    ...events.map((event) => ({ at: event.at, note: null, event })).reverse(),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <Panel>
      <PanelHeader title="Activity" />
      <div className="space-y-4 p-5 pt-3">
        {error && <Alert tone="error">{error}</Alert>}
        {canEdit && (
          <div className="rounded-control border border-line-strong bg-surface shadow-control focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/20">
            <Textarea
              aria-label="New note"
              rows={2}
              maxLength={5000}
              placeholder={placeholder}
              value={text}
              disabled={busy === "add"}
              onChange={(e) => setText(e.target.value)}
              className="resize-y border-0 shadow-none focus-visible:ring-0"
            />
            <div className="flex items-center justify-between gap-3 px-3 pb-2">
              <p className="text-xs text-muted">Only staff see notes. They are part of the customer&apos;s data export.</p>
              <Button type="button" variant="secondary" size="sm" loading={busy === "add"} disabled={!unsaved || busy !== null} onClick={add}>Add note</Button>
            </div>
          </div>
        )}
        <ol className="relative">
          {feed.map(({ at, note, event }, i) => (
            <li key={note?.id ?? `event-${at}-${i}`} className="relative flex gap-3 pb-4 last:pb-0">
              {i < feed.length - 1 && <span className="absolute bottom-0 left-[5px] top-4 w-px bg-line" aria-hidden />}
              <span className={cn("mt-1.5 size-[11px] shrink-0 rounded-full border-2 bg-surface", note ? "border-primary" : "border-line-strong")} aria-hidden />
              {note ? (
                <div className="group min-w-0 flex-1 rounded-control bg-sunken px-3 py-2">
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 flex-1 text-xs text-muted"><span className="font-medium text-ink">{note.author ?? "Former staff"}</span> added a note, {formatDateTime(at)}</p>
                    {canEdit && (
                      <Button type="button" variant="ghost" size="icon" className="-my-1 -mr-1.5 size-6 [&_svg]:size-3.5" aria-label="Delete note" disabled={busy !== null} loading={busy === note.id} onClick={() => remove(note)}>
                        {busy !== note.id && <Trash2 aria-hidden />}
                      </Button>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{note.text}</p>
                </div>
              ) : event && (
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex flex-wrap justify-between gap-x-4"><span className="min-w-0 break-words">{event.label}</span><time dateTime={at} className="text-note text-muted">{formatDateTime(at)}</time></p>
                  {event.detail && <p className="break-words text-note text-muted">{event.detail}</p>}
                </div>
              )}
            </li>
          ))}
        </ol>
        {more && <p className="text-note text-muted">{more}</p>}
      </div>
    </Panel>
  );
}
