import { prisma } from "../prisma/prisma.js";

/** A category id plus every category below it, so "Clothing" also finds products in "Tees". */
export async function withDescendants(id: string): Promise<string[]> {
  const all = await prisma.catalogGroup.findMany({ select: { id: true, parentId: true } });
  const ids = new Set([id]);
  for (let size = 0; size !== ids.size; ) {
    size = ids.size;
    for (const g of all) if (g.parentId && ids.has(g.parentId)) ids.add(g.id);
  }
  return [...ids];
}
