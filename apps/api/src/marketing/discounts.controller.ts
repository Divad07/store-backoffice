import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { digitsOf, money } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { DISCOUNT_STATES, discountsWithUse, type DiscountRow } from "./discounts.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(DISCOUNT_STATES).optional(),
  sort: z.enum(["code", "used", "given", "ends", "newest"]).default("newest"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
// Fixed pieces of SQL: nothing typed by a person ends up in the ORDER BY.
const ORDER = {
  code: Prisma.sql`d.code`,
  used: Prisma.sql`d.used`,
  given: Prisma.sql`d.given`,
  ends: Prisma.sql`d."endsAt"`,
  newest: Prisma.sql`d."createdAt"`,
};

/** An empty field means "none". */
const orNone = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), schema.nullable());
const date = (label: string) => orNone(z.iso.datetime(`Enter ${label} as a date and time`).transform((v) => new Date(v)));

const discountSchema = (digits: number) => {
  const shared = {
    code: z.string("Enter a code").trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,19}$/, "Use 3 to 20 letters, numbers, - or _ for the code"),
    minSubtotal: orNone(money(digits, "the minimum").refine((v) => v.greaterThan(0), "Enter a minimum above 0, or leave it empty")),
    usageLimit: orNone(z.coerce.number("Enter the limit as a whole number").int("Enter the limit as a whole number").min(1, "The limit starts at 1. Leave it empty for no limit").max(1_000_000, "The limit can be up to 1,000,000")),
    startsAt: date("the start"),
    endsAt: date("the end"),
    active: z.boolean().default(true),
  };
  const percent = z
    .string("Enter the percentage")
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter the percentage as a number with up to 2 decimals")
    .refine((v) => Number(v) > 0 && Number(v) <= 100, "Enter a percentage above 0 and up to 100")
    .transform((v) => new Prisma.Decimal(v));
  return z
    .discriminatedUnion("type", [
      z.object({ type: z.literal("PERCENT"), value: percent, ...shared }),
      z.object({ type: z.literal("AMOUNT"), value: money(digits, "the amount").refine((v) => v.greaterThan(0), "Enter an amount above 0"), ...shared }),
    ], "Choose a percentage or an amount")
    .refine((d) => !d.startsAt || !d.endsAt || d.endsAt > d.startsAt, { message: "The end has to be after the start", path: ["endsAt"] });
};
const versionSchema = z.object({ updatedAt: z.iso.datetime() });

const conflict = (code: string, message: string) => new ConflictException({ code, message });
const missing = () => new NotFoundException({ code: "DISCOUNT_NOT_FOUND", message: "This discount code doesn't exist any more." });

/** A code means one thing, also when it could be an affiliate's. The database has the last word among discounts. */
async function requireFree(code: string) {
  const affiliate = await prisma.affiliate.findUnique({ where: { code }, select: { name: true } });
  if (affiliate) throw conflict("CODE_TAKEN", `The code ${code} already belongs to the affiliate ${affiliate.name}. Choose another one.`);
}
function rethrowTaken(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("CODE_TAKEN", "There is already a discount with this code. Choose another one.");
  throw err;
}

const toJson = (d: DiscountRow, currency: string) => {
  const amount = (v: Prisma.Decimal) => moneyText(v, digitsOf(d.currency));
  return {
    id: d.id,
    code: d.code,
    type: d.type,
    value: d.type === "PERCENT" ? d.value.toString() : amount(d.value),
    /** Of `value` and `minSubtotal`: the store's when the code was last saved. */
    currency: d.currency,
    minSubtotal: d.minSubtotal && amount(d.minSubtotal),
    usageLimit: d.usageLimit,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    active: d.active,
    state: d.state,
    used: d.used,
    /** In the store's currency now. */
    given: moneyText(d.given, digitsOf(currency)),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
};

/** Codes for a percentage or an amount off. What they do to an order is in discounts.ts. */
@Controller("marketing/discounts")
export class DiscountsController {
  @Get()
  @RequirePermission("marketing", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, sort, dir } = parse(listSchema, query);
    const { currency } = await getStoreSettings();
    const all = discountsWithUse(currency);
    const where = Prisma.sql`TRUE
      ${status ? Prisma.sql`AND d.state = ${status}` : Prisma.empty}
      ${q ? Prisma.sql`AND d.code ILIKE ${`%${q.replace(/[\\%_]/g, "\\$&")}%`}` : Prisma.empty}`;
    const direction = (dir ?? (sort === "code" || sort === "ends" ? "asc" : "desc")) === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const [counted, rows] = await Promise.all([
      prisma.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM (${all}) d WHERE ${where}`,
      prisma.$queryRaw<DiscountRow[]>`
        SELECT * FROM (${all}) d WHERE ${where}
        ORDER BY ${ORDER[sort]} ${direction} NULLS LAST, d."createdAt" DESC, d.id
        LIMIT ${pageSize}::int OFFSET ${(page - 1) * pageSize}::int`,
    ]);
    const total = counted[0]!.total;
    return { items: rows.map((d) => toJson(d, currency)), total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  @Get(":id")
  @RequirePermission("marketing", "view")
  async get(@Param("id") id: string) {
    return this.one(id, (await getStoreSettings()).currency);
  }

  @Post()
  @RequirePermission("marketing", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { currency } = await getStoreSettings();
    const input = parse(discountSchema(digitsOf(currency)), body);
    await requireFree(input.code);
    const { id } = await prisma.discount.create({ data: { ...input, currency, updatedById: me.user.id } }).catch(rethrowTaken);
    await audit({ action: "DISCOUNT_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: input.code } });
    return this.one(id, currency);
  }

  /** Orders that already used the code keep what they got. */
  @Put(":id")
  @RequirePermission("marketing", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { currency } = await getStoreSettings();
    const input = parse(discountSchema(digitsOf(currency)), body);
    const { updatedAt } = parse(versionSchema, body);
    if (!(await prisma.discount.findUnique({ where: { id }, select: { id: true } }))) throw missing();
    await requireFree(input.code);
    const { count } = await prisma.discount
      .updateMany({ where: { id, updatedAt: new Date(updatedAt) }, data: { ...input, currency, updatedById: me.user.id } })
      .catch(rethrowTaken);
    if (!count) throw conflict("DISCOUNT_CHANGED", "Someone else changed this discount, or deleted it, while you were editing. Reload to see where it is now.");
    await audit({ action: "DISCOUNT_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: input.code } });
    return this.one(id, currency);
  }

  /** Orders keep the code and what it gave. */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("marketing", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const before = await prisma.discount.findUnique({ where: { id }, select: { code: true } });
    if (!before || !(await prisma.discount.deleteMany({ where: { id } })).count) throw missing();
    await audit({ action: "DISCOUNT_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { name: before.code } });
  }

  private async one(id: string, currency: string) {
    const [found] = await prisma.$queryRaw<DiscountRow[]>`SELECT * FROM (${discountsWithUse(currency)}) d WHERE id = ${id}`;
    if (!found) throw missing();
    return toJson(found, currency);
  }
}
