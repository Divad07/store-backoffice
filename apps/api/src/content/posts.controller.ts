import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { BlogPost, Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { changedConflict, freeSlug, fromDbStatus, imageIds, postSchema, rethrowSlug, slugConflict, toDbStatus, versionSchema } from "./content.js";
import { requireMedia } from "./media-library.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["draft", "scheduled", "live"]).optional(),
  category: z.string().optional(),
  sort: z.enum(["published", "updated", "title"]).default("published"),
});
const ORDER: Record<z.output<typeof listSchema>["sort"], Prisma.BlogPostOrderByWithRelationInput[]> = {
  // Posts without a date (new drafts) first, then the newest.
  published: [{ publishedAt: { sort: "desc", nulls: "first" } }, { updatedAt: "desc" }, { id: "asc" }],
  updated: [{ updatedAt: "desc" }, { id: "asc" }],
  title: [{ title: "asc" }, { id: "asc" }],
};
const bulkSchema = z.object({
  ids: z.array(z.string()).min(1).max(500).transform((ids) => [...new Set(ids)]),
  action: z.enum(["publish", "draft", "delete"]),
});

const toDetail = (p: BlogPost) => ({
  id: p.id,
  title: p.title,
  slug: p.slug,
  summary: p.summary,
  author: p.author,
  category: p.category,
  blocks: p.blocks,
  coverId: p.coverId,
  status: fromDbStatus(p.status),
  publishedAt: p.publishedAt,
  seoTitle: p.seoTitle,
  seoDescription: p.seoDescription,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

/** For the audit log, a live post with a future date is "scheduled". */
const statusText = (p: BlogPost) => (p.status === "DRAFT" ? "draft" : p.publishedAt! > new Date() ? "scheduled" : "live");

/** Blog posts. A live post shows on the store from its publish date. */
@Controller("content/posts")
export class PostsController {
  @Get()
  @RequirePermission("content", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, category, sort } = parse(listSchema, query);
    const now = new Date();
    const byStatus: Record<"draft" | "scheduled" | "live", Prisma.BlogPostWhereInput> = {
      draft: { status: "DRAFT" },
      scheduled: { status: "LIVE", publishedAt: { gt: now } },
      live: { status: "LIVE", publishedAt: { lte: now } },
    };
    const where: Prisma.BlogPostWhereInput = {
      ...(status ? byStatus[status] : {}),
      ...(category ? { category } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { author: { contains: q, mode: "insensitive" } }] } : {}),
    };
    const [total, rows, live, scheduled, draft] = await Promise.all([
      prisma.blogPost.count({ where }),
      prisma.blogPost.findMany({
        where,
        orderBy: ORDER[sort],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, title: true, summary: true, author: true, category: true, coverId: true, status: true, publishedAt: true, updatedAt: true },
      }),
      prisma.blogPost.count({ where: byStatus.live }),
      prisma.blogPost.count({ where: byStatus.scheduled }),
      prisma.blogPost.count({ where: byStatus.draft }),
    ]);
    return {
      items: rows.map((p) => ({ ...p, status: fromDbStatus(p.status) })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      /** The whole blog, whatever the filters. */
      counts: { all: live + scheduled + draft, live, scheduled, draft },
    };
  }

  /** Every category in use, for the filter and as suggestions. */
  @Get("categories")
  @RequirePermission("content", "view")
  async categories() {
    const rows = await prisma.blogPost.findMany({ where: { category: { not: null } }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } });
    return rows.map((r) => r.category);
  }

  @Get(":id")
  @RequirePermission("content", "view")
  async get(@Param("id") id: string) {
    return toDetail(await this.find(id));
  }

  @Post()
  @RequirePermission("content", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(postSchema, body);
    const slug = input.slug
      ? await this.checkSlug(input.slug)
      : await freeSlug(input.title, "post", (base) => prisma.blogPost.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } }));
    const post = await prisma.blogPost.create({ data: { ...(await this.toData(input, me)), slug } }).catch(rethrowSlug(slug, "another post"));
    await audit({ action: "BLOG_POST_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: post.id, metadata: { name: post.title, status: statusText(post) } });
    return toDetail(post);
  }

  /**
   * Publish, unpublish or delete several posts. Publishing means now: a later date is brought forward,
   * an earlier one is kept. Posts without content can't be published and are skipped.
   */
  @Post("bulk")
  @HttpCode(200)
  @RequirePermission("content", "edit")
  async bulk(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { ids, action } = parse(bulkSchema, body);
    const now = new Date();
    const posts = await prisma.blogPost.findMany({ where: { id: { in: ids } } });
    let changed = 0;
    let skipped = 0;
    for (const post of posts) {
      const log = (kind: "BLOG_POST_UPDATED" | "BLOG_POST_DELETED", status?: string) =>
        audit({ action: kind, actorId: me.user.id, ...clientInfo(req.headers), targetId: post.id, metadata: { name: post.title, ...(status ? { status } : {}) } });
      if (action === "delete") {
        const { count } = await prisma.blogPost.deleteMany({ where: { id: post.id } });
        changed += count;
        if (count) await log("BLOG_POST_DELETED");
        continue;
      }
      if (action === "publish" ? statusText(post) === "live" : post.status === "DRAFT") continue; // already so
      const data =
        action === "publish"
          ? { status: "LIVE" as const, publishedAt: post.publishedAt && post.publishedAt <= now ? post.publishedAt : now }
          : { status: "DRAFT" as const };
      const empty = action === "publish" && !(post.blocks as unknown[]).length;
      // Matching on updatedAt leaves a post alone if someone saved it just now.
      const { count } = empty ? { count: 0 } : await prisma.blogPost.updateMany({ where: { id: post.id, updatedAt: post.updatedAt }, data: { ...data, updatedById: me.user.id } });
      if (!count) {
        skipped++;
        continue;
      }
      changed++;
      await log("BLOG_POST_UPDATED", action === "publish" ? "live" : "draft");
    }
    return { changed, skipped };
  }

  /** Save the whole post. `updatedAt` is the version the person was editing. */
  @Put(":id")
  @RequirePermission("content", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(postSchema, body);
    const { updatedAt } = parse(versionSchema, body);
    const current = await this.find(id);
    const slug = input.slug ? await this.checkSlug(input.slug, id) : current.slug;
    const { count } = await prisma.blogPost
      .updateMany({ where: { id, updatedAt: new Date(updatedAt) }, data: { ...(await this.toData(input, me, id)), slug } })
      .catch(rethrowSlug(slug, "another post"));
    if (!count) throw changedConflict(current.title);
    const post = await this.find(id);
    await audit({ action: "BLOG_POST_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: post.title, status: statusText(post) } });
    return toDetail(post);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("content", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const post = await this.find(id);
    await prisma.blogPost.deleteMany({ where: { id } });
    await audit({ action: "BLOG_POST_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: post.title } });
  }

  private async toData(input: z.output<typeof postSchema>, me: StaffContext, id?: string) {
    await requireMedia([...imageIds(input.blocks), ...(input.coverId ? [input.coverId] : [])]);
    // "news" joins an existing "News" instead of starting a second category.
    const others = await prisma.blogPost.findMany({ where: { category: { not: null }, ...(id ? { id: { not: id } } : {}) }, distinct: ["category"], select: { category: true } });
    const same = others.find((o) => o.category?.toLowerCase() === input.category?.toLowerCase());
    return {
      ...input,
      category: same?.category ?? input.category,
      blocks: input.blocks as Prisma.InputJsonValue,
      status: toDbStatus(input.status),
      publishedAt: input.publishedAt ?? (input.status === "live" ? new Date() : null),
      updatedById: me.user.id,
    };
  }

  private async find(id: string) {
    const post = await prisma.blogPost.findUnique({ where: { id } });
    if (!post) throw new NotFoundException({ code: "POST_NOT_FOUND", message: "This post doesn't exist any more." });
    return post;
  }

  private async checkSlug(slug: string, exceptId?: string) {
    const taken = await prisma.blogPost.findUnique({ where: { slug }, select: { id: true, title: true } });
    if (taken && taken.id !== exceptId) throw slugConflict(slug, taken.title);
    return slug;
  }
}
