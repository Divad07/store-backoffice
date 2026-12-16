import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { emailsForExport, eraseCampaignEmails } from "../marketing/emails.js";
import { erasePersonalDetails, ordersForExport, ordersOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreName } from "../store/store-settings.js";
import { consentSchema, subscribe, unsubscribe } from "./consent.js";
import { changedFields, customerSchema, findCustomer, noteSchema, phoneSearch, rethrowEmail, saveCustomer, toDetail, toNote, toPersonalData, usedTags } from "./customers.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  tag: z.string().optional(),
  /** Whether they agreed to receive campaigns. */
  subscribed: z.enum(["yes", "no"]).optional(),
  sort: z.enum(["newest", "name", "updated"]).default("newest"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
type Direction = Prisma.SortOrder | undefined;
const ORDER: Record<z.output<typeof listSchema>["sort"], (dir: Direction) => Prisma.CustomerOrderByWithRelationInput[]> = {
  newest: (dir = "desc") => [{ createdAt: dir }, { id: "asc" }],
  name: (dir = "asc") => [{ name: dir }, { id: "asc" }],
  updated: (dir = "desc") => [{ updatedAt: dir }, { id: "asc" }],
};

@Controller("customers")
export class CustomersController {
  @Get()
  @RequirePermission("customers", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, tag, subscribed, sort, dir } = parse(listSchema, query);
    const phone = q ? phoneSearch(q) : null;
    const where: Prisma.CustomerWhereInput = {
      ...(tag ? { tags: { has: tag } } : {}),
      ...(subscribed ? { subscribedAt: subscribed === "yes" ? { not: null } : null } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              ...(phone ? [{ phone: { contains: phone } }] : []),
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        orderBy: ORDER[sort](dir),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, name: true, email: true, phone: true, tags: true, createdAt: true, updatedAt: true,
          addresses: { select: { city: true, country: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 1 },
        },
      }),
    ]);
    const items = rows.map(({ addresses, ...c }) => ({ ...c, city: addresses[0]?.city ?? null, country: addresses[0]?.country ?? null }));
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /** Every tag in use, for the filter and as suggestions. */
  @Get("tags")
  @RequirePermission("customers", "view")
  tags() {
    return usedTags();
  }

  @Get(":id")
  @RequirePermission("customers", "view")
  async get(@Param("id") id: string) {
    return toDetail(await findCustomer(prisma, id));
  }

  @Post()
  @RequirePermission("customers", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(customerSchema, body);
    const id = await prisma.$transaction((tx) => saveCustomer(tx, null, input, me.user.id)).catch(rethrowEmail);
    await audit({ action: "CUSTOMER_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
    return toDetail(await findCustomer(prisma, id));
  }

  /** Save the whole customer, except notes. `updatedAt` is the version the person was editing. */
  @Put(":id")
  @RequirePermission("customers", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(customerSchema, body);
    const { updatedAt } = parse(z.object({ updatedAt: z.iso.datetime() }), body);
    const [before, after] = await prisma
      .$transaction(async (tx) => {
        const customer = await findCustomer(tx, id);
        await saveCustomer(tx, { customer, expectedUpdatedAt: new Date(updatedAt) }, input, me.user.id);
        return [customer, await findCustomer(tx, id)] as const;
      })
      .catch(rethrowEmail);
    await audit({ action: "CUSTOMER_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { fields: changedFields(before, after) } });
    return toDetail(after);
  }

  /**
   * GDPR erasure: the customer, their addresses and notes are gone for good.
   * Their orders stay for the accounts, without the link and the personal details.
   */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("customers", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    await prisma.$transaction(async (tx) => {
      // Locked first, so no order can be placed for them while their details are being erased.
      await tx.$queryRaw`SELECT id FROM customer WHERE id = ${id} FOR UPDATE`;
      await erasePersonalDetails(tx, await findCustomer(tx, id));
      await eraseCampaignEmails(tx, id);
      await tx.customer.delete({ where: { id } });
    });
    await audit({ action: "CUSTOMER_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
  }

  /** GDPR access request: everything the store holds about this person, as a file to send them. */
  @Get(":id/export")
  @RequirePermission("customers", "edit")
  async export(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const customer = await findCustomer(prisma, id);
    const data = toPersonalData(customer, await ordersForExport(customer), await emailsForExport(id, ordersOf(customer)), await getStoreName());
    await audit({ action: "CUSTOMER_EXPORTED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
    return new StreamableFile(Buffer.from(JSON.stringify(data, null, 2), "utf8"), {
      type: "application/json; charset=utf-8",
      disposition: `attachment; filename="customer-${id}.json"`,
    });
  }

  /** Record that they agreed to receive campaigns, or don't want them any more. */
  @Put(":id/consent")
  @RequirePermission("customers", "edit")
  async consent(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(consentSchema, body);
    await findCustomer(prisma, id);
    const changed = await prisma.$transaction((tx) => (input.subscribed ? subscribe(tx, id, input.how, me.user.id) : unsubscribe(tx, id, "STAFF", me.user.id)));
    if (changed) await audit({ action: input.subscribed ? "CUSTOMER_SUBSCRIBED" : "CUSTOMER_UNSUBSCRIBED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
    return toDetail(await findCustomer(prisma, id));
  }

  /** Notes are saved on their own, so adding one never clashes with someone editing the customer. */
  @Post(":id/notes")
  @RequirePermission("customers", "edit")
  async addNote(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { text } = parse(noteSchema, body);
    await findCustomer(prisma, id);
    const note = await prisma.customerNote.create({ data: { customerId: id, authorId: me.user.id, text }, include: { author: { select: { name: true } } } });
    await audit({ action: "CUSTOMER_NOTE_ADDED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
    return toNote(note);
  }

  @Delete(":id/notes/:noteId")
  @HttpCode(204)
  @RequirePermission("customers", "edit")
  async removeNote(@Param("id") id: string, @Param("noteId") noteId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { count } = await prisma.customerNote.deleteMany({ where: { id: noteId, customerId: id } });
    if (!count) throw new NotFoundException({ code: "NOTE_NOT_FOUND", message: "This note was already deleted." });
    await audit({ action: "CUSTOMER_NOTE_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
  }
}
