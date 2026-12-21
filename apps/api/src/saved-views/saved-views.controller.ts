import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { CurrentStaff, type StaffContext } from "../auth/auth.guard.js";
import { can } from "../common/rbac.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";

/** The lists that can have saved views, and the module whose access each needs. */
const LISTS = { orders: "orders" } as const;
const MAX_VIEWS = 20;

const listSchema = z.enum(Object.keys(LISTS) as [keyof typeof LISTS], "Unknown list");
const createSchema = z.object({
  list: listSchema,
  name: z.string("Enter a name").trim().min(1, "Enter a name").max(40, "Use 40 characters or fewer for the name"),
  // The list's address parameters. Only short text values; the list itself checks what they mean.
  filters: z.record(z.string().max(40), z.string().max(200)).refine((f) => Object.keys(f).length <= 10, "Too many filters"),
});

const toView = (v: { id: string; name: string; filters: unknown }) => ({ id: v.id, name: v.name, filters: v.filters as Record<string, string> });

/** A list's search and filters saved as a tab. Each person sees and changes only their own. */
@Controller("saved-views")
export class SavedViewsController {
  @Get()
  async list(@Query("list") list: unknown, @CurrentStaff() me: StaffContext) {
    const name = parse(listSchema, list);
    await allowed(me, name);
    const rows = await prisma.savedView.findMany({ where: { staffId: me.user.id, list: name }, orderBy: { createdAt: "asc" } });
    return rows.map(toView);
  }

  @Post()
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext) {
    const input = parse(createSchema, body);
    await allowed(me, input.list);
    const count = await prisma.savedView.count({ where: { staffId: me.user.id, list: input.list } });
    if (count >= MAX_VIEWS) throw new ForbiddenException({ code: "TOO_MANY_VIEWS", message: `You can save up to ${MAX_VIEWS} views. Delete one first.` });
    return toView(await prisma.savedView.create({ data: { staffId: me.user.id, list: input.list, name: input.name, filters: input.filters } }));
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext) {
    const { count } = await prisma.savedView.deleteMany({ where: { id, staffId: me.user.id } });
    if (!count) throw new NotFoundException({ code: "VIEW_NOT_FOUND", message: "This view was already deleted." });
  }
}

async function allowed(me: StaffContext, list: keyof typeof LISTS) {
  if (!(await can(me.user.role, LISTS[list], "view"))) throw new ForbiddenException({ code: "FORBIDDEN", message: "You don't have access to this list." });
}
