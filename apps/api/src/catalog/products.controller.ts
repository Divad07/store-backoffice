import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { withDescendants } from "./groups.js";
import { deleteMedia, readMedia, saveMedia } from "./media.js";
import { copyInput, currencyDigits, findProduct, moneyText, productSchema, rethrowUnique, salesChannel, saveProduct, storedChannel, toDetail, usedLabels } from "./products.js";
import { isLow, lockProducts, lowStockWhere, recordStock } from "./stock.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["draft", "live"]).optional(),
  stock: z.enum(["low", "out"]).optional(),
  group: z.string().optional(),
  channel: salesChannel.optional(),
  sort: z.enum(["updated", "title", "newest", "status", "price", "stock"]).default("updated"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
type Direction = Prisma.SortOrder | undefined;
const ORDER: Record<"updated" | "title" | "newest" | "status", (dir: Direction) => Prisma.ProductOrderByWithRelationInput[]> = {
  updated: (dir = "desc") => [{ updatedAt: dir }, { id: "asc" }],
  title: (dir = "asc") => [{ title: dir }, { id: "asc" }],
  newest: (dir = "desc") => [{ createdAt: dir }, { id: "asc" }],
  status: (dir = "asc") => [{ status: dir }, { title: "asc" }, { id: "asc" }],
};
const listInclude = {
  variants: { select: { sku: true, price: true, stock: true, lowStockAt: true } },
  images: { select: { id: true, alt: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1 },
  groups: { where: { group: { kind: "CATEGORY" } }, select: { group: { select: { name: true } } } },
} satisfies Prisma.ProductInclude;

/**
 * One page of products by lowest price or total stock. Both belong to the variants, so the database
 * adds those up first. Every product has a variant, so none is missed.
 */
async function byVariants(where: Prisma.ProductWhereInput, sort: "price" | "stock", dir: Prisma.SortOrder, skip: number, take: number) {
  const ranked = await prisma.productVariant.groupBy({
    by: ["productId"],
    where: { product: where },
    orderBy: [sort === "price" ? { _min: { price: dir } } : { _sum: { stock: dir } }, { productId: "asc" }],
    skip,
    take,
  });
  const ids = ranked.map((r) => r.productId);
  const found = new Map((await prisma.product.findMany({ where: { id: { in: ids } }, include: listInclude })).map((p) => [p.id, p]));
  return ids.flatMap((id) => found.get(id) ?? []);
}

@Controller("catalog/products")
export class ProductsController {
  @Get()
  @RequirePermission("catalog", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, stock, group, channel, sort, dir } = parse(listSchema, query);
    const where: Prisma.ProductWhereInput = {
      ...(status ? { status: status === "live" ? "LIVE" : "DRAFT" } : {}),
      ...(channel ? { channels: { has: storedChannel(channel) } } : {}),
      // Any variant counts. "Low" includes sold out, like "Running low" on the dashboard.
      ...(stock ? { variants: { some: stock === "out" ? { stock: 0 } : lowStockWhere() } } : {}),
      ...(group ? { groups: { some: { groupId: { in: await withDescendants(group) } } } } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { slug: { contains: q, mode: "insensitive" } },
              { variants: { some: { sku: { contains: q, mode: "insensitive" } } } },
              { vendor: { contains: q, mode: "insensitive" } },
              { tags: { has: q } },
            ],
          }
        : {}),
    };
    const skip = (page - 1) * pageSize;
    const [total, rows, digits] = await Promise.all([
      prisma.product.count({ where }),
      sort === "price" || sort === "stock"
        ? byVariants(where, sort, dir ?? "asc", skip, pageSize)
        : prisma.product.findMany({ where, orderBy: ORDER[sort](dir), skip, take: pageSize, include: listInclude }),
      currencyDigits(),
    ]);
    const items = rows.map((p) => {
      const prices = p.variants.map((v) => v.price).sort((a, b) => a.comparedTo(b));
      return {
        id: p.id,
        title: p.title,
        status: p.status.toLowerCase(),
        image: p.images[0] ?? null,
        sku: p.variants.length === 1 ? p.variants[0]!.sku : null,
        variantCount: p.variants.length,
        priceFrom: prices[0] ? moneyText(prices[0], digits) : null,
        priceTo: prices[0] ? moneyText(prices.at(-1)!, digits) : null,
        stock: p.variants.reduce((sum, v) => sum + v.stock, 0),
        outOfStock: p.variants.filter((v) => v.stock === 0).length,
        lowStock: p.variants.filter((v) => v.stock > 0 && isLow(v)).length,
        categories: p.groups.map((g) => g.group.name).sort(),
        updatedAt: p.updatedAt,
      };
    });
    return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /** Before ":id", which would take it for a product. */
  @Get("labels")
  @RequirePermission("catalog", "view")
  labels() {
    return usedLabels();
  }

  @Get(":id")
  @RequirePermission("catalog", "view")
  async get(@Param("id") id: string) {
    return toDetail(await findProduct(prisma, id), await currencyDigits());
  }

  @Post()
  @RequirePermission("catalog", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const digits = await currencyDigits();
    const input = parse(productSchema(digits), body);
    const actor = { actorId: me.user.id, ...clientInfo(req.headers) };
    const id = await prisma.$transaction((tx) => saveProduct(tx, null, input, digits, actor)).catch(rethrowUnique);
    await audit({ action: "PRODUCT_CREATED", ...actor, targetId: id, metadata: { name: input.title } });
    return toDetail(await findProduct(prisma, id), digits);
  }

  /** Adds several products to a sales channel, or takes them out of it. */
  @Post("channels")
  @HttpCode(200)
  @RequirePermission("catalog", "edit")
  async setChannel(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { ids, channel, listed } = parse(z.object({ ids: z.array(z.string()).min(1, "Choose at least one product").max(100), channel: salesChannel, listed: z.boolean() }), body);
    const value = storedChannel(channel);
    // In one statement, so two people changing different channels at once don't undo each other.
    // Products that are already right keep their updatedAt.
    const updated = listed
      ? await prisma.$executeRaw`UPDATE product SET channels = array_append(channels, ${value}::"OrderChannel"), "updatedAt" = ${new Date()}, "updatedById" = ${me.user.id} WHERE id = ANY(${ids}) AND NOT (${value}::"OrderChannel" = ANY(channels))`
      : await prisma.$executeRaw`UPDATE product SET channels = array_remove(channels, ${value}::"OrderChannel"), "updatedAt" = ${new Date()}, "updatedById" = ${me.user.id} WHERE id = ANY(${ids}) AND ${value}::"OrderChannel" = ANY(channels)`;
    if (updated) await audit({ action: "PRODUCTS_CHANNEL_CHANGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { channel, listed, count: updated } });
    return { updated };
  }

  /** A draft copy with its own SKUs, no stock, and copies of the images. */
  @Post(":id/duplicate")
  @RequirePermission("catalog", "edit")
  async duplicate(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const digits = await currencyDigits();
    const actor = { actorId: me.user.id, ...clientInfo(req.headers) };
    const source = await findProduct(prisma, id);
    const copyId = await prisma
      .$transaction(async (tx) => saveProduct(tx, null, await copyInput(tx, source, digits), digits, actor))
      .catch(rethrowUnique);
    for (const { id: from, alt, contentType, size, sortOrder } of source.images) {
      const data = await readMedia(from);
      if (!data) continue; // its file is gone, so there is nothing to copy
      const image = await prisma.productImage.create({ data: { productId: copyId, alt, contentType, size, sortOrder } });
      try {
        await saveMedia(image.id, data);
      } catch (err) {
        await prisma.productImage.delete({ where: { id: image.id } });
        throw err;
      }
    }
    const copy = await findProduct(prisma, copyId);
    await audit({ action: "PRODUCT_CREATED", ...actor, targetId: copyId, metadata: { name: copy.title } });
    return toDetail(copy, digits);
  }

  /** Save the whole product. `updatedAt` is the version the person was editing. */
  @Put(":id")
  @RequirePermission("catalog", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const digits = await currencyDigits();
    const input = parse(productSchema(digits), body);
    const { updatedAt } = parse(z.object({ updatedAt: z.iso.datetime() }), body);
    const actor = { actorId: me.user.id, ...clientInfo(req.headers) };
    await prisma
      .$transaction(async (tx) =>
        saveProduct(tx, { product: await findProduct(tx, id), expectedUpdatedAt: new Date(updatedAt) }, input, digits, actor),
      )
      .catch(rethrowUnique);
    await audit({ action: "PRODUCT_UPDATED", ...actor, targetId: id, metadata: { name: input.title } });
    return toDetail(await findProduct(prisma, id), digits);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("catalog", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const product = await prisma.$transaction(async (tx) => {
      await lockProducts(tx, [id]);
      const p = await findProduct(tx, id);
      await recordStock(tx, p.variants.filter((v) => v.stock).map((v) => ({
        variantId: null, title: p.title, sku: v.sku, optionValues: v.optionValues, reason: "REMOVED", change: -v.stock, stockAfter: 0, createdById: me.user.id,
      })));
      await tx.product.delete({ where: { id } });
      return p;
    });
    await deleteMedia(product.images.map((i) => i.id));
    await audit({
      action: "PRODUCT_DELETED",
      actorId: me.user.id,
      ...clientInfo(req.headers),
      targetId: id,
      metadata: { name: product.title, skus: product.variants.map((v) => v.sku) },
    });
  }
}
