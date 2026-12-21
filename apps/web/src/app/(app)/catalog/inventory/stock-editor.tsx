"use client";

import { ImageIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton, Segmented, Skeleton, UnsavedBar } from "@/components/ui/page";
import { LoadMore } from "@/components/ui/pager";
import { Badge, Panel, PanelHeader, Rail, RailSection, SummaryStrip } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { catalogError, imageUrl } from "@/lib/catalog";
import { REASONS, signed, type InventoryItem, type StockMovement } from "@/lib/inventory";
import { canView } from "@/lib/permissions";
import type { ListPage } from "@/lib/use-list";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { cn, formatWhen } from "@/lib/utils";

const TYPES = [
  { value: "add", label: "Add" },
  { value: "remove", label: "Remove" },
  { value: "count", label: "Set count" },
] as const;
type Type = (typeof TYPES)[number]["value"];
const REASONS_FOR = { add: ["received", "other"], remove: ["damaged", "lost", "other"], count: [] } as const;

/** `level` is null until someone edits it, so a fresh number from the server still shows. */
interface Form { type: Type; quantity: string; reason: string; note: string; level: string | null }
const EMPTY: Form = { type: "add", quantity: "", reason: REASONS_FOR.add[0], note: "", level: null };

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);
const count = (n: number) => n.toLocaleString("en");
const link = "font-medium text-primary hover:underline";

/**
 * One variant's stock: its numbers, changing them, its low-stock level and its history.
 * `list` is the inventory list's own address, so the back arrow returns to the same filters.
 */
