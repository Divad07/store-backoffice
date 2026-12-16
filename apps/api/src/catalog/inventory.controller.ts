import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { withDescendants } from "./groups.js";
import { LOW_STOCK, MAX_STOCK, isLow, lockProducts, lowStockWhere, moveStock, toShip } from "./stock.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["draft", "live"]).optional(),
  stock: z.enum(["low", "out"]).optional(),
  group: z.string().optional(),
  sort: z.enum(["product", "available"]).default("product"),
  dir: z.enum(["asc", "desc"]).default("asc"),
});

const units = z.number("Enter a whole number").int("Enter a whole number").min(0, "Enter 0 or more").max(MAX_STOCK, "Enter up to 1,000,000");
const some = units.min(1, "Enter 1 or more");
const note = z.string().trim().max(500, "Use 500 characters or fewer for the note").nullish().transform((v) => v || null);
const adjustSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add"), quantity: some, reason: z.enum(["received", "other"], "Choose a reason"), note }),
  z.object({ type: z.literal("remove"), quantity: some, reason: z.enum(["damaged", "lost", "other"], "Choose a reason"), note }),
  /** `quantity` is what is on the shelf. `onShelf` is the number the person saw when they started. */
  z.object({ type: z.literal("count"), quantity: units, onShelf: z.number().int(), note }),
]);

