/**
 * Stock rules. Everything that changes stock goes through here or calls recordStock in the same
 * transaction, so the history always adds up to the number on the variant.
 */
import { Prisma, type StockReason } from "@prisma/client";
import { prisma } from "../prisma/prisma.js";

/** Variants with this many or fewer in stock count as "low", unless they have a level of their own. */
export const LOW_STOCK = 5;
export const MAX_STOCK = 1_000_000;

/** Low includes sold out. */
export const lowStockWhere = (): Prisma.ProductVariantWhereInput => ({
  OR: [{ stock: 0 }, { lowStockAt: null, stock: { lte: LOW_STOCK } }, { stock: { lte: prisma.productVariant.fields.lowStockAt } }],
});
export const isLow = (v: { stock: number; lowStockAt: number | null }) => v.stock === 0 || v.stock <= (v.lowStockAt ?? LOW_STOCK);

/**
 * Lock the products about to change stock, always in the same order so two changes can't block each other.
 * Touching updatedAt makes the product screen refuse a save that started before the change.
 */
export async function lockProducts(tx: Prisma.TransactionClient, productIds: string[]) {
  for (const id of [...new Set(productIds)].sort()) await tx.product.updateMany({ where: { id }, data: { updatedAt: new Date() } });
}

export interface StockChange {
  /** Null when the variant is being deleted. */
  variantId: string | null;
  /** Copied, so the history still makes sense after the product changes or is deleted. */
  title: string;
  sku: string;
  optionValues: string[];
  reason: StockReason;
  change: number;
  stockAfter: number;
  note?: string | null;
  orderId?: string | null;
  createdById: string;
}

/** Write history for stock that was just set. The products must be locked. */
export async function recordStock(tx: Prisma.TransactionClient, changes: StockChange[]) {
  if (changes.length) await tx.stockMovement.createMany({ data: changes.map((c) => ({ ...c, createdAt: new Date() })) });
}

/** Add to the stock (or take from it, below 0) and write the history. The product must be locked. */
export async function moveStock(
  tx: Prisma.TransactionClient,
  variantId: string,
  change: number,
  details: Pick<StockChange, "reason" | "note" | "orderId" | "createdById">,
): Promise<number> {
  const v = await tx.productVariant.update({
    where: { id: variantId },
    data: { stock: { increment: change } },
    select: { sku: true, stock: true, optionValues: true, product: { select: { title: true } } },
  });
  await recordStock(tx, [{ variantId, title: v.product.title, sku: v.sku, optionValues: v.optionValues, change, stockAfter: v.stock, ...details }]);
  return v.stock;
}

/** Units in orders that haven't left yet: already taken from the stock, but still on the shelf. */
export async function toShip(tx: Prisma.TransactionClient, variantIds: string[]): Promise<Map<string, number>> {
  const rows = await tx.orderItem.groupBy({
    by: ["variantId"],
    where: { variantId: { in: variantIds }, order: { fulfilment: "UNFULFILLED" } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.variantId!, r._sum.quantity ?? 0]));
}
