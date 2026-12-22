"use client";

import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { Alert, Input } from "@/components/ui/form";
import { PageHeader, SaveBar, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { currencySign, formatPrice } from "@/lib/catalog";
import type { ShippingSettings } from "@/lib/shipping";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime } from "@/lib/utils";

const MAX_RATES = 20;
const MAX_CARRIERS = 20;

/** A rate as typed. `key` tells rows apart while they are moved around, before they have an id. */
interface RateDraft { key: number; name: string; price: string; freeOver: string }
interface Draft { rates: RateDraft[]; carriers: string[] }

let nextKey = 0;
const toDraft = (s: ShippingSettings): Draft => ({
  rates: s.rates.map((r) => ({ key: nextKey++, name: r.name, price: r.price, freeOver: r.freeOver ?? "" })),
  carriers: s.carriers,
});
/** What would be sent, so a draft can be compared with what is saved. */
const toBody = (d: Draft) => ({
  rates: d.rates.map((r) => ({ name: r.name.trim(), price: r.price.trim(), freeOver: r.freeOver.trim() || null })),
  carriers: d.carriers,
});

/** "rates.1.price: Enter the price…; carriers: UPS is in the list twice." → "Rate 2: Enter the price…. UPS is in the list twice." */
function readable(message: string) {
  return message
    .split("; ")
    .map((part) => part.replace(/^rates\.(\d+)\.\w+: /, (_, i) => `Rate ${Number(i) + 1}: `).replace(/^carriers\.(\d+): /, (_, i) => `Carrier ${Number(i) + 1}: `).replace(/^[\w.]+: /, ""))
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
    .join(" ");
}

