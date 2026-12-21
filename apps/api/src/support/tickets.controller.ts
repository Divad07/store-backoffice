import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo, type AuditAction } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { noteSchema, toNote } from "../customers/customers.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { createTicket, editTicket, findTicket, newTicketSchema, setStatus, summarySelect, ticketNumber, ticketSchema, toDetail, toSummary, versionSchema } from "./tickets.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["open", "closed"]).optional(),
  sort: z.enum(["status", "number", "customer"]).default("status"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
type Direction = Prisma.SortOrder | undefined;
// Equal rows are newest first.
const ORDER: Record<z.output<typeof listSchema>["sort"], (dir: Direction) => Prisma.TicketOrderByWithRelationInput[]> = {
  status: (dir = "asc") => [{ status: dir }, { number: "desc" }],
  number: (dir = "desc") => [{ number: dir }],
  customer: (dir = "asc") => [{ customer: { name: dir } }, { number: "desc" }],
};

@Controller("support/tickets")
export class TicketsController {
  /** Open ones first unless `sort` says otherwise. */
  @Get()
  @RequirePermission("support", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, sort, dir } = parse(listSchema, query);
    const number = q ? ticketNumber(q) : null;
    const where: Prisma.TicketWhereInput = {
      ...(status ? { status: status === "open" ? "OPEN" : "CLOSED" } : {}),
      ...(q
        ? {
            OR: [
              { subject: { contains: q, mode: "insensitive" } },
              { customer: { name: { contains: q, mode: "insensitive" } } },
              { customer: { email: { contains: q, mode: "insensitive" } } },
              ...(number !== null ? [{ number }] : []),
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.ticket.count({ where }),
      prisma.ticket.findMany({ where, orderBy: ORDER[sort](dir), skip: (page - 1) * pageSize, take: pageSize, select: summarySelect }),
    ]);
    return { items: rows.map(toSummary), total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /** The numbers above the list. The 7 days include today, in the store's time zone. */
  @Get("stats")
  @RequirePermission("support", "view")
  async stats() {
    const { timezone } = await getStoreSettings();
    const [row] = await prisma.$queryRaw<{ open: number; opened: number; closed: number }[]>`
      WITH week AS (SELECT ((date_trunc('day', now() AT TIME ZONE ${timezone}) - interval '6 days') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS starts)
      SELECT COUNT(*) FILTER (WHERE status = 'OPEN')::int AS open,
             COUNT(*) FILTER (WHERE "createdAt" >= starts)::int AS opened,
             COUNT(*) FILTER (WHERE "closedAt" >= starts)::int AS closed
      FROM ticket, week`;
    return { open: row?.open ?? 0, last7Days: { opened: row?.opened ?? 0, closed: row?.closed ?? 0 } };
  }

  @Get(":id")
  @RequirePermission("support", "view")
  async get(@Param("id") id: string) {
    return toDetail(await findTicket(id));
  }

  @Post()
  @RequirePermission("support", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const ticket = await createTicket(parse(newTicketSchema, body), me.user);
    await this.log("TICKET_CREATED", ticket, me, req);
    return toDetail(ticket);
  }

  /** The subject, what was asked and the order. `updatedAt` is the version the person was editing. */
  @Put(":id")
  @RequirePermission("support", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(ticketSchema, body);
    const { updatedAt } = parse(versionSchema, body);
    const ticket = await editTicket(await findTicket(id), updatedAt, input, me.user.role);
    await this.log("TICKET_UPDATED", ticket, me, req);
    return toDetail(ticket);
  }

  @Post(":id/closed")
  @RequirePermission("support", "edit")
  async close(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const ticket = await setStatus(await findTicket(id), parse(versionSchema, body).updatedAt, "CLOSED");
    await this.log("TICKET_CLOSED", ticket, me, req);
    return toDetail(ticket);
  }

  @Post(":id/reopened")
  @RequirePermission("support", "edit")
  async reopen(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const ticket = await setStatus(await findTicket(id), parse(versionSchema, body).updatedAt, "OPEN");
    await this.log("TICKET_REOPENED", ticket, me, req);
    return toDetail(ticket);
  }

  /** Notes are saved on their own, so adding one never clashes with someone editing the ticket. */
  @Post(":id/notes")
  @RequirePermission("support", "edit")
  async addNote(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { text } = parse(noteSchema, body);
    const ticket = await findTicket(id);
    const note = await prisma.ticketNote.create({ data: { ticketId: id, authorId: me.user.id, text }, include: { author: { select: { name: true } } } });
    await this.log("TICKET_NOTE_ADDED", ticket, me, req);
    return toNote(note);
  }

  @Delete(":id/notes/:noteId")
  @HttpCode(204)
  @RequirePermission("support", "edit")
  async removeNote(@Param("id") id: string, @Param("noteId") noteId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const ticket = await findTicket(id);
    const { count } = await prisma.ticketNote.deleteMany({ where: { id: noteId, ticketId: id } });
    if (!count) throw new NotFoundException({ code: "NOTE_NOT_FOUND", message: "This note was already deleted." });
    await this.log("TICKET_NOTE_DELETED", ticket, me, req);
  }

  /** Only the number: what was asked can say something about a person who is erased later. */
  private log(action: AuditAction, ticket: { id: string; number: number }, me: StaffContext, req: Request) {
    return audit({ action, actorId: me.user.id, ...clientInfo(req.headers), targetId: ticket.id, metadata: { number: ticket.number } });
  }
}
