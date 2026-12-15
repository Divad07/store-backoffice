import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { withDescendants } from "./groups.js";
import { deleteMedia } from "./media.js";
import { LOW_STOCK, currencyDigits, findProduct, moneyText, productSchema, rethrowUnique, saveProduct, toDetail } from "./products.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["draft", "live"]).optional(),
  stock: z.enum(["low", "out"]).optional(),
  group: z.string().optional(),
  sort: z.enum(["updated", "title", "newest"]).default("updated"),
});
const ORDER: Record<"updated" | "title" | "newest", Prisma.ProductOrderByWithRelationInput[]> = {
  updated: [{ updatedAt: "desc" }, { id: "asc" }],
  title: [{ title: "asc" }, { id: "asc" }],
  newest: [{ createdAt: "desc" }, { id: "asc" }],
};

@Controller("catalog/products")
export class ProductsController {
  @Get()
  @RequirePermission("catalog", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, stock, group, sort } = parse(listSchema, query);
    const where: Prisma.ProductWhereInput = {
      ...(status ? { status: status === "live" ? "LIVE" : "DRAFT" } : {}),
      // Any variant counts. "Low" includes sold out, like "Running low" on the dashboard.
      ...(stock ? { variants: { some: { stock: stock === "out" ? 0 : { lte: LOW_STOCK } } } } : {}),
      ...(group ? { groups: { some: { groupId: { in: await withDescendants(group) } } } } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { slug: { contains: q, mode: "insensitive" } },
              { variants: { some: { sku: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    };
    const [total, rows, digits] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: ORDER[sort],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          variants: { select: { sku: true, price: true, stock: true } },
          images: { select: { id: true, alt: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1 },
          groups: { where: { group: { kind: "CATEGORY" } }, select: { group: { select: { name: true } } } },
        },
      }),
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
        lowStock: p.variants.filter((v) => v.stock > 0 && v.stock <= LOW_STOCK).length,
        categories: p.groups.map((g) => g.group.name).sort(),
        updatedAt: p.updatedAt,
      };
    });
    return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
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
    const product = await findProduct(prisma, id);
    await prisma.product.delete({ where: { id } });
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
