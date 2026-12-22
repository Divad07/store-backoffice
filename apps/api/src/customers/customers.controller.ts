import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { moneyText } from "../catalog/products.js";
import { can } from "../common/rbac.js";
import { parse } from "../common/zod.js";
import { emailsForExport, eraseCampaignEmails } from "../marketing/emails.js";
import { digitsOf, erasePersonalDetails, ordersForExport, ordersOf, returningCustomers, spendingOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreName, getStoreSettings } from "../store/store-settings.js";
import { returnsForExport } from "../support/returns.js";
import { ticketsForExport } from "../support/tickets.js";
import { consentSchema, subscribe, unsubscribe } from "./consent.js";
import {
  changedFields, customerNoteSchema, customerSchema, findCustomer, knownSpelling, MAX_TAGS, mergeTags, noteSchema, phoneSearch, rethrowEmail, saveCustomer, saveNote, tagsSchema, toDetail, toNote, toPersonalData, usedTags,
} from "./customers.js";
import { customersTemplate, exportCustomers, planCustomerImport } from "./import-export.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  tag: z.string().optional(),
  /** Whether they agreed to receive campaigns. */
  subscribed: z.enum(["yes", "no"]).optional(),
  /** `orders` and `spent` need access to orders. */
  sort: z.enum(["newest", "name", "updated", "orders", "spent"]).default("newest"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
type Direction = Prisma.SortOrder | undefined;
const ORDER: Record<"newest" | "name" | "updated", (dir: Direction) => Prisma.CustomerOrderByWithRelationInput[]> = {
  newest: (dir = "desc") => [{ createdAt: dir }, { id: "asc" }],
  name: (dir = "asc") => [{ name: dir }, { id: "asc" }],
  updated: (dir = "desc") => [{ updatedAt: dir }, { id: "asc" }],
};

const idsSchema = z.array(z.string()).min(1, "Choose at least one customer").max(250, "Choose up to 250 customers at a time");
/** How many errors and changes of an import to list; the counts always cover the whole file. */
const SHOWN = 100;

const csvFile = (text: string, name: string) =>
  new StreamableFile(Buffer.from(text, "utf8"), { type: "text/csv; charset=utf-8", disposition: `attachment; filename="${name}"` });

/** The list's search and filters, shared by the list and its export. */
function listQuery(query: unknown) {
  const { q, tag, subscribed, ...rest } = parse(listSchema, query);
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
  return { ...rest, where };
}

@Controller("customers")
export class CustomersController {
  /** `orders` and `spent` are null for roles that can't see orders. */
  @Get()
  @RequirePermission("customers", "view")
  async list(@Query() query: unknown, @CurrentStaff() me: StaffContext) {
    const { page, pageSize, sort, dir, where } = listQuery(query);
    const seesOrders = await can(me.user.role, "orders", "view");
    const { currency } = await getStoreSettings();
    const skip = (page - 1) * pageSize;
    const byFigure = sort === "orders" || sort === "spent" ? sort : null;
    if (byFigure && !seesOrders) throw new ForbiddenException({ code: "FORBIDDEN", message: "Your role can't see orders, so it can't sort by them." });

    // Orders belong to another table, so the database adds them up before it can pick the page.
    const ranked = byFigure
      ? await spendingOf(
          (await prisma.customer.findMany({ where, select: { id: true }, orderBy: ORDER.newest(undefined) })).map((c) => c.id),
          currency,
          { by: byFigure, dir: dir ?? "desc", skip, take: pageSize },
        )
      : null;
    const pick: Pick<Prisma.CustomerFindManyArgs, "where" | "orderBy" | "skip" | "take"> = ranked
      ? { where: { id: { in: [...ranked.keys()] } } }
      : { where, orderBy: ORDER[sort as keyof typeof ORDER](dir), skip, take: pageSize };
    const [total, found] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        ...pick,
        select: {
          id: true, name: true, email: true, phone: true, tags: true, subscribedAt: true, createdAt: true, updatedAt: true,
          addresses: { select: { city: true, country: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 1 },
        },
      }),
    ]);
    const spending = ranked ?? (seesOrders ? await spendingOf(found.map((c) => c.id), currency) : null);
    const byId = new Map(found.map((c) => [c.id, c]));
    const rows = ranked ? [...ranked.keys()].flatMap((id) => byId.get(id) ?? []) : found;
    const items = rows.map(({ addresses, ...c }) => {
      const s = spending?.get(c.id);
      return { ...c, city: addresses[0]?.city ?? null, country: addresses[0]?.country ?? null, orders: s?.orders ?? null, spent: s ? moneyText(s.spent, digitsOf(currency)) : null };
    });
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /** The figures above the list. `returning` is null for roles that see neither orders nor reports. */
  @Get("stats")
  @RequirePermission("customers", "view")
  async stats(@CurrentStaff() me: StaffContext) {
    const seesSales = (await can(me.user.role, "orders", "view")) || (await can(me.user.role, "reports", "view"));
    const [customers, subscribed, returning] = await Promise.all([
      prisma.customer.count(),
      prisma.customer.count({ where: { subscribedAt: { not: null } } }),
      seesSales ? returningCustomers() : null,
    ]);
    return { customers, subscribed, returning };
  }

  /** The list as CSV, with the same search and filters, or only the customers in `ids` (comma-separated). */
  @Get("export")
  @RequirePermission("customers", "edit")
  async exportList(@Query() query: Record<string, unknown>, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { sort, dir, where } = listQuery(query);
    const ids = typeof query.ids === "string" ? parse(idsSchema, query.ids.split(",").filter(Boolean)) : null;
    const order = sort === "orders" || sort === "spent" ? ORDER.newest(undefined) : ORDER[sort](dir);
    const { rows, csv } = await exportCustomers(ids ? { id: { in: ids } } : where, order, await can(me.user.role, "orders", "view"));
    await audit({ action: "CUSTOMERS_EXPORTED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { rows } });
    return csvFile(csv, `customers-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  @Get("import-template")
  @RequirePermission("customers", "edit")
  template() {
    return csvFile(customersTemplate(), "customers-template.csv");
  }

  /** The request body is the CSV file. Without ?apply=true it only reports what would change. */
  @Post("import")
  @HttpCode(200)
  @RequirePermission("customers", "edit")
  async import(@Req() req: Request, @Query() query: unknown, @CurrentStaff() me: StaffContext) {
    const apply = parse(z.object({ apply: z.enum(["true", "false"]).default("false") }), query).apply === "true";
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || !body.length) throw new BadRequestException({ code: "NO_FILE", message: "Choose a CSV file that isn't empty." });

    const plan = await planCustomerImport(body.toString("utf8"));
    const created = plan.changes.filter((c) => !c.existing).length;
    const summary = {
      applied: false,
      created,
      updated: plan.changes.length - created,
      unchanged: plan.unchanged,
      ignoredColumns: plan.ignoredColumns,
      errorCount: plan.errors.length,
      errors: plan.errors.slice(0, SHOWN),
      changes: plan.changes.slice(0, SHOWN).map(({ existing, input }) => ({ title: input.name, isNew: !existing, detail: input.email ?? input.phone })),
    };
    if (!apply) return summary;
    if (plan.errors.length) throw new BadRequestException({ code: "IMPORT_HAS_ERRORS", message: "The file has errors, so nothing was imported. Check it again." });

    await prisma
      .$transaction(
        async (tx) => {
          for (const { existing, input } of plan.changes) {
            await saveCustomer(tx, existing && { customer: existing, expectedUpdatedAt: existing.updatedAt }, input, me.user.id);
          }
        },
        { maxWait: 10_000, timeout: 240_000 },
      )
      .catch(rethrowEmail);
    if (plan.changes.length) await audit({ action: "CUSTOMERS_IMPORTED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { created, updated: summary.updated } });
    return { ...summary, applied: true };
  }

  /** Every tag in use, for the filter and as suggestions. */
  @Get("tags")
  @RequirePermission("customers", "view")
  tags() {
    return usedTags();
  }

  /** Adds tags to several customers; tags they already have are kept once. */
  @Post("tags")
  @HttpCode(200)
  @RequirePermission("customers", "edit")
  async addTags(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { ids, tags } = parse(z.object({ ids: idsSchema, tags: tagsSchema.refine((t) => t.length > 0, "Enter a tag") }), body);
    const updated = await prisma.$transaction(async (tx) => {
      const added = await knownSpelling(tx, tags);
      // Locked, so tags someone else saves at the same moment aren't lost.
      const customers = await tx.$queryRaw<{ id: string; name: string; tags: string[] }[]>`SELECT id, name, tags FROM customer WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      for (const c of customers) {
        const next = mergeTags(c.tags, added);
        if (next.length > MAX_TAGS) throw new BadRequestException({ code: "TOO_MANY_TAGS", message: `${c.name} would have more than ${MAX_TAGS} tags.` });
        if (next.length > c.tags.length) await tx.customer.update({ where: { id: c.id }, data: { tags: next, updatedById: me.user.id } });
      }
      return customers.length;
    });
    // Without the tags: they can say something about a person who is erased later.
    await audit({ action: "CUSTOMERS_TAGGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { count: updated } });
    return { updated };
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

  /** Save the whole customer, except the note and the comments. `updatedAt` is the version the person was editing. */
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
   * GDPR erasure: the customer, their addresses, notes and support tickets are gone for good.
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
    const data = toPersonalData(customer, await ordersForExport(customer), await emailsForExport(id, ordersOf(customer)), await ticketsForExport(id), await returnsForExport(ordersOf(customer)), await getStoreName());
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

  /** The one note beside the customer. Empty removes it. */
  @Put(":id/note")
  @RequirePermission("customers", "edit")
  async setNote(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { note, updatedAt } = parse(customerNoteSchema, body);
    await saveNote(prisma, await findCustomer(prisma, id), new Date(updatedAt), note, me.user.id);
    await audit({ action: "CUSTOMER_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { fields: ["note"] } });
    return toDetail(await findCustomer(prisma, id));
  }

  /** Timeline comments are saved on their own, so adding one never clashes with someone editing the customer. */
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
