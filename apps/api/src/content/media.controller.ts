import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, Res, StreamableFile } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { deleteMedia, readMedia, readThumbnail, readUpload, saveMedia } from "../catalog/media.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { findMediaUses, usedMediaIds } from "./media-library.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
  q: z.string().trim().max(200).optional(),
  show: z.enum(["unused", "undescribed"]).optional(),
  sort: z.enum(["newest", "oldest", "name", "largest"]).default("newest"),
});
const ORDER: Record<z.output<typeof listSchema>["sort"], Prisma.MediaOrderByWithRelationInput[]> = {
  newest: [{ createdAt: "desc" }, { id: "asc" }],
  oldest: [{ createdAt: "asc" }, { id: "asc" }],
  name: [{ name: "asc" }, { id: "asc" }],
  largest: [{ size: "desc" }, { id: "asc" }],
};
const deleteSchema = z.object({ ids: z.array(z.string()).min(1).max(1000).transform((ids) => [...new Set(ids)]) });
const uploadSchema = z.object({ name: z.string().trim().max(200).default("").transform((v) => v || "Image") });
const updateSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(200, "Use 200 characters or fewer for the name"),
  alt: z.string().trim().max(250, "Use 250 characters or fewer for the image description"),
});
const select = { id: true, name: true, alt: true, size: true, createdAt: true } satisfies Prisma.MediaSelect;

/** The media library: images that pages and blog posts can share. */
@Controller("content/media")
export class MediaController {
  @Get()
  @RequirePermission("content", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, show, sort } = parse(listSchema, query);
    const used = await usedMediaIds();
    const unused: Prisma.MediaWhereInput = { id: { notIn: used } };
    const undescribed: Prisma.MediaWhereInput = { alt: "" };
    const where: Prisma.MediaWhereInput = {
      ...(show === "unused" ? unused : show === "undescribed" ? undescribed : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { alt: { contains: q, mode: "insensitive" } }] } : {}),
    };
    const [total, items, all, unusedCount, undescribedCount] = await Promise.all([
      prisma.media.count({ where }),
      prisma.media.findMany({ where, select, orderBy: ORDER[sort], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.media.aggregate({ _count: true, _sum: { size: true } }),
      prisma.media.count({ where: unused }),
      prisma.media.count({ where: undescribed }),
    ]);
    const usedSet = new Set(used);
    return {
      items: items.map((m) => ({ ...m, used: usedSet.has(m.id) })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      /** The whole library, whatever the filters. */
      library: { count: all._count, bytes: all._sum.size ?? 0, unused: unusedCount, undescribed: undescribedCount },
    };
  }

  @Get(":id")
  @RequirePermission("content", "view")
  async get(@Param("id") id: string) {
    return { ...(await this.find(id)), uses: await findMediaUses(id) };
  }

  @Get(":id/file")
  @RequirePermission("content", "view")
  async file(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const media = await prisma.media.findUnique({ where: { id } });
    const data = media && (await readMedia(media.id));
    if (!media || !data) throw new NotFoundException({ code: "IMAGE_NOT_FOUND", message: "No such image" });
    // The file behind an id never changes.
    res.setHeader("Cache-Control", "private, max-age=3600");
    return new StreamableFile(data, { type: media.contentType });
  }

  /** A small copy, so a grid of photos loads quickly. */
  @Get(":id/thumb")
  @RequirePermission("content", "view")
  async thumb(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const media = await prisma.media.findUnique({ where: { id }, select: { id: true } });
    const data = media && (await readThumbnail(media.id));
    if (!data) return this.file(id, res);
    res.setHeader("Cache-Control", "private, max-age=3600");
    return new StreamableFile(data, { type: "image/webp" });
  }

  /** Delete several images. The ones still in use are kept and counted. */
  @Post("delete")
  @HttpCode(200)
  @RequirePermission("content", "edit")
  async removeMany(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { ids } = parse(deleteSchema, body);
    const used = new Set(await usedMediaIds());
    const found = await prisma.media.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    const deleted: typeof found = [];
    for (const media of found) {
      if (used.has(media.id)) continue;
      try {
        await prisma.media.delete({ where: { id: media.id } });
        deleted.push(media);
      } catch (err) {
        // Chosen as a cover (P2003) or deleted by someone else (P2025) a moment ago.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && ["P2003", "P2025"].includes(err.code))) throw err;
      }
    }
    await deleteMedia(deleted.map((m) => m.id));
    if (deleted.length) {
      await audit({
        action: "MEDIA_DELETED",
        actorId: me.user.id,
        ...clientInfo(req.headers),
        metadata: { name: deleted.length === 1 ? deleted[0]!.name : `${deleted.length} images`, names: deleted.map((m) => m.name) },
      });
    }
    return { deleted: deleted.length, kept: found.length - deleted.length };
  }

  /** The request body is the image file itself; ?name= is its file name. */
  @Post()
  @RequirePermission("content", "edit")
  async upload(@Query() query: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { name } = parse(uploadSchema, query);
    const { data, contentType } = readUpload(req.body);
    const media = await prisma.media.create({ data: { name, contentType, size: data.length }, select });
    try {
      await saveMedia(media.id, data);
    } catch (err) {
      await prisma.media.delete({ where: { id: media.id } });
      throw err;
    }
    await audit({ action: "MEDIA_UPLOADED", actorId: me.user.id, ...clientInfo(req.headers), targetId: media.id, metadata: { name } });
    return media;
  }

  @Put(":id")
  @RequirePermission("content", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(updateSchema, body);
    await this.find(id);
    const media = await prisma.media.update({ where: { id }, data: input, select });
    await audit({ action: "MEDIA_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: media.name } });
    return media;
  }

  /** Images still in use stay, so no page or post ends up with a hole in it. */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("content", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const media = await this.find(id);
    const inUse = (where: string) => new ConflictException({ code: "MEDIA_IN_USE", message: `${media.name} is used in ${where}. Remove it there first.` });
    const uses = await findMediaUses(id);
    if (uses.length) {
      const names = uses.slice(0, 3).map((u) => u.title).join(", ");
      throw inUse(uses.length > 3 ? `${names} and ${uses.length - 3} more` : names);
    }
    await prisma.media.delete({ where: { id } }).catch((err: unknown) => {
      // Someone chose it as a cover image a moment ago.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw inUse("a blog post");
      throw err;
    });
    await deleteMedia([id]);
    await audit({ action: "MEDIA_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: media.name } });
  }

  private async find(id: string) {
    const media = await prisma.media.findUnique({ where: { id }, select });
    if (!media) throw new NotFoundException({ code: "MEDIA_NOT_FOUND", message: "This image doesn't exist any more." });
    return media;
  }
}