export function StockEditor({ variantId, list }: { variantId: string; list: string }) {
  const { me } = useSession();
  const toast = useToast();
  const allowed = canView(me.permissions, "catalog");
  const canEdit = me.permissions.catalog === "edit";
  const seesOrders = canView(me.permissions, "orders");

  const [item, setItem] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [history, setHistory] = useState<ListPage<StockMovement> | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ quantity?: string; level?: string }>({});
  const [missing, setMissing] = useState(false);
  const messages = useRef<HTMLDivElement>(null);

  const loadItem = useCallback(() => {
    api<InventoryItem>(`/catalog/inventory/${variantId}`)
      .then(setItem)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError((e as Error).message)));
  }, [variantId]);
  /** Page 1 starts again from the newest change; later pages add older ones underneath. */
  const loadHistory = useCallback((page: number) => {
    if (page > 1) setLoadingOlder(true);
    setHistoryError(null);
    api<ListPage<StockMovement>>(`/catalog/inventory/${variantId}/history?page=${page}`)
      .then((next) => setHistory((shown) => {
        if (page === 1 || !shown) return next;
        const seen = new Set(shown.items.map((m) => m.id));
        return { ...next, items: [...shown.items, ...next.items.filter((m) => !seen.has(m.id))] };
      }))
      .catch((e: Error) => setHistoryError(e.message))
      .finally(() => setLoadingOlder(false));
  }, [variantId]);
  useEffect(() => {
    if (!allowed) return;
    loadItem();
    loadHistory(1);
  }, [allowed, loadItem, loadHistory]);

  const savedLevel = item?.lowStockAt == null ? "" : String(item.lowStockAt);
  const level = form.level ?? savedLevel;
  const stockDirty = form.quantity.trim() !== "" || form.note.trim() !== "";
  const levelDirty = level.trim() !== savedLevel;
  const dirty = canEdit && item !== null && (stockDirty || levelDirty);
  useUnsavedWarning(dirty);
  useAskBeforeLeaving(dirty);

  if (!allowed) return <ModulePlaceholder moduleKey="catalog" />;
  const back = list ? `/catalog/inventory?${list}` : "/catalog/inventory";
  if (missing) return <PageMessage title="This variant doesn't exist any more" href={back} link="Back to inventory">Someone may have deleted it.</PageMessage>;

  function change(patch: Partial<Form>) {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
    setFieldErrors((e) => ({
      quantity: "quantity" in patch || "type" in patch ? undefined : e.quantity,
      level: "level" in patch ? undefined : e.level,
    }));
  }

  function discard() {
    setForm(EMPTY);
    setError(null);
    setFieldErrors({});
  }

  const quantity = whole(form.quantity);
  const after = !item || quantity === null ? null
    : form.type === "count" ? quantity - item.toShip
    : item.available + (form.type === "add" ? quantity : -quantity);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!item || !dirty || busy) return;
    setError(null);

    const problems: typeof fieldErrors = {};
    if (stockDirty) {
      if (quantity === null) problems.quantity = "Enter a whole number.";
      else if (form.type !== "count" && quantity === 0) problems.quantity = "Enter 1 or more.";
      else if (form.type === "remove" && quantity > item.available) problems.quantity = `Only ${count(item.available)} available to remove.`;
    }
    const nextLevel = level.trim() ? whole(level) : null;
    if (levelDirty && level.trim() && nextLevel === null) problems.level = "Enter a whole number, or leave it empty.";
    setFieldErrors(problems);
    if (problems.quantity || problems.level) {
      document.getElementById(problems.quantity ? "quantity" : "level")?.focus();
      return;
    }

    setBusy(true);
    try {
      if (stockDirty) {
        const { type, note, reason } = form;
        const json = type === "count" ? { type, quantity, note, onShelf: item.onShelf } : { type, quantity, note, reason };
        setItem(await api<InventoryItem>(`/catalog/inventory/${variantId}/adjust`, { method: "POST", json }));
        // Cleared before the level is saved: if that fails, saving again must not change the stock twice.
        setForm((f) => ({ ...EMPTY, level: f.level }));
        loadHistory(1);
      }
      if (levelDirty) {
        setItem(await api<InventoryItem>(`/catalog/inventory/${variantId}/low-stock-level`, { method: "PUT", json: { level: nextLevel } }));
      }
      setForm(EMPTY);
      toast("Inventory saved.");
    } catch (err) {
      setError(catalogError(err, "The changes couldn't be saved. Try again."));
      messages.current?.scrollIntoView({ block: "center" });
      if (err instanceof ApiError && err.status === 409) loadItem();
    } finally {
      setBusy(false);
    }
  }

  const options = item?.optionValues.join(" / ");

  return (
    <div className="flex flex-col gap-4">
      {dirty && (
        <UnsavedBar>
          <Button type="button" variant="inverse" disabled={busy} onClick={discard}>Discard</Button>
          <Button type="submit" form="stock" variant="inverse-primary" loading={busy}>Save</Button>
        </UnsavedBar>
      )}

      <PageHeader
        back={back}
        title={item ? [item.title, options].filter(Boolean).join(", ") : "Inventory"}
        badges={item && (
          <>
            {item.low && <Badge dot tone={item.available === 0 ? "bad" : "warn"}>{item.available === 0 ? "Out of stock" : "Low stock"}</Badge>}
            {item.status === "draft" && <Badge>Draft</Badge>}
            {!canEdit && <Badge>View only</Badge>}
          </>
        )}
      />

      <div ref={messages} className="empty:hidden">{error && <Alert tone="error">{error}</Alert>}</div>

      {!item ? (
        !error && <RecordSkeleton label="Loading stock" />
      ) : (
        <form id="stock" onSubmit={save} noValidate className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            <div>
              <SummaryStrip
                label="Stock"
                className="[&>*]:basis-0"
                items={[
                  { label: "On shelf", value: count(item.onShelf) },
                  { label: "To ship", value: count(item.toShip) },
                  { label: "Available", value: <span className={cn(item.low && "text-danger")}>{count(item.available)}</span> },
                ]}
              />
              <p className="mt-2 px-1 text-note text-muted">To ship is in orders that haven&apos;t left yet. Available is what can still be sold.</p>
            </div>

            {canEdit && (
              <Panel>
                <PanelHeader
                  className="flex-wrap items-center"
                  title="Adjust stock"
                  action={<Segmented label="Kind of change" options={TYPES} value={form.type} onChange={(type) => change({ type, reason: REASONS_FOR[type][0] ?? "" })} />}
                />
                <fieldset disabled={busy} className="space-y-3 p-4 pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={form.type === "count" ? "Counted on the shelf" : form.type === "add" ? "Quantity to add" : "Quantity to remove"}
                      htmlFor="quantity"
                      error={fieldErrors.quantity}
                      hint={
                        <span aria-live="polite">
                          {after !== null && after >= 0 ? <>Available: {count(item.available)} → <span className="font-medium text-ink">{count(after)}</span></>
                            : form.type === "count" && item.toShip > 0 ? `Include the ${count(item.toShip)} waiting to ship.`
                            : `${count(form.type === "count" ? item.onShelf : item.available)} ${form.type === "count" ? "expected on the shelf" : "available now"}`}
                        </span>
                      }
                    >
                      <Input id="quantity" inputMode="numeric" autoComplete="off" placeholder="0" aria-invalid={Boolean(fieldErrors.quantity)} value={form.quantity} onChange={(e) => change({ quantity: e.target.value })} />
                    </Field>
                    {form.type !== "count" && (
                      <Field label="Reason" htmlFor="reason">
                        <Select id="reason" value={form.reason} onChange={(e) => change({ reason: e.target.value })}>
                          {REASONS_FOR[form.type].map((r) => <option key={r} value={r}>{REASONS[r]}</option>)}
                        </Select>
                      </Field>
                    )}
                  </div>
                  <Field label="Note" htmlFor="note" optional>
                    <Input id="note" maxLength={500} autoComplete="off" value={form.note} onChange={(e) => change({ note: e.target.value })} />
                  </Field>
                </fieldset>
              </Panel>
            )}

            <Panel className="overflow-hidden">
              <PanelHeader title="History" className="pb-3" />
              {historyError && <div className="px-4 pb-4"><Alert tone="error">The history couldn&apos;t load: {historyError}</Alert></div>}
              {!history ? !historyError && <div className="px-4 pb-4"><Skeleton className="h-24" /></div>
                : history.items.length === 0 ? <p className="px-4 pb-4 text-sm text-muted">No changes yet.</p>
                : <History history={history} seesOrders={seesOrders} loading={loadingOlder} onMore={() => loadHistory(history.page + 1)} />}
            </Panel>
          </div>

          <Rail>
            <RailSection title="Product">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-control border border-line-soft bg-canvas">
                  {item.imageId ? <img src={imageUrl(item.imageId)} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint" aria-hidden />}
                </span>
                <div className="min-w-0">
                  <Link href={`/catalog/${item.productId}`} className={cn(link, "block break-words")}>{item.title}</Link>
                  {options && <p className="break-words text-muted">{options}</p>}
                </div>
              </div>
              <p className="mt-3 text-xs font-medium text-muted">SKU</p>
              <p className="break-words">{item.sku}</p>
            </RailSection>

            <RailSection title="Low stock">
              {canEdit ? (
                <Field label="Counts as low at" htmlFor="level" error={fieldErrors.level} hint={`This many or fewer. Leave it empty for the usual ${count(item.usualLowStockAt)}.`}>
                  <Input id="level" inputMode="numeric" autoComplete="off" disabled={busy} placeholder={String(item.usualLowStockAt)} aria-invalid={Boolean(fieldErrors.level)} value={level} onChange={(e) => change({ level: e.target.value })} />
                </Field>
              ) : (
                <p>Counts as low at {count(item.lowStockAt ?? item.usualLowStockAt)} or fewer.</p>
              )}
            </RailSection>
          </Rail>
        </form>
      )}
    </div>
  );
}

