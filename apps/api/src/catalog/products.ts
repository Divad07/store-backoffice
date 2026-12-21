/**
 * Product rules: what a valid product looks like and how it is saved.
 * The product screen and the CSV import both go through here, so they follow the same rules.
 */
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { isLow, MAX_STOCK, recordStock, type StockChange } from "./stock.js";

export const MAX_OPTIONS = 3;
export const MAX_VARIANTS = 100;
const MAX_TAGS = 20;
/** The channels that show products. Orders also come in by phone and in person. */
export const SALES_CHANNELS = ["online_store", "instagram"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];
export const salesChannel = z.enum(SALES_CHANNELS, "Sales channels are online_store and instagram");
export const storedChannel = (c: SalesChannel) => c.toUpperCase() as "ONLINE_STORE" | "INSTAGRAM";

export interface ProductOption {
  name: string;
  values: string[];
}

/** Who is making the change, for the audit log. */
export interface Actor {
  actorId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .slice(0, 100)
    .replace(/^-+|-+$/g, "");
}

export const slugField = z
  .string()
  .trim()
  .max(100, "Use 100 characters or fewer for the web address")
  .transform(slugify)
  .refine((v) => v !== "", "Use at least one letter or number in the web address");

// ---------- Money ----------

/** Decimal places the store currency uses: 2 for USD, 0 for JPY, 3 for KWD. */
export async function currencyDigits(): Promise<number> {
  const { currency } = await getStoreSettings();
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** Amounts travel as text ("12.50") so they never pick up floating point errors. */
export function moneyText(value: Prisma.Decimal, digits: number): string {
  return value.decimalPlaces() > digits ? value.toString() : value.toFixed(digits);
}

const moneyField = (digits: number, label: string) =>
  z
    .string(`Enter the ${label}`)
    .trim()
    .min(1, `Enter the ${label}`)
    .refine(
      (v) => v === "" || new RegExp(digits ? `^\\d{1,9}(\\.\\d{1,${digits}})?$` : "^\\d{1,9}$").test(v),
      `The ${label} must be a plain number${digits ? ` with up to ${digits} decimals, like ${(1234.5).toFixed(digits)}` : ", like 1234"}`,
    )
    .transform((v) => (/^\d+(\.\d+)?$/.test(v) ? new Prisma.Decimal(v).toFixed(digits) : v));

// ---------- Validation ----------

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `Use ${max} characters or fewer for the ${label}`).nullish().transform((v) => v || null);

const hasDuplicates = (list: string[]) => new Set(list.map((s) => s.toLowerCase())).size !== list.length;

