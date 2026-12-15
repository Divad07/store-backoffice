import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Req, Res, StreamableFile } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { deleteMedia, readMedia, readUpload, saveMedia } from "../catalog/media.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { bannerSchema, changedConflict, fromDbStatus, toDbStatus, versionSchema } from "./content.js";

const orderSchema = z.object({ ids: z.array(z.string()).min(1).max(1000) });
const include = { image: { select: { id: true } } } satisfies Prisma.BannerInclude;

const toDetail = (b: Prisma.BannerGetPayload<{ include: typeof include }>) => ({
  id: b.id,
  title: b.title,
  text: b.text,
  buttonLabel: b.buttonLabel,
  buttonLink: b.buttonLink,
  imageId: b.image?.id ?? null,
  imageAlt: b.imageAlt,
  status: fromDbStatus(b.status),
  createdAt: b.createdAt,
  updatedAt: b.updatedAt,
});

/** Homepage banners, in the order the store shows them. */
@Controller("content")
export class BannersController {
  @Get("banners")
  @RequirePermission("content", "view")
  async list() {
    const rows = await prisma.banner.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include });
    return rows.map(toDetail);
  }

  @Get("banners/:id")
  @RequirePermission("content", "view")
  async get(@Param("id") id: string) {
    return toDetail(await this.find(id));
  }

  @Post("banners")
  @RequirePermission("content", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(bannerSchema, body);
    const last = await prisma.banner.aggregate({ _max: { sortOrder: true } });
    const banner = await prisma.banner.create({
      data: { ...input, status: toDbStatus(input.status), sortOrder: (last._max.sortOrder ?? -1) + 1, updatedById: me.user.id },
      include,
    });
    await audit({ action: "BANNER_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: banner.id, metadata: { name: banner.title, status: input.status } });
    return toDetail(banner);
  }

  @Put("banners/order")
  @HttpCode(204)
  @RequirePermission("content", "edit")
  async order(@Body() body: unknown) {
    const { ids } = parse(orderSchema, body);
    // Plain SQL leaves updatedAt alone: moving a banner must not block someone who is editing it.
    await prisma.$transaction(ids.map((id, i) => prisma.$executeRaw`UPDATE "banner" SET "sortOrder" = ${i} WHERE "id" = ${id}`));
  }

  /** Save the banner, except its image. `updatedAt` is the version the person was editing. */
  @Put("banners/:id")
  @RequirePermission("content", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(bannerSchema, body);
    const { updatedAt } = parse(versionSchema, body);
    const current = await this.find(id);
    const { count } = await prisma.banner.updateMany({
      where: { id, updatedAt: new Date(updatedAt) },
      data: { ...input, status: toDbStatus(input.status), updatedById: me.user.id },
    });
    if (!count) throw changedConflict(current.title);
    await audit({ action: "BANNER_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: input.title, status: input.status } });
    return toDetail(await this.find(id));
  }

  @Delete("banners/:id")
  @HttpCode(204)
  @RequirePermission("content", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const banner = await this.find(id);
    await prisma.banner.deleteMany({ where: { id } });
    if (banner.image) await deleteMedia([banner.image.id]);
    await audit({ action: "BANNER_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: banner.title } });
  }

  // ---------- Image: applies straight away, separately from saving the banner ----------

  @Get("images/:id")
  @RequirePermission("content", "view")
  async file(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const image = await prisma.bannerImage.findUnique({ where: { id } });
    const data = image && (await readMedia(image.id));
    if (!image || !data) throw new NotFoundException({ code: "IMAGE_NOT_FOUND", message: "No such image" });
    // A new upload always gets a new id, so the file behind an id never changes.
    res.setHeader("Cache-Control", "private, max-age=3600");
    return new StreamableFile(data, { type: image.contentType });
  }

  /** The request body is the image file itself. Replaces the image the banner had. */
  @Put("banners/:id/image")
  @RequirePermission("content", "edit")
  async upload(@Param("id") bannerId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { data, contentType } = readUpload(req.body);
    const banner = await this.find(bannerId);
    const image = await prisma.$transaction(async (tx) => {
      await tx.bannerImage.deleteMany({ where: { bannerId } });
      const created = await tx.bannerImage.create({ data: { bannerId, contentType, size: data.length } });
      await saveMedia(created.id, data); // if this fails, the old image stays
      return created;
    });
    if (banner.image) await deleteMedia([banner.image.id]);
    await this.auditImage(banner, "replaced", me, req);
    return { imageId: image.id };
  }

  @Delete("banners/:id/image")
  @HttpCode(204)
  @RequirePermission("content", "edit")
  async removeImage(@Param("id") bannerId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const banner = await this.find(bannerId);
    if (!banner.image) return;
    await prisma.bannerImage.deleteMany({ where: { id: banner.image.id } });
    await deleteMedia([banner.image.id]);
    await this.auditImage(banner, "removed", me, req);
  }

  private auditImage(banner: { id: string; title: string }, image: "replaced" | "removed", me: StaffContext, req: Request) {
    return audit({ action: "BANNER_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: banner.id, metadata: { name: banner.title, image } });
  }

  private async find(id: string) {
    const banner = await prisma.banner.findUnique({ where: { id }, include });
    if (!banner) throw new NotFoundException({ code: "BANNER_NOT_FOUND", message: "This banner doesn't exist any more." });
    return banner;
  }
}