/** Settings → Shipping and delivery: the rates staff choose from on a new order, and the carriers the store ships with. */
export default function ShippingSettingsPage() {
  const { me } = useSession();
  const toast = useToast();
  const allowed = me.permissions.settings === "edit";
  const [saved, setSaved] = useState<ShippingSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [carrier, setCarrier] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastName = useRef<HTMLInputElement>(null);
  const [focusNew, setFocusNew] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    api<ShippingSettings>("/shipping")
      .then((s) => { setSaved(s); setDraft(toDraft(s)); })
      .catch((e: Error) => setError(e.message));
  }, [allowed]);

  // After "Add rate", the new row's name is where the person types next.
  useEffect(() => {
    if (focusNew) { lastName.current?.focus(); setFocusNew(false); }
  }, [focusNew]);

  const dirty = Boolean(saved && draft && JSON.stringify(toBody(draft)) !== JSON.stringify(toBody(toDraft(saved))));
  useUnsavedWarning(dirty);

  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  const currency = saved?.currency ?? me.currency;
  const sign = currencySign(currency);

  const setRates = (rates: RateDraft[]) => setDraft((d) => (d ? { ...d, rates } : d));
  const editRate = (key: number, patch: Partial<RateDraft>) => draft && setRates(draft.rates.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const moveRate = (from: number, to: number) => {
    if (!draft) return;
    const rates = [...draft.rates];
    const [rate] = rates.splice(from, 1);
    rates.splice(to, 0, rate);
    setRates(rates);
  };
  function addRate() {
    if (!draft) return;
    setRates([...draft.rates, { key: nextKey++, name: "", price: "", freeOver: "" }]);
    setFocusNew(true);
  }

  const carrierTaken = draft?.carriers.some((c) => c.toLowerCase() === carrier.trim().toLowerCase());
  function addCarrier() {
    const name = carrier.trim();
    if (!draft || !name || carrierTaken || draft.carriers.length >= MAX_CARRIERS) return;
    setDraft({ ...draft, carriers: [...draft.carriers, name] });
    setCarrier("");
  }

  function discard() {
    if (saved) setDraft(toDraft(saved));
    setCarrier("");
    setError(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !saved) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<ShippingSettings & { changed: string[] }>("/shipping", { method: "PUT", json: { ...toBody(draft), updatedAt: saved.updatedAt } });
      setSaved(res);
      setDraft(toDraft(res));
      toast(res.changed.length ? "Shipping settings saved." : "Nothing changed.");
    } catch (err) {
      setError(err instanceof ApiError ? readable(err.message) : "The shipping settings couldn't be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Shipping and delivery" />
      {error && <Alert tone="error">{error}</Alert>}
      {!draft ? (
        !error && (
          <div role="status" aria-label="Loading settings" className="card space-y-3 p-4">
            <Skeleton className="h-4 w-32" />
            {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-9" />)}
          </div>
        )
      ) : (
        <form onSubmit={(e) => void save(e)} className="space-y-4" noValidate>
          <Panel>
            <PanelHeader
              title="Shipping rates"
              description="Staff choose one when they create an order. It fills in the shipping method and cost, which they can still change. Orders already placed keep what they had."
            />
            <div className="p-4 pt-3">
              {draft.rates.length === 0 ? (
                <p className="text-sm text-muted">No rates yet, so staff type the shipping method and cost on each order.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-note text-muted">
                      <th scope="col" className="pb-1.5 pr-2 font-medium">Name</th>
                      <th scope="col" className="w-32 pb-1.5 pr-2 font-medium">Price ({sign})</th>
                      <th scope="col" className="w-40 pb-1.5 pr-2 font-medium">Free from ({sign}) <span className="font-normal">optional</span></th>
                      <th scope="col" className="w-[104px] pb-1.5"><span className="sr-only">Order and remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.rates.map((r, i) => {
                      const label = r.name.trim() || `rate ${i + 1}`;
                      return (
                        <tr key={r.key} className="align-top">
                          <td className="py-1 pr-2">
                            <Input ref={i === draft.rates.length - 1 ? lastName : undefined} aria-label={`Name of rate ${i + 1}`} maxLength={80} autoComplete="off" placeholder="Standard (3–5 days)" value={r.name} onChange={(e) => editRate(r.key, { name: e.target.value })} />
                          </td>
                          <td className="py-1 pr-2">
                            <Input aria-label={`Price of ${label}`} inputMode="decimal" maxLength={14} placeholder="0" value={r.price} onChange={(e) => editRate(r.key, { price: e.target.value })} />
                          </td>
                          <td className="py-1 pr-2">
                            <Input aria-label={`Free from, for ${label}`} inputMode="decimal" maxLength={14} placeholder="Never" value={r.freeOver} onChange={(e) => editRate(r.key, { freeOver: e.target.value })} />
                          </td>
                          <td className="whitespace-nowrap py-1 text-right">
                            <Button type="button" variant="ghost" size="icon" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => moveRate(i, i - 1)}><ArrowUp /></Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`Move ${label} down`} disabled={i === draft.rates.length - 1} onClick={() => moveRate(i, i + 1)}><ArrowDown /></Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={() => setRates(draft.rates.filter((x) => x.key !== r.key))}><Trash2 /></Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" onClick={addRate} disabled={draft.rates.length >= MAX_RATES}><Plus />Add rate</Button>
                {draft.rates.length >= MAX_RATES && <span className="text-note text-muted">You can have up to {MAX_RATES} rates.</span>}
              </div>
              {draft.rates.some((r) => r.freeOver.trim()) && (
                <p className="mt-3 text-note text-muted">
                  Free from: shipping costs nothing when the products cost at least this much, before discounts. For example, {formatPrice("100", currency)} or more.
                </p>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Carriers" description="Offered when an order is marked as fulfilled. Staff can still type another." />
            <div className="space-y-3 p-4 pt-3">
              {draft.carriers.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label="Carriers">
                  {draft.carriers.map((c) => (
                    <li key={c} className="flex items-center gap-1 rounded-control bg-sunken py-0.5 pl-2.5 pr-0.5 text-sm">
                      {c}
                      <Button type="button" variant="ghost" size="sm" className="size-6 px-0" aria-label={`Remove ${c}`} onClick={() => setDraft({ ...draft, carriers: draft.carriers.filter((x) => x !== c) })}><X /></Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No carriers yet.</p>
              )}
              <div className="flex max-w-md gap-2">
                <Input
                  aria-label="Carrier's name"
                  maxLength={60}
                  autoComplete="off"
                  placeholder="UPS"
                  value={carrier}
                  disabled={draft.carriers.length >= MAX_CARRIERS}
                  onChange={(e) => setCarrier(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCarrier(); } }}
                />
                <Button type="button" variant="secondary" onClick={addCarrier} disabled={!carrier.trim() || carrierTaken || draft.carriers.length >= MAX_CARRIERS}>Add</Button>
              </div>
              {carrierTaken && <p className="text-note text-muted">{carrier.trim()} is already in the list.</p>}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Pickup" />
            <p className="p-4 pt-3 text-sm text-ink-soft">
              Staff choose <strong className="font-semibold">Customer picks it up</strong> on an order that doesn&apos;t ship. Orders ship from{" "}
              {me.shipsFrom ? <strong className="font-semibold">{me.shipsFrom}</strong> : "your one location"}:{" "}
              <Link href="/settings/locations" className="font-medium text-primary hover:underline">change it in Locations</Link>.
            </p>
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
