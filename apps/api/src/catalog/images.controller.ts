import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Post, Put, Req, Res, StreamableFile } from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import { RequirePermission } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { deleteMedia, imageType, readMedia, saveMedia } from "./media.js";
import { findProduct } from "./products.js";

const MAX_IMAGES = 20;
const MAX_BYTES = 5 * 1024 * 1024;

const arrangeSchema = z.object({
  images: z
    .array(z.object({ id: z.string(), alt: z.string().trim().max(250, "Use 250 characters or fewer for the image description") }))
    .max(MAX_IMAGES),
});

/** Product images. Changes apply straight away, separately from saving the product. */
@Controller("catalog")
export class ImagesController {
  @Get("images/:id")
  @RequirePermission("catalog", "view")
  async file(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const image = await prisma.productImage.findUnique({ where: { id } });
    const data = image && (await readMedia(image.id));
    if (!image || !data) throw new NotFoundException({ code: "IMAGE_NOT_FOUND", message: "No such image" });
    // A new upload always gets a new id, so the file behind an id never changes.
    res.setHeader("Cache-Control", "private, max-age=3600");
    return new StreamableFile(data, { type: image.contentType });
  }

  /** The request body is the image file itself. */
  @Post("products/:id/images")
  @RequirePermission("catalog", "edit")
  async upload(@Param("id") productId: string, @Req() req: Request) {
    const data: unknown = req.body;
    const contentType = Buffer.isBuffer(data) ? imageType(data) : null;
    if (!Buffer.isBuffer(data) || !contentType) throw new BadRequestException({ code: "NOT_AN_IMAGE", message: "Use a JPG, PNG or WebP image." });
    if (data.length > MAX_BYTES) throw new BadRequestException({ code: "IMAGE_TOO_LARGE", message: "Use an image of 5 MB or less." });

    const product = await findProduct(prisma, productId);
    if (product.images.length >= MAX_IMAGES) throw new BadRequestException({ code: "TOO_MANY_IMAGES", message: `A product can have up to ${MAX_IMAGES} images.` });

    const image = await prisma.productImage.create({
      data: { productId, contentType, size: data.length, sortOrder: (product.images.at(-1)?.sortOrder ?? -1) + 1 },
    });
    try {
      await saveMedia(image.id, data);
    } catch (err) {
      await prisma.productImage.delete({ where: { id: image.id } });
      throw err;
    }
    return this.list(productId);
  }

  /** Save the order and the descriptions (alt text). */
  @Put("products/:id/images")
  @RequirePermission("catalog", "edit")
  async arrange(@Param("id") productId: string, @Body() body: unknown) {
    const { images } = parse(arrangeSchema, body);
    await prisma.$transaction(
      images.map(({ id, alt }, sortOrder) => prisma.productImage.updateMany({ where: { id, productId }, data: { alt, sortOrder } })),
    );
    return this.list(productId);
  }

  @Delete("images/:id")
  @RequirePermission("catalog", "edit")
  async remove(@Param("id") id: string) {
    const image = await prisma.productImage.findUnique({ where: { id } });
    if (!image) throw new NotFoundException({ code: "IMAGE_NOT_FOUND", message: "This image was already deleted." });
    await prisma.productImage.delete({ where: { id } });
    await deleteMedia([id]);
    return this.list(image.productId);
  }

  private list(productId: string) {
    return prisma.productImage.findMany({
      where: { productId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, alt: true, size: true },
    });
  }
}
