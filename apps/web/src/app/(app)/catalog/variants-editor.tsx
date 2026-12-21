"use client";

import { Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { addOption, addValue, formatPrice, removeOption, removeValue, type OptionsDraft, type VariantDraft } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { MoneyInput, Profit, SkuAndStock, WeightInput } from "./variant-panels";

const MAX_OPTIONS = 3;
const MAX_VARIANTS = 100;

const variantName = (v: VariantDraft) => v.optionValues.filter(Boolean).join(" / ") || "New variant";

/** Options (Size, Colour) and the variants they make. A row opens everything about that variant. */
export function VariantsEditor({ value, onChange, canEdit, currency }: { value: OptionsDraft; onChange: (next: OptionsDraft) => void; canEdit: boolean; currency: string }) {
  const { options, variants } = value;
  const [editing, setEditing] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // An unfinished option stops the save, so it stays in sight.
  const showOptions = canEdit && options.length > 0 && (editing || options.some((o) => !o.name.trim() || !o.values.length));
  const open = variants.find((v) => v.key === openKey);

  function add() {
    setEditing(true);
    onChange(addOption(value));
  }

  if (!canEdit && !options.length) return null;

  return (
    <Panel className="overflow-hidden">
      <PanelHeader
        className="items-center pb-4"
        title="Variants"
        action={canEdit && (
          // With options already there, it opens them: values can be added, and another option.
          <Button type="button" variant="plain" onClick={() => (options.length ? setEditing(!showOptions) : add())} aria-expanded={showOptions}>
            {showOptions ? "Done" : "Add options like size or color"}
          </Button>
        )}
      />

      {showOptions && (
        <div className="space-y-3 px-4 pb-4">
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
          {options.length < MAX_OPTIONS && <Button type="button" variant="secondary" size="sm" onClick={add}><Plus aria-hidden />Add another option</Button>}
        </div>
      )}

      {options.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-sunken text-left text-xs text-muted">
              <th className="px-3 py-2.5 font-medium">Variant</th>
              <th className="px-3 py-2.5 font-medium max-sm:hidden">SKU</th>
              <th className="px-3 py-2.5 font-medium">Price</th>
              <th className="px-3 py-2.5 text-right font-medium">Available</th>
            </tr>
          </thead>
          <tbody>
            {variants.map((v) => (
              // The button is there for the keyboard; its clicks reach the row.
              <tr key={v.key} onClick={() => setOpenKey(v.key)} className="cursor-pointer border-t border-line-soft hover:bg-sunken">
                <td className="px-3 py-2.5">
                  <button type="button" aria-haspopup="dialog" className="text-left font-medium hover:underline">{variantName(v)}</button>
                </td>
                <td className="break-all px-3 py-2.5 text-muted max-sm:hidden">{v.sku || <span className="text-danger">No SKU</span>}</td>
                <td className="px-3 py-2.5">{v.price.trim() ? (Number.isNaN(Number(v.price)) ? v.price : formatPrice(v.price, currency)) : <span className="text-danger">No price</span>}</td>
                <td className={cn("px-3 py-2.5 text-right", v.low && "text-danger")}>{v.stock}{v.low && <span className="sr-only"> (low)</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {open && (
        <VariantDialog
          v={open}
          canEdit={canEdit}
          currency={currency}
          onChange={(patch) => onChange({ options, variants: variants.map((v) => (v.key === open.key ? { ...v, ...patch } : v)) })}
          onRemove={variants.length > 1 ? () => { setOpenKey(null); onChange({ options, variants: variants.filter((v) => v.key !== open.key) }); } : undefined}
          onClose={() => setOpenKey(null)}
        />
      )}
    </Panel>
  );
}

/** Edits go straight into the product form, and are saved with it. */
function VariantDialog({ v, canEdit, currency, onChange, onRemove, onClose }: {
  v: VariantDraft;
  canEdit: boolean;
  currency: string;
  onChange: (patch: Partial<VariantDraft>) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const input = (field: "price" | "compareAtPrice" | "costPerItem" | "weightKg") => ({
    id: `variant-${field}`,
    disabled: !canEdit,
    value: v[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ [field]: e.target.value }),
  });
  return (
    <Dialog
      size="md"
      title={variantName(v)}
      description={canEdit ? "Changes are kept when you save the product." : undefined}
      onClose={onClose}
      footer={
        <>
          {canEdit && onRemove && <Button type="button" variant="danger" className="mr-auto" onClick={onRemove}>Remove variant</Button>}
          <Button type="button" onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Price" htmlFor="variant-price"><MoneyInput currency={currency} {...input("price")} /></Field>
        <Field label="Compare-at price" htmlFor="variant-compareAtPrice"><MoneyInput currency={currency} {...input("compareAtPrice")} /></Field>
        <Field label="Cost per item" htmlFor="variant-costPerItem" hint="Customers won't see this"><MoneyInput currency={currency} {...input("costPerItem")} /></Field>
        <Profit v={v} currency={currency} className="sm:pt-6" />
        <SkuAndStock id="variant" v={v} onChange={onChange} canEdit={canEdit} />
        <Field label="Weight" htmlFor="variant-weightKg"><WeightInput {...input("weightKg")} /></Field>
      </div>
    </Dialog>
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
