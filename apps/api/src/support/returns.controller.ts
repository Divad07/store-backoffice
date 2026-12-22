import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo, type AuditAction } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { can } from "../common/rbac.js";
import { parse } from "../common/zod.js";
import { noteSchema, toNote } from "../customers/customers.js";
import { digitsOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import {
  approve, approveSchema, cancel, close, closeSchema, createReturn, detailsSchema, editDetails, findReturn, newReturnSchema, OPEN, receive, receiveSchema, reject, rejectSchema,
  returnable, returnNumber, runStep, STATUSES, summarySelect, toDetail, toSummary, versionSchema, type FullReturn,
} from "./returns.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  /** One status, or "open" for every one still being handled. */
  status: z.preprocess((v) => (typeof v === "string" ? v.toUpperCase() : v), z.enum([...STATUSES, "OPEN"])).optional(),
  orderId: z.string().optional(),
  sort: z.enum(["status", "number", "customer", "created"]).default("status"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
type Direction = Prisma.SortOrder | undefined;
// Equal rows are newest first. Statuses sort in the order they come: what needs a decision first.
const ORDER: Record<z.output<typeof listSchema>["sort"], (dir: Direction) => Prisma.ReturnRequestOrderByWithRelationInput[]> = {
  status: (dir = "asc") => [{ status: dir }, { number: "desc" }],
  number: (dir = "desc") => [{ number: dir }],
  customer: (dir = "asc") => [{ order: { customerName: dir } }, { number: "desc" }],
  created: (dir = "desc") => [{ createdAt: dir }, { number: dir }],
};

/** Returns (RMA) live under Support. Anything that touches an order also needs the role to see orders. */
@Controller("support/returns")
export class ReturnsController {
  /** What needs doing first unless `sort` says otherwise. */
  @Get()
  @RequirePermission("support", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, orderId, sort, dir } = parse(listSchema, query);
    const number = q ? returnNumber(q) : null;
    const orderNumber = q && /^#?\d{1,9}$/.test(q) ? Number(q.replace("#", "")) : null;
    const where: Prisma.ReturnRequestWhereInput = {
      ...(status ? { status: status === "OPEN" ? { in: OPEN } : status } : {}),
      ...(orderId ? { orderId } : {}),
      ...(q
        ? {
            OR: [
              { order: { customerName: { contains: q, mode: "insensitive" } } },
              { order: { email: { contains: q, mode: "insensitive" } } },
              ...(number !== null ? [{ number }] : []),
              ...(orderNumber !== null ? [{ order: { number: orderNumber } }] : []),
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.returnRequest.count({ where }),
      prisma.returnRequest.findMany({ where, orderBy: ORDER[sort](dir), skip: (page - 1) * pageSize, take: pageSize, select: summarySelect }),
    ]);
    return { items: rows.map(toSummary), total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /**
   * The numbers above the list, and why things come back. The 30 and 90 days include today, in the store's time zone.
   * Rejected and cancelled returns don't count towards the reasons: nothing came back.
   */
  @Get("stats")
  @RequirePermission("support", "view")
  async stats() {
    const { timezone } = await getStoreSettings();
    const since = (days: number) => prisma.$queryRaw<{ starts: Date }[]>`
      SELECT ((date_trunc('day', now() AT TIME ZONE ${timezone}) - make_interval(days => ${days - 1})) AT TIME ZONE ${timezone}) AS starts`;
    const [[month], [quarter]] = await Promise.all([since(30), since(90)]);
    const [byStatus, opened, closed, reasons] = await Promise.all([
      prisma.returnRequest.groupBy({ by: ["status"], where: { status: { in: OPEN } }, _count: true }),
      prisma.returnRequest.count({ where: { createdAt: { gte: month!.starts } } }),
      prisma.returnRequest.count({ where: { closedAt: { gte: month!.starts } } }),
      prisma.$queryRaw<{ reason: string; units: number }[]>`
        SELECT i.reason::text AS reason, SUM(COALESCE(i.received, i.quantity))::int AS units
        FROM return_item i JOIN return_request r ON r.id = i."returnId"
        WHERE r."createdAt" >= ${quarter!.starts} AND r.status NOT IN ('REJECTED', 'CANCELLED')
        GROUP BY i.reason ORDER BY units DESC, reason`,
    ]);
    const count = (s: string) => byStatus.find((b) => b.status === s)?._count ?? 0;
    return {
      requested: count("REQUESTED"),
      approved: count("APPROVED"),
      received: count("RECEIVED"),
      last30Days: { opened, closed },
      /** Most units first. */
      reasons90Days: reasons.map((r) => ({ reason: r.reason.toLowerCase(), units: r.units })),
    };
  }

  /** The order's products and how many of each can still come back. */
  @Get("returnable/:orderId")
  @RequirePermission("support", "edit")
  async returnable(@Param("orderId") orderId: string, @CurrentStaff() me: StaffContext) {
    await this.needOrders(me);
    return returnable(orderId);
  }

  @Get(":id")
  @RequirePermission("support", "view")
  async get(@Param("id") id: string) {
    return toDetail(await findReturn(prisma, id));
  }

  @Post()
  @RequirePermission("support", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const created = await createReturn(parse(newReturnSchema, body), me.user);
    await this.log("RETURN_CREATED", created, me, req, { units: created.items.reduce((n, i) => n + i.quantity, 0) });
    return toDetail(created);
  }

  /** What the customer said, and how it comes back. */
  @Put(":id")
  @RequirePermission("support", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(detailsSchema, body);
    return this.step("RETURN_UPDATED", id, me, req, () => runStep(id, input, editDetails, me.user.id));
  }

  @Post(":id/approved")
  @RequirePermission("support", "edit")
  async approve(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(approveSchema, body);
    return this.step("RETURN_APPROVED", id, me, req, () => runStep(id, input, approve, me.user.id));
  }

  @Post(":id/rejected")
  @RequirePermission("support", "edit")
  async reject(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(rejectSchema, body);
    return this.step("RETURN_REJECTED", id, me, req, () => runStep(id, input, reject, me.user.id));
  }

  /** Puts products back in stock, so the role must be able to change orders. */
  @Post(":id/received")
  @RequirePermission("support", "edit")
  async receive(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(receiveSchema, body);
    await this.needOrders(me, "edit");
    return this.step("RETURN_RECEIVED", id, me, req, () => runStep(id, input, receive, me.user.id), (r) => ({
      received: r.items.reduce((n, i) => n + (i.received ?? 0), 0),
      restocked: r.items.reduce((n, i) => n + (i.restocked ?? 0), 0),
    }));
  }

  /** A refund is recorded on the order, so it needs a role that can change orders. */
  @Post(":id/closed")
  @RequirePermission("support", "edit")
  async close(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { order } = await findReturn(prisma, id);
    const input = parse(closeSchema(digitsOf(order.currency)), body);
    if (input.resolution === "REFUND") await this.needOrders(me, "edit");
    return this.step("RETURN_CLOSED", id, me, req, () => runStep(id, input, close, me.user.id), (r) => ({
      resolution: r.resolution?.toLowerCase() ?? null,
      ...(r.refund ? { amount: `${r.refund.amount.toFixed(digitsOf(r.order.currency))} ${r.order.currency}` } : {}),
    }));
  }

  @Post(":id/cancelled")
  @RequirePermission("support", "edit")
  async cancel(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(versionSchema, body);
    return this.step("RETURN_CANCELLED", id, me, req, () => runStep(id, input, cancel, me.user.id));
  }

  /** Notes are saved on their own, so adding one never clashes with someone changing the return. */
  @Post(":id/notes")
  @RequirePermission("support", "edit")
  async addNote(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { text } = parse(noteSchema, body);
    const found = await findReturn(prisma, id);
    const note = await prisma.returnNote.create({ data: { returnId: id, authorId: me.user.id, text }, include: { author: { select: { name: true } } } });
    await this.log("RETURN_NOTE_ADDED", found, me, req);
    return toNote(note);
  }

  @Delete(":id/notes/:noteId")
  @HttpCode(204)
  @RequirePermission("support", "edit")
  async removeNote(@Param("id") id: string, @Param("noteId") noteId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const found = await findReturn(prisma, id);
    const { count } = await prisma.returnNote.deleteMany({ where: { id: noteId, returnId: id } });
    if (!count) throw new NotFoundException({ code: "NOTE_NOT_FOUND", message: "This note was already deleted." });
    await this.log("RETURN_NOTE_DELETED", found, me, req);
  }

  private async needOrders(me: StaffContext, access: "view" | "edit" = "view") {
    if (!(await can(me.user.role, "orders", access))) {
      throw new ForbiddenException({ code: "FORBIDDEN", message: access === "edit" ? "Your role can't change orders, so it can't do this step of a return." : "A return is about an order, and your role can't see orders." });
    }
  }

  private async step(action: AuditAction, id: string, me: StaffContext, req: Request, run: () => Promise<FullReturn>, details: (r: FullReturn) => Prisma.InputJsonObject = () => ({})) {
    const after = await run();
    await this.log(action, after, me, req, details(after));
    return toDetail(after);
  }

  /** The numbers only: what the customer said can say something about a person who is erased later. */
  private log(action: AuditAction, r: { id: string; number: number; order: { number: number } }, me: StaffContext, req: Request, extra: Prisma.InputJsonObject = {}) {
    return audit({ action, actorId: me.user.id, ...clientInfo(req.headers), targetId: r.id, metadata: { number: r.number, order: r.order.number, ...extra } });
  }
}
