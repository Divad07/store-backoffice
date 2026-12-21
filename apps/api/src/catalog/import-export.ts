/**
 * CSV import and export: one row per variant, rows with the same slug are one product.
 *
 * - Products are matched by slug, variants by SKU. New ones are created.
 * - Nothing is ever deleted: products and variants that aren't in the file stay as they are.
 * - A column that isn't in the file leaves that field alone; an empty cell clears it
 *   (an empty status keeps the current one).
 * - All or nothing: a file with any error changes nothing.
 */
import { prisma } from "../prisma/prisma.js";
import { parseCsv, toCsv } from "./csv.js";
import {
  MAX_OPTIONS,
  currencyDigits,
  productInclude,
  productSchema,
  slugify,
  toInput,
  type FullProduct,
  type ProductInput,
  type ProductOption,
} from "./products.js";

const OPTION_NUMBERS = Array.from({ length: MAX_OPTIONS }, (_, i) => i + 1);
const OPTION_COLUMNS = OPTION_NUMBERS.flatMap((n) => [`option${n}_name`, `option${n}_value`]);
const COLUMNS = [
  "slug", "title", "description", "status", "categories", "collections", "vendor", "tags", "channels", ...OPTION_COLUMNS,
  "sku", "price", "compare_at_price", "cost_per_item", "stock", "weight_grams", "seo_title", "seo_description",
];
const MAX_ROWS = 10_000;

// ---------- Export ----------

export async function exportCsv(): Promise<string> {
  const [products, groups, digits] = await Promise.all([
    prisma.product.findMany({ include: productInclude, orderBy: [{ title: "asc" }, { id: "asc" }] }),
    prisma.catalogGroup.findMany(),
    currencyDigits(),
  ]);
  const rows: (string | number | null)[][] = [COLUMNS];
  for (const product of products) {
    const p = toInput(product, digits);
    const slugs = (kind: string) => groups.filter((g) => g.kind === kind && p.groupIds.includes(g.id)).map((g) => g.slug).sort().join("|");
    for (const v of p.variants) {
      rows.push([
        p.slug, p.title, p.description, p.status, slugs("CATEGORY"), slugs("COLLECTION"), p.vendor, p.tags.join("|"), p.channels.join("|"),
        ...OPTION_NUMBERS.flatMap((n) => [p.options[n - 1]?.name ?? "", v.optionValues[n - 1] ?? ""]),
        v.sku, v.price, v.compareAtPrice, v.costPerItem, v.stock, v.weightGrams, p.seoTitle, p.seoDescription,
      ]);
    }
  }
  return toCsv(rows);
}

/** Headings and one example product, for people starting from an empty sheet. */
export async function templateCsv(): Promise<string> {
  const price = (12).toFixed(await currencyDigits());
  const row = (size: string) => [
    "classic-tee", "Classic tee", "Soft cotton tee", "draft", "", "", "", "", "online_store|instagram", "Size", size, "", "", "", "",
    `TEE-${size}`, price, "", "", 10, 180, "", "",
  ];
  return toCsv([COLUMNS, row("S"), row("M")]);
}

// ---------- Import ----------

export interface ImportPlan {
  /** Decimal places of the store currency the file was checked against. */
  digits: number;
  errors: { row: number | null; message: string }[];
  ignoredColumns: string[];
  unchanged: number;
  changes: { title: string; isNew: boolean; rows: number; newVariants: number; existing: FullProduct | null; input: ProductInput }[];
}

interface Row {
  row: number;
  /** Undefined when the file doesn't have the column. */
  get: (column: string) => string | undefined;
}

