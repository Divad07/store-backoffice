"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { Alert, Input, Textarea } from "@/components/ui/form";
import { PageHeader, SaveBar, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime } from "@/lib/utils";

const MAX_METHODS = 20;

interface PaymentSettings { methods: { id: string; name: string; instructions: string | null }[]; updatedAt: string | null }
/** A method as typed. `key` tells rows apart while they are moved around, before they have an id. */
interface MethodDraft { key: number; name: string; instructions: string }

let nextKey = 0;
const toDraft = (s: PaymentSettings): MethodDraft[] => s.methods.map((m) => ({ key: nextKey++, name: m.name, instructions: m.instructions ?? "" }));
/** What would be sent, so a draft can be compared with what is saved. */
const toBody = (d: MethodDraft[]) => d.map((m) => ({ name: m.name.trim(), instructions: m.instructions.trim() || null }));

/** "methods.1.name: Enter a name…" → "Method 2: Enter a name…." */
function readable(message: string) {
  return message
    .split("; ")
    .map((part) => part.replace(/^methods\.(\d+)\.\w+: /, (_, i) => `Method ${Number(i) + 1}: `).replace(/^[\w.]+: /, ""))
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
    .join(" ");
}

/** Settings → Payments: the ways customers pay, offered when an order is marked as paid, with instructions for unpaid orders. */
export default function PaymentSettingsPage() {
  const { me } = useSession();
  const toast = useToast();
  const allowed = me.permissions.settings === "edit";
  const [saved, setSaved] = useState<PaymentSettings | null>(null);
  const [draft, setDraft] = useState<MethodDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastName = useRef<HTMLInputElement>(null);
  const [focusNew, setFocusNew] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    api<PaymentSettings>("/payments")
      .then((s) => { setSaved(s); setDraft(toDraft(s)); })
      .catch((e: Error) => setError(e.message));
  }, [allowed]);

  // After "Add payment method", the new row's name is where the person types next.
  useEffect(() => {
    if (focusNew) { lastName.current?.focus(); setFocusNew(false); }
  }, [focusNew]);

  const dirty = Boolean(saved && draft && JSON.stringify(toBody(draft)) !== JSON.stringify(toBody(toDraft(saved))));
  useUnsavedWarning(dirty);

  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  const edit = (key: number, patch: Partial<MethodDraft>) => setDraft((d) => d && d.map((m) => (m.key === key ? { ...m, ...patch } : m)));
  const move = (from: number, to: number) => setDraft((d) => {
    if (!d) return d;
    const next = [...d];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m!);
    return next;
  });
  function add() {
    setDraft((d) => d && [...d, { key: nextKey++, name: "", instructions: "" }]);
    setFocusNew(true);
  }
  function discard() {
    if (saved) setDraft(toDraft(saved));
    setError(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !saved) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<PaymentSettings & { changed: string[] }>("/payments", { method: "PUT", json: { methods: toBody(draft), updatedAt: saved.updatedAt } });
      setSaved(res);
      setDraft(toDraft(res));
      toast(res.changed.length ? "Payment methods saved." : "Nothing changed.");
    } catch (err) {
      setError(err instanceof ApiError ? readable(err.message) : "The payment methods couldn't be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Payments" />
      {error && <Alert tone="error">{error}</Alert>}
      {!draft ? (
        !error && (
          <div role="status" aria-label="Loading settings" className="card space-y-3 p-4">
            <Skeleton className="h-4 w-32" />
            {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-9" />)}
          </div>
        )
      ) : (
        <form onSubmit={(e) => void save(e)} className="space-y-4" noValidate>
          <Panel>
            <PanelHeader
              title="Payment methods"
              description="The ways customers can pay you. Staff choose one when they mark an order as paid, and can still type another. Orders keep the method they were paid with."
            />
            <div className="p-4 pt-3">
              {draft.length === 0 ? (
                <p className="text-sm text-muted">No payment methods, so staff type how each order was paid.</p>
              ) : (
                <ol className="space-y-3">
                  {draft.map((m, i) => {
                    const label = m.name.trim() || `method ${i + 1}`;
                    return (
                      <li key={m.key} className="rounded-control border border-line-soft p-3">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1 space-y-2">
                            <Input
                              ref={i === draft.length - 1 ? lastName : undefined}
                              aria-label={`Name of payment method ${i + 1}`}
                              maxLength={60}
                              autoComplete="off"
                              placeholder="Bank transfer"
                              value={m.name}
                              onChange={(e) => edit(m.key, { name: e.target.value })}
                            />
                            <Textarea
                              aria-label={`How to pay by ${label}`}
                              rows={m.instructions ? Math.min(6, m.instructions.split("\n").length + 1) : 2}
                              maxLength={1000}
                              placeholder="How to pay this way, shown to customers until the order is paid. For example the bank, account name and number. Optional."
                              value={m.instructions}
                              onChange={(e) => edit(m.key, { instructions: e.target.value })}
                            />
                          </div>
                          <div className="flex shrink-0 flex-col">
                            <Button type="button" variant="ghost" size="icon" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`Move ${label} down`} disabled={i === draft.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={() => setDraft(draft.filter((x) => x.key !== m.key))}><Trash2 /></Button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" onClick={add} disabled={draft.length >= MAX_METHODS}><Plus />Add payment method</Button>
                {draft.length >= MAX_METHODS && <span className="text-note text-muted">You can have up to {MAX_METHODS} payment methods.</span>}
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Where the instructions show" />
            <ul className="list-disc space-y-1 p-4 pl-9 pt-3 text-sm text-ink-soft">
              <li>On printed invoices of orders that aren&apos;t paid yet.</li>
              <li>
                In emails with the <strong className="font-semibold">How to pay</strong> field, such as the original order confirmation.{" "}
                <Link href="/marketing/templates" className="font-medium text-primary hover:underline">Email templates</Link>
              </li>
            </ul>
            <p className="px-4 pb-4 text-note text-muted">No money moves through the back office. Online payments aren&apos;t connected.</p>
          </Panel>

          <SaveBar dirty={dirty} status={saved?.updatedAt && `Last saved ${formatDateTime(saved.updatedAt)}`}>
            {dirty && <Button type="button" variant="ghost" onClick={discard} disabled={busy}>Discard</Button>}
            <Button type="submit" loading={busy} disabled={!dirty}>Save changes</Button>
          </SaveBar>
        </form>
      )}
    </>
  );
}