function History({ history, seesOrders, loading, onMore }: { history: ListPage<StockMovement>; seesOrders: boolean; loading: boolean; onMore: () => void }) {
  const th = "h-9 whitespace-nowrap px-3 text-xs font-medium text-muted first:pl-4 last:pr-4";
  const td = "px-3 py-2.5 align-top first:pl-4 last:pr-4";
  return (
    <>
      <table className="w-full text-sm">
        <thead className="border-y border-line-soft bg-sunken">
          <tr>
            <th scope="col" className={cn(th, "text-left")}>Activity</th>
            <th scope="col" className={cn(th, "text-right")}>Change</th>
            <th scope="col" className={cn(th, "text-right")}>Available</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {history.items.map((m) => (
            <tr key={m.id}>
              <td className={cn(td, "w-full")}>
                <p className="font-medium">
                  {REASONS[m.reason]}
                  {m.order && <>{" "}{seesOrders ? <Link href={`/orders/${m.order.id}`} className={link}>#{m.order.number}</Link> : `#${m.order.number}`}</>}
                </p>
                {m.note && <p className="[overflow-wrap:anywhere]">{m.note}</p>}
                <p className="text-muted"><time dateTime={m.createdAt}>{formatWhen(m.createdAt)}</time>{m.by && ` · ${m.by}`}</p>
              </td>
              <td className={cn(td, "whitespace-nowrap text-right font-medium")}>{signed(m.change)}</td>
              <td className={cn(td, "whitespace-nowrap text-right")}>{count(m.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <LoadMore className="px-4" shown={history.items.length} total={history.total} noun="change" loading={loading} onMore={onMore} label="Show older" />
    </>
  );
}

/** Following a link inside the back office with unsaved changes asks first. Closing the tab is useUnsavedWarning's job. */
function useAskBeforeLeaving(unsaved: boolean) {
  const confirm = useConfirm();
  const router = useRouter();
  useEffect(() => {
    if (!unsaved) return;
    async function ask(e: MouseEvent) {
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (!a?.href || a.target === "_blank" || a.origin !== window.location.origin || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (await confirm({ title: "Leave without saving?", text: "The changes you entered aren't saved.", confirm: "Leave", cancel: "Keep editing", danger: true })) {
        router.push(a.pathname + a.search + a.hash);
      }
    }
    // Before React's own handlers, so the link doesn't navigate.
    document.addEventListener("click", ask, true);
    return () => document.removeEventListener("click", ask, true);
  }, [unsaved, confirm, router]);
}
