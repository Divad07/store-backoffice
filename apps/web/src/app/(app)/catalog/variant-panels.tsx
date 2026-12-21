"use client";

import Link from "next/link";
import { useRef } from "react";
import { Field, Input } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { currencySign, formatPrice, type VariantDraft } from "@/lib/catalog";
import { cn } from "@/lib/utils";

type Shared = "price" | "compareAtPrice" | "costPerItem" | "weightKg";
interface PanelProps { variants: VariantDraft[]; onChange: (variants: VariantDraft[]) => void; canEdit: boolean }

const isNumber = (text: string) => /^\d+(\.\d+)?$/.test(text.trim());

/**
 * One field for the whole product: it shows the first variant's value and changes every variant that has
 * the same one. Variants with a value of their own keep it. `fill` also gives it to variants without any.
 */
function useShared({ variants, onChange }: Omit<PanelProps, "canEdit">, field: Shared, fill = false) {
  const first = variants[0]!;
  // Decided when the field is entered: typing 290 passes through 29, which mustn't pick up the variants at 29.
  const group = useRef<Set<string>>(new Set());
  const pick = () => { group.current = new Set(variants.filter((v) => v[field] === first[field] || (fill && !v[field].trim())).map((v) => v.key)); };
  const same = variants.filter((v) => v[field] === first[field]).length;
  return {
    /** Says who shares the value, when not everyone does. */
    note: same < variants.length && `Used by ${same} of ${variants.length} variants`,
    input: {
      value: first[field],
      onFocus: pick,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!group.current.has(first.key)) pick(); // the variants were loaded again since
        onChange(variants.map((v) => (group.current.has(v.key) ? { ...v, [field]: e.target.value } : v)));
      },
    },
  };
}

export function MoneyInput({ currency, ...props }: { currency: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const sign = currencySign(currency);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted" aria-hidden>{sign}</span>
      <Input inputMode="decimal" placeholder="0.00" style={{ paddingLeft: `calc(${sign.length}ch + 1.25rem)` }} {...props} />
    </div>
  );
}

export function PricingPanel({ variants, onChange, canEdit, currency }: PanelProps & { currency: string }) {
  const price = useShared({ variants, onChange }, "price");
  const compareAt = useShared({ variants, onChange }, "compareAtPrice");
  const cost = useShared({ variants, onChange }, "costPerItem");
  return (
    <Panel>
      <PanelHeader title="Pricing" />
      <fieldset disabled={!canEdit} className="grid gap-3 p-4 pt-3 sm:grid-cols-2">
        <Field label="Price" htmlFor="price" hint={price.note}><MoneyInput id="price" currency={currency} required {...price.input} /></Field>
        <Field label="Compare-at price" htmlFor="compareAt" hint={compareAt.note}><MoneyInput id="compareAt" currency={currency} {...compareAt.input} /></Field>
        <Field label="Cost per item" htmlFor="cost" hint={cost.note ? `Customers won't see this. ${cost.note}` : "Customers won't see this"}><MoneyInput id="cost" currency={currency} {...cost.input} /></Field>
        <Profit v={variants[0]!} currency={currency} className="sm:pt-6" />
      </fieldset>
    </Panel>
  );
}

/** What is left of the variant's price after its cost. */
export function Profit({ v, currency, className }: { v: VariantDraft; currency: string; className?: string }) {
  const profit = isNumber(v.price) && isNumber(v.costPerItem) ? Number(v.price) - Number(v.costPerItem) : null;
  return (
    <dl className={cn("flex gap-6 text-note", className)}>
      <div>
        <dt className="leading-4 text-muted">Profit</dt>
        <dd className="font-semibold leading-4">{profit === null ? "—" : formatPrice(String(profit), currency)}</dd>
      </div>
      <div>
        <dt className="leading-4 text-muted">Margin</dt>
        <dd className="font-semibold leading-4">{profit === null || !Number(v.price) ? "—" : `${((profit / Number(v.price)) * 100).toFixed(1)}%`}</dd>
      </div>
    </dl>
  );
}

/** SKU and stock of a product without options. With options, each variant has its own in the table. */
export function InventoryPanel({ variant, onChange, canEdit }: { variant: VariantDraft; onChange: (v: VariantDraft) => void; canEdit: boolean }) {
  return (
    <Panel>
      <PanelHeader title="Inventory" />
      <div className="grid gap-3 p-4 pt-3 sm:grid-cols-2">
        <SkuAndStock id="single" v={variant} onChange={(patch) => onChange({ ...variant, ...patch })} canEdit={canEdit} />
      </div>
    </Panel>
  );
}

export function SkuAndStock({ id, v, onChange, canEdit }: { id: string; v: VariantDraft; onChange: (patch: Partial<VariantDraft>) => void; canEdit: boolean }) {
  return (
    <>
      <Field label="SKU" htmlFor={`${id}-sku`} hint="Your own code for this item. Must be unique.">
        <Input id={`${id}-sku`} required maxLength={64} disabled={!canEdit} value={v.sku} onChange={(e) => onChange({ sku: e.target.value })} />
      </Field>
      {v.id ? (
        // Stock of a saved variant is changed in Inventory, where it gets a reason. In a new tab, so nothing typed here is lost.
        <Field
          label="Available"
          htmlFor={`${id}-stock`}
          hint={<Link href={`/catalog/inventory?q=${encodeURIComponent(v.savedSku ?? v.sku)}`} target="_blank" className="font-medium text-primary hover:underline">{canEdit ? "Change it in Inventory" : "See its history in Inventory"}</Link>}
        >
          <Input id={`${id}-stock`} value={v.stock} disabled />
        </Field>
      ) : (
        <Field label="Available" htmlFor={`${id}-stock`}>
          <Input id={`${id}-stock`} inputMode="numeric" disabled={!canEdit} value={v.stock} onChange={(e) => onChange({ stock: e.target.value })} />
        </Field>
      )}
    </>
  );
}

export function WeightInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative">
      <Input inputMode="decimal" placeholder="0.0" className="pr-9" {...props} />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted" aria-hidden>kg</span>
    </div>
  );
}

/** `remind` points out a missing weight. It never stops a save: not everything is shipped. */
export function ShippingPanel({ variants, onChange, canEdit, remind }: PanelProps & { remind: boolean }) {
  const { note, input } = useShared({ variants, onChange }, "weightKg", true);
  const without = variants.filter((v) => !v.weightKg.trim()).length;
  const missing = remind && without > 0;
  return (
    <Panel>
      <PanelHeader title="Shipping" />
      <fieldset disabled={!canEdit} className="p-4 pt-3">
        <Field
          label="Weight"
          htmlFor="weight"
          hint={(missing || note) && (
            <>
              {missing && <span className="block text-danger">Add a weight so courier rates can be calculated.{without < variants.length && ` Missing for ${without} of ${variants.length} variants.`}</span>}
              {!missing && note}
            </>
          )}
        >
          <WeightInput id="weight" aria-invalid={missing || undefined} {...input} />
        </Field>
      </fieldset>
    </Panel>
  );
}
