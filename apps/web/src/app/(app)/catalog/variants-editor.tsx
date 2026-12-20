"use client";

import { Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { addOption, addValue, removeOption, removeValue, type OptionsDraft, type VariantDraft } from "@/lib/catalog";
import { cn } from "@/lib/utils";

const MAX_OPTIONS = 3;
const MAX_VARIANTS = 100;

type NumberField = "price" | "compareAtPrice" | "stock" | "weightGrams";

/** Options (Size, Colour), and price, stock and SKU for each combination. */
export function VariantsEditor({ value, onChange, canEdit, currency }: { value: OptionsDraft; onChange: (next: OptionsDraft) => void; canEdit: boolean; currency: string }) {
  const { options, variants } = value;

  const setVariant = (key: string, patch: Partial<VariantDraft>) =>
    onChange({ options, variants: variants.map((v) => (v.key === key ? { ...v, ...patch } : v)) });
  const input = (v: VariantDraft, field: "sku" | NumberField) => ({
    value: v[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setVariant(v.key, { [field]: e.target.value }),
    ...(field === "sku" ? { maxLength: 64 } : { inputMode: field === "price" || field === "compareAtPrice" ? ("decimal" as const) : ("numeric" as const) }),
  });
  const copyFirst = (field: NumberField) => onChange({ options, variants: variants.map((v) => ({ ...v, [field]: variants[0]![field] })) });

  const single = options.length === 0 ? variants[0] : undefined;

  return (
    <Panel>
      <PanelHeader
        title={single ? "Price and stock" : "Variants"}
        description={single ? `Prices are in ${currency}.` : `${variants.length} ${variants.length === 1 ? "variant" : "variants"}. Prices are in ${currency}.`}
      />
      {/* min-w-0: a fieldset won't shrink below its content otherwise, and the table couldn't scroll. */}
      <fieldset disabled={!canEdit} className="min-w-0">
        {single && (
          <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
            <Field label="Price" htmlFor="price" required><Input id="price" {...input(single, "price")} placeholder="0.00" /></Field>
            <Field label="Compare-at price" htmlFor="compareAt" optional hint="The higher price to show crossed out."><Input id="compareAt" {...input(single, "compareAtPrice")} /></Field>
            <Field label="SKU" htmlFor="sku" required hint="Your own code for this item. Must be unique."><Input id="sku" {...input(single, "sku")} /></Field>
            {single.id ? (
              <Field label="Stock" htmlFor="stock" hint={<StockLink v={single}>{canEdit ? "Change it in Inventory" : "See its history in Inventory"}</StockLink>}><Input id="stock" value={single.stock} disabled /></Field>
            ) : (
              <Field label="Stock" htmlFor="stock" required><Input id="stock" {...input(single, "stock")} /></Field>
            )}
            <Field label="Weight in grams" htmlFor="weight" optional hint="For shipping rates."><Input id="weight" {...input(single, "weightGrams")} /></Field>
          </div>
        )}

        {(canEdit || options.length > 0) && (
          <div className={single ? "space-y-3 border-t border-line-soft p-4" : "space-y-3 p-4 pt-3"}>
            {options.map((option, i) => (
              <OptionRow
                key={i}
                index={i}
                name={option.name}
                values={option.values}
                canEdit={canEdit}
                onRename={(name) => onChange({ options: options.map((o, n) => (n === i ? { ...o, name } : o)), variants })}
                onAdd={(v) => {
                  const next = addValue(value, i, v);
                  if (next.variants.length > MAX_VARIANTS) return `That would make ${next.variants.length} variants. A product can have up to ${MAX_VARIANTS}.`;
                  onChange(next);
                  return null;
                }}
                onRemoveValue={(v) => onChange(removeValue(value, i, v))}
                onRemove={() => onChange(removeOption(value, i))}
              />
            ))}
            {canEdit && options.length < MAX_OPTIONS && (
              <Button type="button" variant="secondary" size="sm" onClick={() => onChange(addOption(value))}>
                <Plus aria-hidden />{options.length ? "Add another option" : "Add options like size or colour"}
              </Button>
            )}
          </div>
        )}

        {options.length > 0 && (
          <div className="relative overflow-x-auto border-t border-line">
            <table className="w-full min-w-[660px] text-sm">
              <thead>
                <tr className="bg-canvas text-left text-xs text-muted">
                  <th className="px-4 py-2.5 align-top font-medium">Variant</th>
                  <th className="px-2 py-2.5 align-top font-medium">SKU</th>
                  <ColumnHead label="Price" onCopy={canEdit && variants.length > 1 ? () => copyFirst("price") : undefined} />
                  <ColumnHead label="Compare at" onCopy={canEdit && variants.length > 1 ? () => copyFirst("compareAtPrice") : undefined} />
                  <ColumnHead label="Stock" />
                  <ColumnHead label="Weight (g)" onCopy={canEdit && variants.length > 1 ? () => copyFirst("weightGrams") : undefined} />
                  <th className="w-12 px-3 py-2.5"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => {
                  const name = v.optionValues.filter(Boolean).join(" / ") || "New variant";
                  return (
                    <tr key={v.key} className="border-t border-line-soft">
                      <td className="px-4 py-2 font-medium">{name}</td>
                      <td className="px-2 py-2"><Input aria-label={`SKU for ${name}`} className="min-w-[130px]" {...input(v, "sku")} /></td>
                      <td className="px-2 py-2"><Input aria-label={`Price for ${name}`} className="w-24 text-right tabular-nums" {...input(v, "price")} /></td>
                      <td className="px-2 py-2"><Input aria-label={`Compare-at price for ${name}`} className="w-24 text-right tabular-nums" {...input(v, "compareAtPrice")} /></td>
                      <td className="px-2 py-2">
                        {v.id ? (
                          <StockLink v={v} className="block w-20 px-3 text-right tabular-nums" label={`Stock for ${name}: ${v.stock}. Open in Inventory`}>{v.stock}</StockLink>
                        ) : (
                          <Input aria-label={`Stock for ${name}`} className="w-20 text-right tabular-nums" {...input(v, "stock")} />
                        )}
                      </td>
                      <td className="px-2 py-2"><Input aria-label={`Weight for ${name}`} className="w-20 text-right tabular-nums" {...input(v, "weightGrams")} /></td>
                      <td className="px-3 py-2 text-right">
                        {canEdit && (
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${name}`} title={`Remove ${name}`} disabled={variants.length === 1} onClick={() => onChange({ options, variants: variants.filter((x) => x.key !== v.key) })}>
                            <Trash2 />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </fieldset>
    </Panel>
  );
}

/** Stock of a saved variant is changed in Inventory, where it gets a reason. In a new tab, so nothing typed here is lost. */
function StockLink({ v, className, label, children }: { v: VariantDraft; className?: string; label?: string; children: React.ReactNode }) {
  return (
    <Link href={`/catalog/inventory?q=${encodeURIComponent(v.savedSku ?? v.sku)}`} target="_blank" aria-label={label} title={label && "Open in Inventory"} className={cn("font-medium text-primary hover:underline", className)}>
      {children}
    </Link>
  );
}

function ColumnHead({ label, onCopy }: { label: string; onCopy?: () => void }) {
  return (
    <th className="whitespace-nowrap px-2 py-2.5 align-top font-medium">
      {label}
      {onCopy && (
        <button type="button" onClick={onCopy} className="block text-xs font-medium text-primary hover:underline" aria-label={`Copy the first ${label.toLowerCase()} to every variant`} title="Copy the first row to every variant">
          Copy down
        </button>
      )}
    </th>
  );
}

function OptionRow({ index, name, values, canEdit, onRename, onAdd, onRemoveValue, onRemove }: {
  index: number;
  name: string;
  values: string[];
  canEdit: boolean;
  onRename: (name: string) => void;
  /** Returns what's wrong, or null when the value was added. */
  onAdd: (value: string) => string | null;
  onRemoveValue: (value: string) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function add() {
    const value = draft.trim();
    if (!value) return;
    const error = values.some((v) => v.toLowerCase() === value.toLowerCase()) ? `${value} is already there.` : onAdd(value);
    setProblem(error);
    if (!error) setDraft("");
  }

  const label = name || `option ${index + 1}`;
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-control border border-line bg-canvas p-3">
      <Input aria-label={`Name of option ${index + 1}`} placeholder={["Size", "Colour", "Material"][index]} value={name} maxLength={40} onChange={(e) => onRename(e.target.value)} className="w-32" />
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {values.map((v) => (
            <span key={v} className="inline-flex h-9 items-center gap-1 rounded-control border border-line bg-surface pl-2.5 pr-1.5 text-sm">
              {v}
              {canEdit && values.length > 1 && (
                <button type="button" onClick={() => onRemoveValue(v)} aria-label={`Remove ${v} and its variants`} className="rounded p-0.5 text-muted hover:bg-sunken hover:text-ink"><X className="size-3.5" aria-hidden /></button>
              )}
            </span>
          ))}
          {canEdit && (
            <>
              <Input
                aria-label={`Add a value to ${label}`}
                placeholder={values.length ? "Add a value" : ["S", "Black", "Cotton"][index]}
                value={draft}
                maxLength={60}
                onChange={(e) => { setDraft(e.target.value); setProblem(null); }}
                // Enter adds the value instead of saving the whole product.
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
                onBlur={add}
                className="w-32"
              />
              <Button type="button" variant="ghost" size="sm" onClick={add}>Add</Button>
            </>
          )}
        </div>
        {problem && <p role="alert" className="mt-1.5 text-note text-danger">{problem}</p>}
      </div>
      {canEdit && <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${label}`} title={`Remove ${label}`}><Trash2 /></Button>}
    </div>
  );
}