export async function planImport(text: string): Promise<ImportPlan> {
  const digits = await currencyDigits();
  const plan: ImportPlan = { digits, errors: [], ignoredColumns: [], unchanged: 0, changes: [] };
  const fail = (row: number | null, message: string) => plan.errors.push({ row, message });

  if (text.includes("�")) {
    fail(null, "Some letters in this file can't be read. In Excel, save it as “CSV UTF-8 (Comma delimited)”.");
    return plan;
  }
  let records: ReturnType<typeof parseCsv>;
  try {
    records = parseCsv(text);
  } catch (err) {
    fail(null, (err as Error).message);
    return plan;
  }

  // Headings
  const header = (records[0]?.cells ?? []).map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  const twice = header.find((h, i) => h && header.indexOf(h) !== i);
  plan.ignoredColumns = header.filter((h) => h && !COLUMNS.includes(h));
  if (twice) fail(1, `The column ${twice} is there twice.`);
  if (!header.includes("sku")) fail(1, "The file needs a sku column.");
  if (!header.includes("slug") && !header.includes("title")) fail(1, "The file needs a slug or a title column.");
  if (records.length < 2) fail(null, "The file has no products in it.");
  if (records.length - 1 > MAX_ROWS) fail(null, `The file has more than ${MAX_ROWS.toLocaleString("en")} rows. Split it into smaller files.`);
  if (plan.errors.length) return plan;

  // Rows → products
  const products = new Map<string, Row[]>();
  const skuRows = new Map<string, number>();
  for (const { row, cells } of records.slice(1)) {
    const get = (column: string) => (header.includes(column) ? cells[header.indexOf(column)] ?? "" : undefined);
    const slug = slugify(get("slug") || get("title") || "");
    const sku = get("sku");
    if (!slug) fail(row, "Enter a slug or a title.");
    else if (!sku) fail(row, "Enter a SKU.");
    else if (skuRows.has(sku)) fail(row, `SKU ${sku} is already on row ${skuRows.get(sku)}.`);
    else {
      skuRows.set(sku, row);
      const rows = products.get(slug);
      if (rows) rows.push({ row, get });
      else products.set(slug, [{ row, get }]);
    }
  }

  const [existing, skuOwners, groups] = await Promise.all([
    prisma.product.findMany({ where: { slug: { in: [...products.keys()] } }, include: productInclude }),
    prisma.productVariant.findMany({
      where: { sku: { in: [...skuRows.keys()] } },
      select: { sku: true, product: { select: { slug: true, title: true } } },
    }),
    prisma.catalogGroup.findMany(),
  ]);
  const bySlug = new Map(existing.map((p) => [p.slug, p]));
  const ownerOf = new Map(skuOwners.map((v) => [v.sku, v.product]));
  const schema = productSchema(digits);

  for (const [slug, rows] of products) {
    const errorsBefore = plan.errors.length;
    const firstRow = rows[0]!.row;
    const current = bySlug.get(slug) ?? null;
    const base = current && toInput(current, digits);

    // Product-level cells: the same on every row, or filled in on just some of them.
    const shared: Record<string, string | undefined> = {};
    for (const column of COLUMNS) {
      if (!header.includes(column) || /_value$|^(slug|sku|price|compare_at_price|cost_per_item|stock|weight_grams)$/.test(column)) continue;
      const filled = rows.filter((r) => r.get(column));
      shared[column] = filled[0]?.get(column) ?? "";
      const other = filled.find((r) => r.get(column) !== shared[column]);
      if (other) fail(other.row, `${column} is different from row ${filled[0]!.row}, but both rows are the product ${slug}.`);
    }

    const groupIds = (["CATEGORY", "COLLECTION"] as const).flatMap((kind) => {
      const value = shared[kind === "CATEGORY" ? "categories" : "collections"];
      const ofKind = groups.filter((g) => g.kind === kind);
      if (value === undefined) return ofKind.filter((g) => base?.groupIds.includes(g.id)).map((g) => g.id);
      return value.split("|").map((s) => s.trim()).filter(Boolean).flatMap((name) => {
        const group = ofKind.find((g) => g.slug === slugify(name));
        if (!group) fail(firstRow, `There is no ${kind.toLowerCase()} with the web address "${name}". Create it first.`);
        return group ? [group.id] : [];
      });
    });

    // Options: names from the file when it has them, otherwise the product's own.
    const hasOptions = OPTION_COLUMNS.some((c) => header.includes(c));
    const optionNumbers = OPTION_NUMBERS.filter((n) => shared[`option${n}_name`]);
    const baseNames = (base?.options ?? []).map((o) => o.name);
    const names = hasOptions ? optionNumbers.map((n) => shared[`option${n}_name`]!) : baseNames;

    const variants: (Omit<ProductInput["variants"][number], "id"> & { id?: string; row: number | null })[] = (base?.variants ?? []).map((v) => ({ ...v, row: null }));
    if (variants.some((v) => !skuRows.has(v.sku)) && names.join("\n") !== baseNames.join("\n")) {
      fail(firstRow, `${base!.title} has the options ${baseNames.join(", ") || "(none)"}. To change them in a file, include all ${variants.length} of its variants.`);
      continue;
    }

    let newVariants = 0;
    for (const { row, get } of rows) {
      const sku = get("sku")!;
      const owner = ownerOf.get(sku);
      if (owner && owner.slug !== slug) {
        fail(row, `SKU ${sku} is already used by ${owner.title}.`);
        continue;
      }
      const old = variants.find((v) => v.sku === sku);
      const whole = (column: string, label: string, fallback: number | null): number | null => {
        const value = get(column);
        if (value === undefined) return fallback;
        if (value === "") return null;
        if (!/^\d{1,9}$/.test(value)) fail(row, `${label} must be a whole number, not "${value}".`);
        return Number(value) || 0;
      };
      if (get("stock") === "") fail(row, "Enter the stock (0 if there is none).");
      const next = {
        id: old?.id,
        sku,
        optionValues: hasOptions ? optionNumbers.map((n) => get(`option${n}_value`) ?? "") : old?.optionValues ?? names.map(() => ""),
        price: get("price") ?? old?.price ?? "",
        compareAtPrice: get("compare_at_price") ?? old?.compareAtPrice ?? null,
        costPerItem: get("cost_per_item") ?? old?.costPerItem ?? null,
        stock: whole("stock", "Stock", old?.stock ?? 0) ?? 0,
        weightGrams: whole("weight_grams", "Weight", old?.weightGrams ?? null),
        row,
      };
      if (next.optionValues.includes("")) {
        fail(row, `Enter a value for ${names.filter((_, i) => !next.optionValues[i]).join(" and ")}.`);
        continue;
      }
      if (old) Object.assign(old, next);
      else {
        variants.push(next);
        newVariants++;
      }
    }

    // Values keep the product's order; new ones go last.
    const options: ProductOption[] = names.map((name, i) => {
      const known = base?.options.find((o) => o.name === name)?.values ?? [];
      return { name, values: [...new Set([...known, ...variants.map((v) => v.optionValues[i]!)])] };
    });
    if (plan.errors.length > errorsBefore) continue;

    const parsed = schema.safeParse({
      title: shared.title ?? base?.title ?? "",
      slug,
      description: shared.description ?? base?.description,
      status: shared.status?.toLowerCase() || base?.status || "draft",
      seoTitle: shared.seo_title ?? base?.seoTitle,
      seoDescription: shared.seo_description ?? base?.seoDescription,
      vendor: shared.vendor ?? base?.vendor,
      tags: shared.tags?.split("|").map((t) => t.trim()).filter(Boolean) ?? base?.tags,
      channels: shared.channels?.split("|").map((c) => c.trim().toLowerCase().replace(/[\s-]+/g, "_")).filter(Boolean) ?? base?.channels,
      options,
      variants,
      groupIds,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const variant = issue.path[0] === "variants" ? variants[issue.path[1] as number] : undefined;
        const where = variant && variant.row === null ? ` (SKU ${variant.sku}, not in the file)` : "";
        fail(variant?.row ?? firstRow, `${issue.message}${where}.`);
      }
      continue;
    }
    const before = base && schema.safeParse(base);
    if (before?.success && JSON.stringify(before.data) === JSON.stringify(parsed.data)) plan.unchanged++;
    else plan.changes.push({ title: parsed.data.title, isNew: !current, rows: rows.length, newVariants, existing: current, input: parsed.data });
  }
  plan.errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
  return plan;
}