const include = {
  product: {
    select: {
      id: true, title: true, status: true,
      images: { select: { id: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1 },
    },
  },
} satisfies Prisma.ProductVariantInclude;
type Row = Prisma.ProductVariantGetPayload<{ include: typeof include }>;

const conflict = (code: string, message: string) => new ConflictException({ code, message });

async function findVariant(tx: Prisma.TransactionClient, id: string): Promise<Row> {
  const variant = await tx.productVariant.findUnique({ where: { id }, include });
  if (!variant) throw new NotFoundException({ code: "VARIANT_NOT_FOUND", message: "This variant doesn't exist any more." });
  return variant;
}

/** Add what isn't on the variant itself: units to ship and the latest change. */
async function toItems(rows: Row[]) {
  const ids = rows.map((v) => v.id);
  const [waiting, newest] = await Promise.all([
    toShip(prisma, ids),
    prisma.stockMovement.groupBy({ by: ["variantId"], where: { variantId: { in: ids } }, _max: { id: true } }),
  ]);
  const changes = await prisma.stockMovement.findMany({
    where: { id: { in: newest.flatMap((n) => n._max.id ?? []) } },
    select: { variantId: true, reason: true, change: true, createdAt: true },
  });
  const latest = new Map(changes.map(({ variantId, reason, ...c }) => [variantId, { ...c, reason: reason.toLowerCase() }]));
  return rows.map((v) => ({
    id: v.id,
    productId: v.product.id,
    title: v.product.title,
    status: v.product.status.toLowerCase(),
    imageId: v.product.images[0]?.id ?? null,
    optionValues: v.optionValues,
    sku: v.sku,
    /** What can still be sold. */
    available: v.stock,
    toShip: waiting.get(v.id) ?? 0,
    onShelf: v.stock + (waiting.get(v.id) ?? 0),
    low: isLow(v),
    /** Null = the store's usual level. */
    lowStockAt: v.lowStockAt,
    usualLowStockAt: LOW_STOCK,
    lastChange: latest.get(v.id) ?? null,
  }));
}

@Controller("catalog/inventory")
export class InventoryController {
  /** One row per variant. */
  @Get()
  @RequirePermission("catalog", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, stock, group, sort, dir } = parse(listSchema, query);
    const where: Prisma.ProductVariantWhereInput = {
      product: {
        ...(status ? { status: status === "live" ? "LIVE" : "DRAFT" } : {}),
        ...(group ? { groups: { some: { groupId: { in: await withDescendants(group) } } } } : {}),
      },
      AND: [
        stock === "out" ? { stock: 0 } : stock === "low" ? lowStockWhere() : {},
        q ? { OR: [{ sku: { contains: q, mode: "insensitive" } }, { product: { title: { contains: q, mode: "insensitive" } } }] } : {},
      ],
    };
    const byProduct = (d: Prisma.SortOrder): Prisma.ProductVariantOrderByWithRelationInput[] => [{ product: { title: d } }, { productId: "asc" }, { sortOrder: "asc" }, { id: "asc" }];
    const [total, rows] = await Promise.all([
      prisma.productVariant.count({ where }),
      prisma.productVariant.findMany({
        where,
        orderBy: sort === "available" ? [{ stock: dir }, ...byProduct("asc")] : byProduct(dir),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include,
      }),
    ]);
    return { items: await toItems(rows), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  @Get(":variantId")
  @RequirePermission("catalog", "view")
  async get(@Param("variantId") id: string) {
    return (await toItems([await findVariant(prisma, id)]))[0];
  }

  /** Every stock change of one variant, newest first. */
  @Get(":variantId/history")
  @RequirePermission("catalog", "view")
  async history(@Param("variantId") variantId: string, @Query() query: unknown) {
    const { page } = parse(z.object({ page: z.coerce.number().int().min(1).default(1) }), query);
    const pageSize = 20;
    await findVariant(prisma, variantId);
    const [total, rows] = await Promise.all([
      prisma.stockMovement.count({ where: { variantId } }),
      prisma.stockMovement.findMany({
        where: { variantId },
        orderBy: { id: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { createdBy: { select: { name: true } }, order: { select: { id: true, number: true } } },
      }),
    ]);
    const items = rows.map((m) => ({
      id: m.id,
      reason: m.reason.toLowerCase(),
      change: m.change,
      before: m.stockAfter - m.change,
      after: m.stockAfter,
      note: m.note,
      order: m.order,
      by: m.createdBy?.name ?? null,
      createdAt: m.createdAt,
    }));
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  @Post(":variantId/adjust")
  @HttpCode(200)
  @RequirePermission("catalog", "edit")
  async adjust(@Param("variantId") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(adjustSchema, body);
    const result = await prisma.$transaction(async (tx) => {
      await lockProducts(tx, [(await findVariant(tx, id)).productId]);
      // Read again now that nobody else can change it.
      const v = await findVariant(tx, id);
      let change = input.type === "remove" ? -input.quantity : input.quantity;
      if (input.type === "count") {
        const waiting = (await toShip(tx, [id])).get(id) ?? 0;
        // A new order in the meantime moves units to "to ship" but leaves the shelf alone, so the count still holds.
        if (v.stock + waiting !== input.onShelf) {
          throw conflict("STOCK_CHANGED", `The stock changed while you were counting: there should now be ${v.stock + waiting} on the shelf. Check your count and save again.`);
        }
        if (input.quantity < waiting) {
          throw conflict("COUNT_BELOW_ORDERS", `Orders that haven't left yet need ${waiting}, so the count can't be ${input.quantity}. Cancel an order first, or check the count.`);
        }
        change = input.quantity - waiting - v.stock;
      }
      if (v.stock + change < 0) throw conflict("NOT_ENOUGH_STOCK", `Only ${v.stock} available, so you can't remove ${input.quantity}.`);
      if (v.stock + change > MAX_STOCK) throw conflict("TOO_MUCH_STOCK", "Stock can be up to 1,000,000.");
      const reason = input.type === "count" ? ("COUNTED" as const) : (input.reason.toUpperCase() as "RECEIVED" | "DAMAGED" | "LOST" | "OTHER");
      // A count that matches is kept too: it shows when someone last checked.
      const after = await moveStock(tx, id, change, { reason, note: input.note, createdById: me.user.id });
      return { v, after, reason };
    });
    await audit({
      action: "STOCK_ADJUSTED",
      actorId: me.user.id,
      ...clientInfo(req.headers),
      targetId: result.v.productId,
      metadata: { name: result.v.product.title, sku: result.v.sku, from: result.v.stock, to: result.after, reason: result.reason.toLowerCase() },
    });
    return (await toItems([await findVariant(prisma, id)]))[0];
  }

  /** At or below which number this variant counts as low. Null = the store's usual level. */
  @Put(":variantId/low-stock-level")
  @RequirePermission("catalog", "edit")
  async setLevel(@Param("variantId") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { level } = parse(z.object({ level: units.nullable() }), body);
    const before = await findVariant(prisma, id);
    await prisma.productVariant.updateMany({ where: { id }, data: { lowStockAt: level } });
    if (before.lowStockAt !== level) {
      await audit({
        action: "LOW_STOCK_LEVEL_CHANGED",
        actorId: me.user.id,
        ...clientInfo(req.headers),
        targetId: before.productId,
        metadata: { name: before.product.title, sku: before.sku, from: before.lowStockAt ?? LOW_STOCK, to: level ?? LOW_STOCK },
      });
    }
    return (await toItems([await findVariant(prisma, id)]))[0];
  }
}