export function productSchema(digits: number) {
  const variant = z.object({
    id: z.string().optional(),
    sku: z.string("Enter a SKU").trim().min(1, "Enter a SKU").max(64, "Use 64 characters or fewer for the SKU"),
    optionValues: z.array(z.string().trim()),
    price: moneyField(digits, "price"),
    compareAtPrice: z.preprocess((v) => (v === "" || v === undefined ? null : v), moneyField(digits, "compare-at price").nullable()),
    costPerItem: z.preprocess((v) => (v === "" || v === undefined ? null : v), moneyField(digits, "cost per item").nullable()),
    stock: z
      .number("Stock must be a whole number")
      .int("Stock must be a whole number")
      .min(0, "Stock can't be below 0")
      .max(MAX_STOCK, "Stock can be up to 1,000,000"),
    weightGrams: z
      .number("Weight must be a whole number of grams")
      .int("Weight must be a whole number of grams")
      .min(0, "Weight can't be below 0")
      .max(1_000_000, "Weight can be up to 1,000,000 g")
      .nullish()
      .transform((v) => v ?? null),
  });
  const option = z.object({
    name: z.string().trim().min(1, "Name every option, for example Size").max(40, "Use 40 characters or fewer for an option name"),
    values: z
      .array(z.string().trim().min(1, "Option values can't be empty").max(60, "Use 60 characters or fewer for an option value"))
      .min(1, "Add at least one value to every option")
      .max(MAX_VARIANTS, `An option can have up to ${MAX_VARIANTS} values`),
  });
  return z
    .object({
      title: z.string("Enter a title").trim().min(1, "Enter a title").max(200, "Use 200 characters or fewer for the title"),
      /** Left out on a new product = made from the title. */
      slug: slugField.optional(),
      description: z
        .string()
        .max(20_000, "Use 20,000 characters or fewer for the description")
        .default("")
        .transform((v) => v.replace(/\r\n?/g, "\n").trim()),
      status: z.enum(["draft", "live"], "Status must be draft or live"),
      seoTitle: optionalText(200, "SEO title"),
      seoDescription: optionalText(500, "SEO description"),
      vendor: optionalText(100, "vendor"),
      tags: z
        .array(z.string("Enter a tag").trim().min(1, "Enter a tag").max(40, "Use 40 characters or fewer for a tag").regex(/^[^|]*$/, "A tag can't contain |"))
        .max(MAX_TAGS, `A product can have up to ${MAX_TAGS} tags`)
        .default([])
        .transform((tags) => tags.filter((t, i) => tags.findIndex((other) => other.toLowerCase() === t.toLowerCase()) === i)),
      channels: z.array(salesChannel).default([...SALES_CHANNELS]).transform((list) => SALES_CHANNELS.filter((c) => list.includes(c))),
      options: z.array(option).max(MAX_OPTIONS, `A product can have up to ${MAX_OPTIONS} options`),
      variants: z
        .array(variant)
        .min(1, "A product needs at least one variant")
        .max(MAX_VARIANTS, `A product can have up to ${MAX_VARIANTS} variants`),
      /** Categories and collections. */
      groupIds: z.array(z.string()).max(100).default([]).transform((ids) => [...new Set(ids)].sort()),
    })
    .superRefine((p, ctx) => {
      const fail = (message: string, path: (string | number)[]) => ctx.addIssue({ code: "custom", message, path });
      if (hasDuplicates(p.options.map((o) => o.name))) fail("Two options have the same name", ["options"]);
      p.options.forEach((o, i) => {
        if (hasDuplicates(o.values)) fail(`${o.name} has the same value twice`, ["options", i]);
      });
      if (!p.options.length && p.variants.length > 1) fail("Add an option, such as Size, to have more than one variant", ["variants"]);

      const skus = new Set<string>();
      const combos = new Set<string>();
      p.variants.forEach((v, i) => {
        if (skus.has(v.sku)) fail(`SKU ${v.sku} is used twice`, ["variants", i, "sku"]);
        skus.add(v.sku);
        if (v.optionValues.length !== p.options.length || v.optionValues.some((value, n) => !p.options[n]!.values.includes(value))) {
          fail("Choose one value for every option", ["variants", i, "optionValues"]);
        } else {
          const key = JSON.stringify(v.optionValues);
          if (p.options.length && combos.has(key)) fail(`${v.optionValues.join(" / ")} is listed twice`, ["variants", i, "optionValues"]);
          combos.add(key);
        }
        if (v.compareAtPrice !== null && Number(v.compareAtPrice) <= Number(v.price)) {
          fail("The compare-at price must be higher than the price", ["variants", i, "compareAtPrice"]);
        }
      });
    });
}
export type ProductInput = z.output<ReturnType<typeof productSchema>>;

// ---------- Reading ----------

export const productInclude = {
  variants: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
  images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
  groups: { select: { groupId: true } },
} satisfies Prisma.ProductInclude;
export type FullProduct = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

/** A stored product in the same shape it is saved in. */
export function toInput(p: FullProduct, digits: number) {
  return {
    title: p.title,
    slug: p.slug,
    description: p.description,
    status: p.status === "LIVE" ? ("live" as const) : ("draft" as const),
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    vendor: p.vendor,
    tags: p.tags,
    channels: SALES_CHANNELS.filter((c) => p.channels.includes(storedChannel(c))),
    options: p.options as unknown as ProductOption[],
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      optionValues: v.optionValues,
      price: moneyText(v.price, digits),
      compareAtPrice: v.compareAtPrice && moneyText(v.compareAtPrice, digits),
      costPerItem: v.costPerItem && moneyText(v.costPerItem, digits),
      stock: v.stock,
      weightGrams: v.weightGrams,
    })),
    groupIds: p.groups.map((g) => g.groupId).sort(),
  };
}

