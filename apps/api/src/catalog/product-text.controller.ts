import { BadRequestException, Body, Controller, HttpCode, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";
import { readThumbnail } from "./media.js";
import { aiConnected, limitReached, productTextSchema, writeImageTexts, writeProductText } from "./product-text.js";
import { findProduct } from "./products.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Suggests texts for a product and its images. It changes no product. */
@Controller("catalog")
export class ProductTextController {
  @Post("product-text")
  @HttpCode(200)
  @RequirePermission("catalog", "edit")
  async write(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(productTextSchema, body);
    await countRequest(me, req, input.title);
    return writeProductText(input);
  }

  /** Describes the images that have no description yet, all in one AI request. */
  @Post("products/:id/image-text")
  @HttpCode(200)
  @RequirePermission("catalog", "edit")
  async describe(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const product = await findProduct(prisma, id);
    const blank = product.images.filter((image) => !image.alt.trim());
    if (!blank.length) throw new BadRequestException({ code: "NOTHING_TO_DESCRIBE", message: "Every image already has a description." });

    const copies = await Promise.all(blank.map(async (image) => ({ id: image.id, data: await readThumbnail(image.id) })));
    const images = copies.flatMap(({ id, data }) => (data ? [{ id, data }] : []));
    if (!images.length) throw new BadRequestException({ code: "IMAGES_UNREADABLE", message: "The images couldn't be read. Upload them again, or write the descriptions yourself." });

    await countRequest(me, req, product.title, images.length);
    return writeImageTexts(product.title, images);
  }
}

/** Every request uses quota or credit, so it is counted before it is sent. The audit log is the counter. */
async function countRequest(me: StaffContext, req: Request, name: string, images?: number) {
  if (!aiConnected) return;
  const used = await prisma.auditLog.count({ where: { action: "PRODUCT_TEXT_REQUESTED", createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
  if (used >= config.AI_DAILY_LIMIT) throw limitReached(config.AI_DAILY_LIMIT);
  await audit({ action: "PRODUCT_TEXT_REQUESTED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { name, ...(images && { images }) } });
}
