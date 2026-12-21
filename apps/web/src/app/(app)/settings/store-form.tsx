"use client";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { SaveBar, Skeleton } from "@/components/ui/page";
import { formatDateTime } from "@/lib/utils";
import type { useStoreForm } from "./use-store-form";

/** Around the cards of a settings screen: the error, the loading state and the save bar. */
export function StoreForm({ store, rows, onDone, children }: {
  store: ReturnType<typeof useStoreForm>;
  /** Fields to sketch while it loads. */
  rows: number;
  /** After saving or discarding. */
  onDone?: () => void;
  children: React.ReactNode;
}) {
  const { saved, form, error, busy, dirty, save, discard } = store;
  return (
    <>
      {error && <Alert tone="error">{error}</Alert>}
      {!form ? (
        !error && (
          <div role="status" aria-label="Loading settings" className="card space-y-3 p-4">
            <Skeleton className="h-4 w-32" />
            {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9" />)}
          </div>
        )
      ) : (
        <form onSubmit={(e) => void save(e).then((done) => { if (done) onDone?.(); })} className="space-y-4" noValidate>
          {children}
          <SaveBar dirty={dirty} status={saved && `Last saved ${formatDateTime(saved.updatedAt)}`}>
            {dirty && <Button type="button" variant="ghost" onClick={() => { discard(); onDone?.(); }} disabled={busy}>Discard</Button>}
            <Button type="submit" loading={busy} disabled={!dirty || !form.name.trim()}>Save changes</Button>
          </SaveBar>
        </form>
      )}
    </>
  );
}
