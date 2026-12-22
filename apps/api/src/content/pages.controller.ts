import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Req } from "@nestjs/common";
import type { Page } from "@prisma/client";
import type { Request } from "express";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { changedConflict, freeSlug, fromDbStatus, imageIds, pageSchema, rethrowSlug, slugConflict, toDbStatus, versionSchema } from "./content.js";
import { requireMedia } from "./media-library.js";
import { forgetStoreSettings } from "../store/store-settings.js";

const toDetail = (p: Page) => ({
  id: p.id,
  title: p.title,
  slug: p.slug,
  body: p.body,
  status: fromDbStatus(p.status),
  seoTitle: p.seoTitle,
  seoDescription: p.seoDescription,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

/** Pages such as About, FAQ and policies. */
@Controller("content/pages")
export class PagesController {
  @Get()
  @RequirePermission("content", "view")
  async list() {
    const rows = await prisma.page.findMany({
      orderBy: [{ title: "asc" }, { id: "asc" }],
      select: { id: true, title: true, slug: true, status: true, updatedAt: true },
    });
    return rows.map((p) => ({ ...p, status: fromDbStatus(p.status) }));
  }

  @Get(":id")
  @RequirePermission("content", "view")
  async get(@Param("id") id: string) {
    return toDetail(await this.find(id));
  }

  @Post()
  @RequirePermission("content", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(pageSchema, body);
    await requireMedia(imageIds(input.body));
    const slug = input.slug
      ? await this.checkSlug(input.slug)
      : await freeSlug(input.title, "page", (base) => prisma.page.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } }));
    const page = await prisma.page
      .create({ data: { ...input, slug, status: toDbStatus(input.status), updatedById: me.user.id } })
      .catch(rethrowSlug(slug, "another page"));
    await audit({ action: "PAGE_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: page.id, metadata: { name: page.title, status: input.status } });
    return toDetail(page);
  }

  /** Save the whole page. `updatedAt` is the version the person was editing. */
  @Put(":id")
  @RequirePermission("content", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(pageSchema, body);
    const { updatedAt } = parse(versionSchema, body);
    const current = await this.find(id);
    await requireMedia(imageIds(input.body));
    const slug = input.slug ? await this.checkSlug(input.slug, id) : current.slug;
    const { count } = await prisma.page
      .updateMany({
        where: { id, updatedAt: new Date(updatedAt) },
        data: { ...input, slug, status: toDbStatus(input.status), updatedById: me.user.id },
      })
      .catch(rethrowSlug(slug, "another page"));
    if (!count) throw changedConflict(current.title);
    // It may be one of the store's policies, whose title, address and status go in emails.
    forgetStoreSettings();
    await audit({ action: "PAGE_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: input.title, status: input.status } });
    return toDetail(await this.find(id));
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("content", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const page = await this.find(id);
    await prisma.page.deleteMany({ where: { id } });
    forgetStoreSettings();
    await audit({ action: "PAGE_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: page.title } });
  }

  private async find(id: string) {
    const page = await prisma.page.findUnique({ where: { id } });
    if (!page) throw new NotFoundException({ code: "PAGE_NOT_FOUND", message: "This page doesn't exist any more." });
    return page;
  }

  private async checkSlug(slug: string, exceptId?: string) {
    const taken = await prisma.page.findUnique({ where: { slug }, select: { id: true, title: true } });
    if (taken && taken.id !== exceptId) throw slugConflict(slug, taken.title);
    return slug;
  }
}
