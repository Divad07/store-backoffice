"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { customerError, type Tag } from "@/lib/customers";
import { TagsField } from "./tags-field";

/** Adds tags to the rows ticked in a list. `path` takes `{ ids, tags }` and answers with how many it updated. */
export function AddTagsDialog({ title, description, path, ids, used, listId, placeholder, onClose, onSaved }: {
  title: string;
  description: string;
  path: string;
  ids: string[];
  used: Tag[];
  listId?: string;
  placeholder?: string;
  onClose: () => void;
  onSaved: (updated: number, tags: string[]) => void;
}) {
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!tags.length) return setError("Add at least one tag");
    setBusy(true);
    try {
      const { updated } = await api<{ updated: number }>(path, { method: "POST", json: { ids, tags } });
      onSaved(updated, tags);
    } catch (err) {
      setError(customerError(err, "The tags couldn't be added. Try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={title}
      description={description}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="add-tags" loading={busy}>Add tags</Button>
        </>
      }
    >
      <form id="add-tags" onSubmit={save} className="space-y-2">
        <TagsField tags={tags} used={used} onChange={(t) => { setTags(t); setError(null); }} listId={listId} placeholder={placeholder} disabled={busy} />
        {error && <p className="text-note text-danger" role="alert">{error}</p>}
      </form>
    </Dialog>
  );
}
