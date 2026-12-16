import { ApiError } from "./api";

export interface Group {
  id: string;
  kind: "category" | "collection";
  name: string;
  slug: string;
  parentId: string | null;
  productCount: number;
}
export interface ProductImage { id: string; alt: string; size: number }
export interface ProductOption { name: string; values: string[] }
export interface Variant {
  id?: string;
  sku: string;
  optionValues: string[];
  price: string;
  compareAtPrice: string | null;
  stock: number;
  weightGrams: number | null;
}
export interface Product {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: "draft" | "live";
  seoTitle: string | null;
  seoDescription: string | null;
  options: ProductOption[];
  variants: Variant[];
  groupIds: string[];
  images: ProductImage[];
  createdAt: string;
  updatedAt: string;
}

export const imageUrl = (id: string) => `/api/catalog/images/${id}`;

/** A price with the currency's own number of decimals: $12.50, ¥1,200. */
export function formatPrice(value: string | null, currency: string) {
  return value === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Number(value));
}

/** Turn the API's "variants.2.price: …" into "Variant 3: …". */
export function catalogError(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.code !== "VALIDATION_ERROR") return err.message;
  return err.message
    .split("; ")
    .map((m) => m.replace(/^variants\.(\d+)\.[\w.]+: /, (_, n) => `Variant ${Number(n) + 1}: `).replace(/^[\w.]+: /, ""))
    .join(". ");
}

/** Categories in tree order with their depth, for indented lists. */
export function groupTree(groups: Group[], parentId: string | null = null, depth = 0): { group: Group; depth: number }[] {
  return groups
    .filter((g) => g.kind === "category" && g.parentId === parentId)
    .flatMap((group) => [{ group, depth }, ...groupTree(groups, group.id, depth + 1)]);
}

// ---------- Editing options and variants ----------

/** A variant while it is being edited: numbers stay text until saved. */
export interface VariantDraft {
  key: string;
  id?: string;
  /** The SKU Inventory knows it by, while another one is typed here. */
  savedSku?: string;
  sku: string;
  optionValues: string[];
  price: string;
  compareAtPrice: string;
  stock: string;
  weightGrams: string;
}
export interface OptionsDraft {
  options: ProductOption[];
  variants: VariantDraft[];
}

let nextKey = 0;
export const newKey = () => `v${++nextKey}`;

export const emptyVariant = (): VariantDraft => ({ key: newKey(), sku: "", optionValues: [], price: "", compareAtPrice: "", stock: "0", weightGrams: "" });

const shortCode = (value: string) => {
  const code = value.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
  return code.length <= 4 ? code : code.slice(0, 3);
};

/** Suggest a SKU from a similar variant: TEE-S with S → M becomes TEE-M. */
function suggestSku(from: string, oldValue: string, newValue: string, used: Set<string>): string {
  if (!from) return "";
  const parts = from.split("-");
  const at = oldValue ? parts.lastIndexOf(shortCode(oldValue)) : -1;
  if (at > 0) parts[at] = shortCode(newValue);
  else parts.push(shortCode(newValue));
  const base = parts.join("-");
  let sku = base;
  for (let n = 2; used.has(sku); n++) sku = `${base}-${n}`;
  used.add(sku);
  return sku;
}

const sameValues = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function withoutRepeats(variants: VariantDraft[]) {
  return variants.filter((v, i) => variants.findIndex((other) => sameValues(other.optionValues, v.optionValues)) === i);
}

export function addOption({ options, variants }: OptionsDraft): OptionsDraft {
  return {
    options: [...options, { name: "", values: [] }],
    variants: variants.map((v) => ({ ...v, optionValues: [...v.optionValues, ""] })),
  };
}

/** Variants that only differed in the removed option become one: the first is kept. */
export function removeOption({ options, variants }: OptionsDraft, index: number): OptionsDraft {
  return {
    options: options.filter((_, i) => i !== index),
    variants: withoutRepeats(variants.map((v) => ({ ...v, optionValues: v.optionValues.filter((_, i) => i !== index) }))),
  };
}

/** The first value goes to the variants already there; later values add a variant for every combination. */
export function addValue({ options, variants }: OptionsDraft, index: number, value: string): OptionsDraft {
  const option = options[index]!;
  const nextOptions = options.map((o, i) => (i === index ? { ...o, values: [...o.values, value] } : o));
  const place = (v: VariantDraft) => v.optionValues.map((old, i) => (i === index ? value : old));
  if (!option.values.length) {
    // Variants that are already saved keep their SKU; only new ones get a longer suggestion.
    const sku = (v: VariantDraft) => (v.sku && !v.id ? `${v.sku}-${shortCode(value)}` : v.sku);
    return { options: nextOptions, variants: variants.map((v) => ({ ...v, optionValues: place(v), sku: sku(v) })) };
  }

  const used = new Set(variants.map((v) => v.sku));
  const added = withoutRepeats(variants.map((v) => ({ ...v, optionValues: place(v) }))).map((v) => {
    const source = variants.find((s) => s.key === v.key)!;
    return { ...v, key: newKey(), id: undefined, savedSku: undefined, stock: "0", sku: suggestSku(source.sku, source.optionValues[index]!, value, used) };
  });
  return { options: nextOptions, variants: sortVariants(nextOptions, [...variants, ...added]) };
}

/** Removes the value and its variants. The last variant always stays, moved to another value. */
export function removeValue({ options, variants }: OptionsDraft, index: number, value: string): OptionsDraft {
  const values = options[index]!.values.filter((v) => v !== value);
  const kept = variants.filter((v) => v.optionValues[index] !== value);
  return {
    options: options.map((o, i) => (i === index ? { ...o, values } : o)),
    variants: kept.length
      ? kept
      : withoutRepeats(variants.map((v) => ({ ...v, optionValues: v.optionValues.map((old, i) => (i === index ? values[0] ?? "" : old)) }))),
  };
}

function sortVariants(options: ProductOption[], variants: VariantDraft[]) {
  const rank = (v: VariantDraft) => v.optionValues.map((value, i) => options[i]!.values.indexOf(value));
  return [...variants].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    const i = x.findIndex((n, at) => n !== y[at]);
    return i < 0 ? 0 : x[i]! - y[i]!;
  });
}