export function toDetail(p: FullProduct, digits: number) {
  const input = toInput(p, digits);
  return {
    id: p.id,
    ...input,
    variants: input.variants.map((v, i) => ({ ...v, low: isLow(p.variants[i]!) })),
    images: p.images.map(({ id, alt, size }) => ({ id, alt, size })),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export async function findProduct(tx: Prisma.TransactionClient, id: string): Promise<FullProduct> {
  const product = await tx.product.findUnique({ where: { id }, include: productInclude });
  if (!product) throw new NotFoundException({ code: "PRODUCT_NOT_FOUND", message: "This product doesn't exist any more." });
  return product;
}

/** Vendors and tags in use, to suggest while typing. */
export async function usedLabels() {
  const [vendors, tags] = await Promise.all([
    prisma.product.findMany({ where: { vendor: { not: null } }, distinct: ["vendor"], select: { vendor: true }, orderBy: { vendor: "asc" } }),
    prisma.$queryRaw<{ tag: string; count: number }[]>`
      SELECT tag, COUNT(*)::int AS count FROM product, unnest(tags) AS tag GROUP BY tag ORDER BY lower(tag), tag`,
  ]);
  return { vendors: vendors.map((v) => v.vendor!), tags };
}

// ---------- Saving ----------

const conflict = (code: string, message: string) => new ConflictException({ code, message });

async function freeSlug(tx: Prisma.TransactionClient, title: string): Promise<string> {
  const base = slugify(title) || "product";
  const similar = await tx.product.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } });
  const taken = new Set(similar.map((p) => p.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/**
 * Create a product, or replace an existing one with `input`. Variants left out are removed.
 * Price changes are written to the audit log, and stock changes to the stock history, in the same transaction,
 * so none can be missed. Only an import may change the stock of a variant that exists: on the product screen that
 * belongs to Inventory, where it gets a reason.
 */
export async function saveProduct(
  tx: Prisma.TransactionClient,
  existing: { product: FullProduct; expectedUpdatedAt: Date } | null,
  input: ProductInput,
  digits: number,
  actor: Actor,
  from: "editor" | "import" = "editor",
): Promise<string> {
  const current = existing?.product;

  const slug = input.slug ?? current?.slug ?? (await freeSlug(tx, input.title));
  const slugOwner = await tx.product.findUnique({ where: { slug }, select: { id: true, title: true } });
  if (slugOwner && slugOwner.id !== current?.id) throw conflict("SLUG_TAKEN", `The web address "${slug}" is already used by ${slugOwner.title}.`);

  const skuOwner = await tx.productVariant.findFirst({
    where: { sku: { in: input.variants.map((v) => v.sku) }, ...(current ? { productId: { not: current.id } } : {}) },
    select: { sku: true, product: { select: { title: true } } },
  });
  if (skuOwner) throw conflict("SKU_TAKEN", `SKU ${skuOwner.sku} is already used by ${skuOwner.product.title}.`);

  if (input.groupIds.length) {
    const found = await tx.catalogGroup.count({ where: { id: { in: input.groupIds } } });
    if (found !== input.groupIds.length) {
      throw new BadRequestException({ code: "GROUP_NOT_FOUND", message: "A category or collection you chose was deleted. Reload the page and choose again." });
    }
  }

  const data = {
    title: input.title,
    slug,
    description: input.description,
    status: input.status === "live" ? ("LIVE" as const) : ("DRAFT" as const),
    seoTitle: input.seoTitle,
    seoDescription: input.seoDescription,
    vendor: input.vendor,
    tags: input.tags,
    channels: input.channels.map(storedChannel),
    options: input.options as unknown as Prisma.InputJsonValue,
    updatedById: actor.actorId,
  };

  let productId: string;
  if (current) {
    productId = current.id;
    // Matching on updatedAt refuses the save if someone else changed the product in the meantime.
    const { count } = await tx.product.updateMany({ where: { id: productId, updatedAt: existing.expectedUpdatedAt }, data });
    if (!count) throw conflict("PRODUCT_CHANGED", `Someone else changed ${current.title} while you were editing. Reload it to see their changes, then make yours again.`);
  } else {
    productId = (await tx.product.create({ data, select: { id: true } })).id;
  }

  // Variants
  const before = new Map((current?.variants ?? []).map((v) => [v.id, v]));
  const keptIds = input.variants.flatMap((v) => (v.id ? [v.id] : []));
  if (new Set(keptIds).size !== keptIds.length || keptIds.some((id) => !before.has(id))) {
    throw new BadRequestException({ code: "VARIANT_NOT_FOUND", message: "A variant you edited doesn't exist any more. Reload the page and try again." });
  }
  const stockChanges: StockChange[] = [];
  const stockChange = (variantId: string | null, v: { sku: string; optionValues: string[] }, reason: StockChange["reason"], change: number, stockAfter: number) => {
    if (change) stockChanges.push({ variantId, title: input.title, sku: v.sku, optionValues: v.optionValues, reason, change, stockAfter, createdById: actor.actorId });
  };
  for (const v of before.values()) if (!keptIds.includes(v.id)) stockChange(null, v, "REMOVED", -v.stock, 0);
  if (current) await tx.productVariant.deleteMany({ where: { productId, id: { notIn: keptIds } } });
  // SKUs are unique: park the ones that change first, so two variants can swap SKUs.
  for (const v of input.variants) {
    if (v.id && before.get(v.id)!.sku !== v.sku) await tx.productVariant.update({ where: { id: v.id }, data: { sku: `~moving~${v.id}` } });
  }
  const priceChanges: { sku: string; from: string; to: string }[] = [];
  const describe = (price: string, compareAt: string | null) => (compareAt ? `${price} (was ${compareAt})` : price);
  for (const [sortOrder, { id, ...v }] of input.variants.entries()) {
    const old = id ? before.get(id)! : null;
    if (!old) {
      const created = await tx.productVariant.create({ data: { ...v, productId, sortOrder }, select: { id: true } });
      stockChange(created.id, v, "OPENING", v.stock, v.stock);
      continue;
    }
    if (from === "editor" && old.stock !== v.stock) {
      throw new BadRequestException({ code: "STOCK_IN_INVENTORY", message: `Change the stock of ${old.sku} in Inventory, so the reason is kept.` });
    }
    stockChange(old.id, v, "IMPORTED", v.stock - old.stock, v.stock);
    const oldPrice = describe(moneyText(old.price, digits), old.compareAtPrice && moneyText(old.compareAtPrice, digits));
    const newPrice = describe(v.price, v.compareAtPrice);
    if (oldPrice !== newPrice) priceChanges.push({ sku: v.sku, from: oldPrice, to: newPrice });
    const oldCost = old.costPerItem && moneyText(old.costPerItem, digits);
    const same =
      oldPrice === newPrice && oldCost === v.costPerItem && old.sku === v.sku && old.stock === v.stock && old.weightGrams === v.weightGrams &&
      old.sortOrder === sortOrder && JSON.stringify(old.optionValues) === JSON.stringify(v.optionValues);
    if (!same) await tx.productVariant.update({ where: { id: old.id }, data: { ...v, sortOrder } });
  }

  await recordStock(tx, stockChanges);

  // Categories and collections
  const groupsBefore = (current?.groups ?? []).map((g) => g.groupId);
  const removed = groupsBefore.filter((id) => !input.groupIds.includes(id));
  const added = input.groupIds.filter((id) => !groupsBefore.includes(id));
  if (removed.length) await tx.productGroup.deleteMany({ where: { productId, groupId: { in: removed } } });
  if (added.length) await tx.productGroup.createMany({ data: added.map((groupId) => ({ productId, groupId })) });

  if (priceChanges.length) {
    await tx.auditLog.create({ data: { action: "PRICE_CHANGED", ...actor, targetId: productId, metadata: { name: input.title, prices: priceChanges } } });
  }
  return productId;
}

/**
 * What a copy of a product starts as: a draft with its own address and SKUs and no stock.
 * Its images are copied by the caller, because they are files.
 */
export async function copyInput(tx: Prisma.TransactionClient, product: FullProduct, digits: number): Promise<ProductInput> {
  const { slug: _, ...source } = toInput(product, digits);
  const title = `Copy of ${product.title}`.slice(0, 200).trim();
  // One ending for every variant, so the SKUs of the copy still read as a set.
  for (let n = 1; ; n++) {
    const ending = n === 1 ? "-COPY" : `-COPY-${n}`;
    const skus = source.variants.map((v) => `${v.sku.slice(0, 64 - ending.length)}${ending}`);
    if (new Set(skus).size !== skus.length) {
      throw new BadRequestException({ code: "SKU_TOO_LONG", message: "The SKUs of this product are too long to copy. Shorten them first." });
    }
    if (await tx.productVariant.count({ where: { sku: { in: skus } } })) continue;
    return { ...source, title, status: "draft", variants: source.variants.map(({ id: _id, ...v }, i) => ({ ...v, sku: skus[i]!, stock: 0 })) };
  }
}

/** Two people saving the same new SKU or address at once: the database refuses the second. */
export function rethrowUnique(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw conflict("ALREADY_USED", "A SKU or web address was just used by someone else. Check them and save again.");
  }
  throw err;
}
