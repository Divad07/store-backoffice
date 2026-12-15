"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Textarea } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { customerError, type Note } from "@/lib/customers";
import { formatDateTime } from "@/lib/utils";

/** Notes are saved straight away, apart from the rest of the customer. */
export function CustomerNotes({ customerId, initial, canEdit }: { customerId: string; initial: Note[]; canEdit: boolean }) {
  const [notes, setNotes] = useState(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsaved = Boolean(text.trim());

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  async function add() {
    setBusy("add");
    setError(null);
    try {
      const note = await api<Note>(`/customers/${customerId}/notes`, { method: "POST", json: { text } });
      setNotes((list) => [note, ...list]);
      setText("");
    } catch (err) {
      setError(customerError(err, "The note couldn't be saved. Try again."));
    }
    setBusy(null);
  }

  async function remove(note: Note) {
    if (!window.confirm("Delete this note? This can't be undone.")) return;
    setBusy(note.id);
    setError(null);
    try {
      await api(`/customers/${customerId}/notes/${note.id}`, { method: "DELETE" });
      setNotes((list) => list.filter((n) => n.id !== note.id));
    } catch (err) {
      setError(customerError(err, "The note couldn't be deleted. Try again."));
    }
    setBusy(null);
  }

  return (
    <Panel>
      <PanelHeader title="Notes" description="Only staff see these, but they are part of the customer's data export." />
      <div className="space-y-3 p-5">
        {error && <Alert tone="error">{error}</Alert>}
        {canEdit && (
          <>
            <Textarea aria-label="New note" rows={3} maxLength={5000} placeholder="Prefers deliveries after 5 pm" value={text} disabled={busy === "add"} onChange={(e) => setText(e.target.value)} />
            <Button type="button" variant="secondary" size="sm" loading={busy === "add"} disabled={!unsaved || busy !== null} onClick={add}>Add note</Button>
          </>
        )}
        {!canEdit && notes.length === 0 && <p className="text-sm text-muted">No notes yet.</p>}
        {notes.length > 0 && (
          <ul className="divide-y divide-line-soft">
            {notes.map((n) => (
              <li key={n.id} className="flex items-start gap-3 py-3 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words text-sm">{n.text}</p>
                  <p className="mt-1 text-[13px] text-muted">{n.author ?? "Former staff"}, {formatDateTime(n.createdAt)}</p>
                </div>
                {canEdit && (
                  <Button type="button" variant="ghost" size="icon" aria-label="Delete note" disabled={busy !== null} loading={busy === n.id} onClick={() => remove(n)}>
                    {busy !== n.id && <Trash2 aria-hidden />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
