"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Segmented, Skeleton } from "@/components/ui/page";
import { LoadMore } from "@/components/ui/pager";
import { api, ApiError } from "@/lib/api";
import { catalogError } from "@/lib/catalog";
import { REASONS, signed, type InventoryItem, type StockMovement } from "@/lib/inventory";
import type { ListPage } from "@/lib/use-list";
import { cn, formatDateTime } from "@/lib/utils";

const TYPES = [
  { value: "add", label: "Add" },
  { value: "remove", label: "Remove" },
  { value: "count", label: "Enter a count" },
] as const;
type Type = (typeof TYPES)[number]["value"];
const REASONS_FOR = { add: ["received", "other"], remove: ["damaged", "lost", "other"], count: [] } as const;

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);
const link = "font-medium text-primary hover:underline";

/** One variant: its numbers, changing its stock, its low-stock level and its history. */
export function StockDrawer({ start, canEdit, seesOrders, onClose, onChanged }: {
  start: InventoryItem;
  canEdit: boolean;
  seesOrders: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const confirm = useConfirm();
  const [item, setItem] = useState(start);
  const [unsaved, setUnsaved] = useState(false);
  const [history, setHistory] = useState<ListPage<StockMovement> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [loadingOlder, setLoadingOlder] = useState(false);
  /** Page 1 starts again from the newest change; later pages add older ones underneath. */
  const loadHistory = useCallback((page: number) => {
    if (page > 1) setLoadingOlder(true);
    api<ListPage<StockMovement>>(`/catalog/inventory/${start.id}/history?page=${page}`)
      .then((next) => setHistory((shown) => {
        if (page === 1 || !shown) return next;
        const seen = new Set(shown.items.map((m) => m.id));
        return { ...next, items: [...shown.items, ...next.items.filter((m) => !seen.has(m.id))] };
      }))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoadingOlder(false));
  }, [start.id]);
  const loadItem = useCallback(() => {
    api<InventoryItem>(`/catalog/inventory/${start.id}`).then(setItem).catch((e: Error) => setError(e.message));
  }, [start.id]);
  // The list may have been open for a while.
  useEffect(() => { loadItem(); loadHistory(1); }, [loadItem, loadHistory]);

  function changed(next: InventoryItem) {
    setItem(next);
    loadHistory(1);
    onChanged();
  }

  async function close() {
    if (!unsaved || (await confirm({ title: "Close without saving?", text: "The change you entered isn't saved.", confirm: "Close", cancel: "Keep editing" }))) onClose();
  }

  return (
    <Dialog
      side
      title={[item.title, item.optionValues.join(" / ")].filter(Boolean).join(", ")}
      description={<>{item.sku} · <Link href={`/catalog/${item.productId}`} className={link}>Open product</Link></>}
      onClose={close}
    >
      <div className="space-y-7">
        {error && <Alert tone="error">{error}</Alert>}

        <div>
          <dl className="grid grid-cols-3 divide-x divide-line rounded-panel shadow-card">
            {([["On shelf", item.onShelf], ["To ship", item.toShip], ["Available", item.available]] as const).map(([label, n]) => (
              <div key={label} className="px-4 py-3">
                <dt className="text-note text-muted">{label}</dt>
                <dd className={cn("text-metric tabular-nums", label === "Available" && item.low && (n === 0 ? "text-danger" : "text-warning"))}>{n.toLocaleString("en")}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-note text-muted">To ship is in orders that haven&apos;t left yet. Available is what can still be sold.</p>
        </div>

        {canEdit && <AdjustForm item={item} onEdit={setUnsaved} onStale={loadItem} onSaved={changed} />}
        {canEdit ? <LevelForm key={String(item.lowStockAt)} item={item} onSaved={(next) => { setItem(next); onChanged(); }} /> : (
          <p className="text-sm text-ink-soft">Counts as low at {item.lowStockAt ?? item.usualLowStockAt} or fewer.</p>
        )}

        <section aria-labelledby="history" className="space-y-3">
          <h3 id="history" className="text-section">History</h3>
          {!history ? !error && <Skeleton className="h-24" /> : history.items.length === 0 ? <p className="text-sm text-muted">No changes yet.</p> : (
            <>
              <ul className="divide-y divide-line border-y border-line text-sm">
                {history.items.map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-4 py-2.5">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {REASONS[m.reason]}
                        {m.order && <>{" "}{seesOrders ? <Link href={`/orders/${m.order.id}`} className={link}>#{m.order.number}</Link> : `#${m.order.number}`}</>}
                      </p>
                      {m.note && <p className="break-words text-ink-soft">{m.note}</p>}
                      <p className="text-note text-muted">{formatDateTime(m.createdAt)}{m.by && `, ${m.by}`}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-medium">{signed(m.change)}</p>
                      <p className="text-note text-muted">{m.before.toLocaleString("en")} → {m.after.toLocaleString("en")}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <LoadMore className="border-t-0" shown={history.items.length} total={history.total} noun="change" loading={loadingOlder} onMore={() => loadHistory(history.page + 1)} label="Show older" />
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}

function AdjustForm({ item, onEdit, onStale, onSaved }: { item: InventoryItem; onEdit: (unsaved: boolean) => void; onStale: () => void; onSaved: (next: InventoryItem) => void }) {
  const toast = useToast();
  const [type, setType] = useState<Type>("add");
  const [text, setText] = useState("");
  const [reason, setReason] = useState<string>(REASONS_FOR.add[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => onEdit(text.trim() !== "" || note.trim() !== ""), [text, note, onEdit]);

  const quantity = whole(text);
  const after = quantity === null ? null : type === "count" ? quantity - item.toShip : item.available + (type === "add" ? quantity : -quantity);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (quantity === null || (type !== "count" && quantity === 0)) return setError(type === "count" ? "Enter how many you counted, as a whole number." : "Enter how many, as a whole number above 0.");
    setBusy(true);
    setError(null);
    try {
      const json = type === "count" ? { type, quantity, note, onShelf: item.onShelf } : { type, quantity, note, reason };
      const next = await api<InventoryItem>(`/catalog/inventory/${item.id}/adjust`, { method: "POST", json });
      setText("");
      setNote("");
      toast(`Stock saved: ${next.available.toLocaleString("en")} available.`);
      onSaved(next);
    } catch (err) {
      setError(catalogError(err, "The stock couldn't be saved. Try again."));
      if (err instanceof ApiError && err.status === 409) onStale();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-section">Change stock</h3>
        <Segmented label="Kind of change" options={TYPES} value={type} onChange={(t) => { setType(t); setReason(REASONS_FOR[t][0] ?? ""); setError(null); }} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={type === "count" ? "Counted on the shelf" : "How many"}
          htmlFor="quantity"
          required
          hint={type === "count" && item.toShip > 0 ? `Count everything, including the ${item.toShip.toLocaleString("en")} waiting to ship.` : undefined}
        >
          <Input id="quantity" data-autofocus inputMode="numeric" autoComplete="off" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} />
        </Field>
        {type !== "count" && (
          <Field label="Reason" htmlFor="reason" required>
            <Select id="reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS_FOR[type].map((r) => <option key={r} value={r}>{REASONS[r]}</option>)}
            </Select>
          </Field>
        )}
      </div>
      <Field label="Note" htmlFor="note" optional>
        <Input id="note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex items-center justify-between gap-3">
        <p className="text-note text-muted" aria-live="polite">
          {after !== null && after >= 0 && <>Available: {item.available.toLocaleString("en")} → <span className="font-medium text-ink">{after.toLocaleString("en")}</span></>}
        </p>
        <Button type="submit" loading={busy}>Save stock</Button>
      </div>
    </form>
  );
}

function LevelForm({ item, onSaved }: { item: InventoryItem; onSaved: (next: InventoryItem) => void }) {
  const toast = useToast();
  const saved = item.lowStockAt === null ? "" : String(item.lowStockAt);
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const level = text.trim() ? whole(text) : null;
    if (text.trim() && level === null) return setError("Enter a whole number, or leave it empty.");
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<InventoryItem>(`/catalog/inventory/${item.id}/low-stock-level`, { method: "PUT", json: { level } }));
      toast("Low-stock level saved.");
    } catch (err) {
      setError(catalogError(err, "The level couldn't be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <Field label="Counts as low at" htmlFor="level" error={error} hint={`This many or fewer. Leave it empty for the usual ${item.usualLowStockAt}.`}>
        <div className="flex gap-2">
          <Input id="level" inputMode="numeric" autoComplete="off" className="w-32" placeholder={String(item.usualLowStockAt)} value={text} onChange={(e) => { setText(e.target.value); setError(null); }} />
          <Button type="submit" variant="secondary" loading={busy} disabled={text.trim() === saved}>Save level</Button>
        </div>
      </Field>
    </form>
  );
}
