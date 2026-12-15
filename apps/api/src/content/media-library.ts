/** Which pages and posts use the images in the media library. */
import { BadRequestException } from "@nestjs/common";
import { prisma } from "../prisma/prisma.js";

export interface MediaUse {
  kind: "page" | "post";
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

/** Ids of every image used as a cover or inside a page or post. */
export async function usedMediaIds(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "coverId" AS "id" FROM "blog_post" WHERE "coverId" IS NOT NULL
    UNION SELECT b->>'mediaId' FROM "blog_post", jsonb_array_elements("blocks") b WHERE b->>'type' = 'image'
    UNION SELECT b->>'mediaId' FROM "page", jsonb_array_elements("blocks") b WHERE b->>'type' = 'image'`;
  return rows.map((r) => r.id);
}

export async function findMediaUses(id: string): Promise<MediaUse[]> {
  const inBlocks = { blocks: { array_contains: [{ type: "image", mediaId: id }] } };
  const select = { id: true, title: true };
  const [pages, posts] = await Promise.all([
    prisma.page.findMany({ where: inBlocks, select, orderBy: { title: "asc" } }),
    prisma.blogPost.findMany({ where: { OR: [{ coverId: id }, inBlocks] }, select, orderBy: { title: "asc" } }),
  ]);
  return [...pages.map((p) => ({ kind: "page" as const, ...p })), ...posts.map((p) => ({ kind: "post" as const, ...p }))];
}
