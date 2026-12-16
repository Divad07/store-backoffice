/** Which pages, posts, emails and campaigns use the images in the media library. */
import { BadRequestException } from "@nestjs/common";
import { imagesInTemplates, templatesUsing } from "../marketing/templates.js";
import { prisma } from "../prisma/prisma.js";

export interface MediaUse {
  kind: "page" | "post" | "email" | "campaign";
  id: string;
  title: string;
}

/** Refuse to save content that points at an image that isn't in the library. */
export async function requireMedia(ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  if ((await prisma.media.count({ where: { id: { in: unique } } })) !== unique.length) {
    throw new BadRequestException({ code: "MEDIA_NOT_FOUND", message: "An image you chose was deleted from the media library. Choose another." });
  }
}

/** Ids of every image used as a cover, or inside a page, post, email or campaign. */
export async function usedMediaIds(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "coverId" AS "id" FROM "blog_post" WHERE "coverId" IS NOT NULL
    UNION SELECT m[1] FROM "blog_post", regexp_matches("body", '<img src="media:([A-Za-z0-9_-]+)"', 'g') m
    UNION SELECT m[1] FROM "page", regexp_matches("body", '<img src="media:([A-Za-z0-9_-]+)"', 'g') m`;
  return [...rows.map((r) => r.id), ...(await imagesInTemplates())];
}

export async function findMediaUses(id: string): Promise<MediaUse[]> {
  const inBody = { body: { contains: `<img src="media:${id}"` } };
  const select = { id: true, title: true };
  const [pages, posts, emails] = await Promise.all([
    prisma.page.findMany({ where: inBody, select, orderBy: { title: "asc" } }),
    prisma.blogPost.findMany({ where: { OR: [{ coverId: id }, inBody] }, select, orderBy: { title: "asc" } }),
    templatesUsing(id),
  ]);
  return [
    ...pages.map((p) => ({ kind: "page" as const, ...p })),
    ...posts.map((p) => ({ kind: "post" as const, ...p })),
    ...emails.map((t) => (t.campaign ? { kind: "campaign" as const, id: t.key, title: `${t.name} campaign` } : { kind: "email" as const, id: t.key, title: `${t.name} email${t.deleted ? " (deleted)" : ""}` })),
  ];
}
