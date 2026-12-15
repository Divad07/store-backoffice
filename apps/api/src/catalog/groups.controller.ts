import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { withDescendants } from "./groups.js";
import { rethrowUnique, slugField, slugify } from "./products.js";

type Kind = "CATEGORY" | "COLLECTION";

const groupSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80, "Use 80 characters or fewer for the name"),
  /** Left out or empty = made from the name. */
  slug: z.preprocess((v) => (v === "" ? undefined : v), slugField.optional()),
  parentId: z.string().nullish().transform((v) => v || null),
});
const createSchema = groupSchema.extend({ kind: z.enum(["category", "collection"]) });
const orderSchema = z.object({ ids: z.array(z.string()).min(1).max(1000) });

/** Categories (with sub-categories) and collections. */
@Controller("catalog/groups")
export class GroupsController {
  @Get()
  @RequirePermission("catalog", "view")
  async list() {
    const rows = await prisma.catalogGroup.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { products: true } } },
    });
    return rows.map((g) => ({
      id: g.id,
      kind: g.kind.toLowerCase(),
      name: g.name,
      slug: g.slug,
      parentId: g.parentId,
      productCount: g._count.products,
    }));
  }

  @Post()
  @RequirePermission("catalog", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(createSchema, body);
    const kind: Kind = input.kind === "category" ? "CATEGORY" : "COLLECTION";
    const slug = await this.checkSlug(kind, input.slug ?? slugify(input.name));
    await this.checkParent(kind, input.parentId);
    const last = await prisma.catalogGroup.aggregate({ where: { kind, parentId: input.parentId }, _max: { sortOrder: true } });
    const group = await prisma.catalogGroup
      .create({ data: { kind, name: input.name, slug, parentId: input.parentId, sortOrder: (last._max.sortOrder ?? -1) + 1 } })
      .catch(rethrowUnique);
    await audit({
      action: "CATALOG_GROUP_CREATED",
      actorId: me.user.id,
      ...clientInfo(req.headers),
      targetId: group.id,
      metadata: { name: group.name, kind: input.kind },
    });
    return { id: group.id };
  }

  /** Save the order of categories that share a parent, or of the collections. */
  @Put("order")
  @HttpCode(204)
  @RequirePermission("catalog", "edit")
  async order(@Body() body: unknown) {
    const { ids } = parse(orderSchema, body);
    await prisma.$transaction(ids.map((id, sortOrder) => prisma.catalogGroup.updateMany({ where: { id }, data: { sortOrder } })));
  }

  @Put(":id")
  @HttpCode(204)
  @RequirePermission("catalog", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(groupSchema, body);
    const group = await this.find(id);
    const slug = input.slug ? await this.checkSlug(group.kind, input.slug, id) : group.slug;
    await this.checkParent(group.kind, input.parentId);
    if (input.parentId && (await withDescendants(id)).includes(input.parentId)) {
      throw new BadRequestException({ code: "PARENT_LOOP", message: `${group.name} can't be placed inside itself or one of its sub-categories.` });
    }
    await prisma.catalogGroup.update({ where: { id }, data: { name: input.name, slug, parentId: input.parentId } }).catch(rethrowUnique);
    await audit({
      action: "CATALOG_GROUP_UPDATED",
      actorId: me.user.id,
      ...clientInfo(req.headers),
      targetId: id,
      metadata: { name: input.name, previousName: group.name },
    });
  }

  /** Products stay; they just leave the category. */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("catalog", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const group = await this.find(id);
    if (await prisma.catalogGroup.count({ where: { parentId: id } })) {
      throw new ConflictException({ code: "HAS_CHILDREN", message: `${group.name} has sub-categories. Move or delete them first.` });
    }
    await prisma.catalogGroup.delete({ where: { id } });
    await audit({ action: "CATALOG_GROUP_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: group.name } });
  }

  private async find(id: string) {
    const group = await prisma.catalogGroup.findUnique({ where: { id } });
    if (!group) throw new NotFoundException({ code: "GROUP_NOT_FOUND", message: "This category or collection doesn't exist any more." });
    return group;
  }

  private async checkSlug(kind: Kind, slug: string, exceptId?: string) {
    if (!slug) throw new BadRequestException({ code: "SLUG_EMPTY", message: "Use at least one letter or number in the name." });
    const taken = await prisma.catalogGroup.findUnique({ where: { kind_slug: { kind, slug } } });
    if (taken && taken.id !== exceptId) {
      throw new ConflictException({ code: "SLUG_TAKEN", message: `The web address "${slug}" is already used by ${taken.name}. Choose another.` });
    }
    return slug;
  }

  private async checkParent(kind: Kind, parentId: string | null) {
    if (!parentId) return;
    if (kind === "COLLECTION") throw new BadRequestException({ code: "NO_PARENT", message: "Collections can't be placed inside another collection." });
    if ((await this.find(parentId)).kind !== "CATEGORY") throw new BadRequestException({ code: "NO_PARENT", message: "Choose a category as the parent." });
  }
}
