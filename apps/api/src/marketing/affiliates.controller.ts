import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { optionalText } from "../customers/customers.js";
import { digitsOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { queuePayoutEmail, queueWelcomeEmail } from "./affiliate-emails.js";
import { PAYABLE, RETURN_DAYS, SALE_TOTALS } from "./commission.js";
import { eraseAffiliateEmails, kickQueue } from "./emails.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["active", "paused"]).optional(),
  sort: z.enum(["name", "orders", "revenue", "due", "newest"]).default("revenue"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
// Fixed pieces of SQL: nothing typed by a person ends up in the ORDER BY.
const ORDER = {
  name: Prisma.sql`lower(a.name)`,
  orders: Prisma.sql`COALESCE(t.orders, 0)`,
  revenue: Prisma.sql`COALESCE(t.revenue, 0)`,
  due: Prisma.sql`COALESCE(t.due, 0)`,
  newest: Prisma.sql`a."createdAt"`,
};

const rate = (label: string, min: number) =>
  z
    .string(`Enter ${label}`)
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, `Enter ${label} as a number with up to 2 decimals`)
    .refine((v) => Number(v) >= min && Number(v) <= 100, `Enter ${label} between ${min} and 100`)
    .transform((v) => new Prisma.Decimal(v));
const affiliateSchema = z.object({
  name: z.string("Enter a name").trim().min(1, "Enter a name").max(120, "Use 120 characters or fewer for the name"),
  email: z
    .string("Enter an email address")
    .trim()
    .toLowerCase()
    .max(254, "Use 254 characters or fewer for the email address")
    .refine((v) => z.email().safeParse(v).success, "Enter a valid email address"),
  code: z.string("Enter a code").trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,19}$/, "Use 3 to 20 letters, numbers, - or _ for the code"),
  commissionRate: rate("the commission", 0.01),
  discountRate: z.preprocess((v) => (v === "" || v == null ? "0" : v), rate("the customer discount", 0)),
  active: z.boolean().default(true),
});
const versionSchema = z.object({ updatedAt: z.iso.datetime() });
const payoutSchema = z.object({
  currency: z.string().length(3),
  /** The amount on the screen, so nobody sends one amount and records another. */
  amount: z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, "The amount isn't a number"),
  method: optionalText(60, "the payment method"),
  note: optionalText(500, "the note"),
});

interface Sums { orders: number; revenue: Prisma.Decimal; pending: Prisma.Decimal; due: Prisma.Decimal }
interface Totals extends Sums { affiliateId: string; currency: string }
interface ListRow extends Sums { id: string; name: string; email: string; code: string; active: boolean; commissionRate: Prisma.Decimal; createdAt: Date }
interface SaleRow {
  orderId: string; number: number; currency: string; createdAt: Date; rate: Prisma.Decimal; base: Prisma.Decimal; commission: Prisma.Decimal; settled: Prisma.Decimal;
  status: "to_deduct" | "paid" | "none" | "due" | "pending";
}
/** How many sales and payouts the page of one affiliate shows. */
const ROWS = 50;
const ZERO = new Prisma.Decimal(0);

const conflict = (code: string, message: string) => new ConflictException({ code, message });

async function findAffiliate(tx: Prisma.TransactionClient, id: string) {
  const affiliate = await tx.affiliate.findFirst({ where: { id, deletedAt: null } });
  if (!affiliate) throw new NotFoundException({ code: "AFFILIATE_NOT_FOUND", message: "This affiliate doesn't exist any more." });
  return affiliate;
}

/** An email address and a code belong to one affiliate; the database has the last word. */
async function requireFree(tx: Prisma.TransactionClient, { email, code }: { email: string; code: string }, exceptId?: string) {
  const taken = await tx.affiliate.findFirst({ where: { OR: [{ code }, { email }], ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { name: true, code: true } });
  if (taken?.code === code) throw conflict("CODE_TAKEN", `The code ${code} already belongs to ${taken.name}. Choose another one.`);
  if (taken) throw conflict("EMAIL_TAKEN", `${email} already belongs to ${taken.name}.`);
  if (await tx.discount.findUnique({ where: { code }, select: { id: true } })) throw conflict("CODE_TAKEN", `${code} is already a discount code. Choose another one.`);
}
function rethrowTaken(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("AFFILIATE_TAKEN", "Another affiliate was just given this code or email address. Choose another one.");
  throw err;
}

/** People who earn commission on the orders placed with their code. The rules are in commission.ts. */
@Controller("marketing/affiliates")
export class AffiliatesController {
  /** Amounts are in the store's currency; those in an earlier one can't be added up with them. */
  @Get()
  @RequirePermission("marketing", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, sort, dir } = parse(listSchema, query);
    const { currency } = await getStoreSettings();
    const text = (v: Prisma.Decimal) => moneyText(v, digitsOf(currency));
    const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
    const where = Prisma.sql`a."deletedAt" IS NULL
      ${status ? Prisma.sql`AND a.active = ${status === "active"}` : Prisma.empty}
      ${like ? Prisma.sql`AND (a.name ILIKE ${like} OR a.email ILIKE ${like} OR a.code ILIKE ${like})` : Prisma.empty}`;
    const direction = (dir ?? (sort === "name" ? "asc" : "desc")) === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const [counted, rows] = await Promise.all([
      prisma.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM affiliate a WHERE ${where}`,
      prisma.$queryRaw<ListRow[]>`
        SELECT a.id, a.name, a.email, a.code, a.active, a."commissionRate", a."createdAt",
               COALESCE(t.orders, 0) AS orders, COALESCE(t.revenue, 0) AS revenue, COALESCE(t.pending, 0) AS pending, COALESCE(t.due, 0) AS due
        FROM affiliate a LEFT JOIN (${SALE_TOTALS}) t ON t."affiliateId" = a.id AND t.currency = ${currency}
        WHERE ${where}
        ORDER BY ${ORDER[sort]} ${direction}, a."createdAt" DESC, a.id
        LIMIT ${pageSize}::int OFFSET ${(page - 1) * pageSize}::int`,
    ]);
    const total = counted[0]!.total;
    return {
      items: rows.map((r) => ({ ...r, commissionRate: r.commissionRate.toString(), revenue: text(r.revenue), pending: text(r.pending), due: text(r.due) })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /** Everyone together, those deleted since included. */
  @Get("stats")
  @RequirePermission("marketing", "view")
  async stats() {
    const { currency } = await getStoreSettings();
    const [rows, paid] = await Promise.all([
      prisma.$queryRaw<Sums[]>`
        SELECT COALESCE(SUM(orders), 0)::int AS orders, COALESCE(SUM(revenue), 0) AS revenue, COALESCE(SUM(pending), 0) AS pending,
               COALESCE(SUM(GREATEST(due, 0)), 0) AS due
        FROM (${SALE_TOTALS}) t WHERE currency = ${currency}`,
      prisma.affiliatePayout.aggregate({ where: { currency }, _sum: { amount: true } }),
    ]);
    const sums = rows[0]!;
    const text = (v: Prisma.Decimal) => moneyText(v, digitsOf(currency));
    return { orders: sums.orders, revenue: text(sums.revenue), pending: text(sums.pending), due: text(sums.due), paid: text(paid._sum.amount ?? ZERO), returnDays: RETURN_DAYS };
  }

  @Get(":id")
  @RequirePermission("marketing", "view")
  get(@Param("id") id: string) {
    return this.detail(id);
  }

  @Post()
  @RequirePermission("marketing", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(affiliateSchema, body);
    const store = await getStoreSettings();
    const { id } = await prisma
      .$transaction(async (tx) => {
        await requireFree(tx, input);
        const affiliate = await tx.affiliate.create({ data: { ...input, updatedById: me.user.id } });
        await queueWelcomeEmail(tx, affiliate, store);
        return affiliate;
      })
      .catch(rethrowTaken);
    kickQueue();
    await audit({ action: "AFFILIATE_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { commission: `${input.commissionRate}%` } });
    return this.detail(id);
  }

  /** A new commission counts for new orders only. */
  @Put(":id")
  @RequirePermission("marketing", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(affiliateSchema, body);
    const { updatedAt } = parse(versionSchema, body);
    const before = await findAffiliate(prisma, id);
    await requireFree(prisma, input, id);
    const { count } = await prisma.affiliate
      .updateMany({ where: { id, deletedAt: null, updatedAt: new Date(updatedAt) }, data: { ...input, updatedById: me.user.id } })
      .catch(rethrowTaken);
    if (!count) throw conflict("AFFILIATE_CHANGED", "Someone else changed this affiliate while you were editing. Reload to see their changes, then make yours again.");
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((f) => String(before[f]) !== String(input[f]));
    // The commission decides about money, so its values are kept; of the rest only which fields changed.
    const rates = changed.includes("commissionRate") ? { commission: `${input.commissionRate}%`, from: `${before.commissionRate}%` } : {};
    if (changed.length) await audit({ action: "AFFILIATE_UPDATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { changed, ...rates } });
    return this.detail(id);
  }

  /** Erases who it was. Sales and payouts stay for the accounts. */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("marketing", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM affiliate WHERE id = ${id} FOR UPDATE`;
      await findAffiliate(tx, id);
      if ((await this.totals(tx, id)).some((t) => t.due.greaterThan(0) || t.pending.greaterThan(0))) {
        throw conflict("COMMISSION_OPEN", "This affiliate still has commission that is pending or due. Pause them now, and delete them once everything is paid.");
      }
      await eraseAffiliateEmails(tx, id);
      await tx.affiliatePayout.updateMany({ where: { affiliateId: id }, data: { method: null, note: null } });
      await tx.affiliate.update({ where: { id }, data: { name: "Deleted affiliate", email: null, code: null, active: false, deletedAt: new Date(), updatedById: me.user.id } });
    });
    await audit({ action: "AFFILIATE_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id });
  }

  /** Records that everything due was paid. It doesn't move money: staff send it themselves. */
  @Post(":id/payouts")
  @RequirePermission("marketing", "edit")
  async pay(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { currency, amount, method, note } = parse(payoutSchema, body);
    const store = await getStoreSettings();
    await prisma.$transaction(async (tx) => {
      // Locked, so pressing the button twice records one; and the sales too, so a refund waits its turn.
      await tx.$queryRaw`SELECT id FROM affiliate WHERE id = ${id} FOR UPDATE`;
      const affiliate = await findAffiliate(tx, id);
      const sales = await tx.$queryRaw<{ orderId: string; open: Prisma.Decimal }[]>`
        SELECT s."orderId", s.commission - s.settled AS open
        FROM affiliate_sale s JOIN "order" o ON o.id = s."orderId"
        WHERE s."affiliateId" = ${id} AND o.currency = ${currency} AND s.commission <> s.settled AND ${PAYABLE}
        FOR UPDATE OF s`;
      const due = sales.reduce((sum, s) => sum.plus(s.open), ZERO);
      if (!due.equals(amount)) throw conflict("BALANCE_CHANGED", "The amount due has changed. Reload to see what it is now.");
      if (!due.greaterThan(0)) throw conflict("NOTHING_DUE", "There is nothing to pay.");
      const payout = await tx.affiliatePayout.create({ data: { affiliateId: id, currency, amount: due, method, note, createdById: me.user.id } });
      await tx.$executeRaw`
        UPDATE affiliate_sale SET settled = commission, "payoutId" = COALESCE("payoutId", ${payout.id})
        WHERE "orderId" IN (${Prisma.join(sales.map((s) => s.orderId))})`;
      await queuePayoutEmail(tx, affiliate, payout, store);
    });
    kickQueue();
    await audit({ action: "AFFILIATE_PAID", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { amount: `${amount} ${currency}` } });
    return this.detail(id);
  }

  private totals(tx: Prisma.TransactionClient, id: string) {
    return tx.$queryRaw<Totals[]>`SELECT * FROM (${SALE_TOTALS}) t WHERE "affiliateId" = ${id} ORDER BY currency`;
  }

  private async detail(id: string) {
    const a = await findAffiliate(prisma, id);
    const { currency } = await getStoreSettings();
    const [totals, paid, sales, payouts] = await Promise.all([
      this.totals(prisma, id),
      prisma.affiliatePayout.groupBy({ by: ["currency"], where: { affiliateId: id }, _sum: { amount: true } }),
      prisma.$queryRaw<SaleRow[]>`
        SELECT s."orderId", o.number, o.currency, s."createdAt", s.rate, s.base, s.commission, s.settled,
               CASE WHEN s.commission < s.settled THEN 'to_deduct'
                    WHEN s.settled > 0 THEN 'paid'
                    WHEN s.commission = 0 THEN 'none'
                    WHEN ${PAYABLE} THEN 'due'
                    ELSE 'pending' END AS status
        FROM affiliate_sale s JOIN "order" o ON o.id = s."orderId"
        WHERE s."affiliateId" = ${id}
        ORDER BY o.number DESC LIMIT ${ROWS}::int`,
      prisma.affiliatePayout.findMany({ where: { affiliateId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: ROWS, include: { createdBy: { select: { name: true } } } }),
    ]);
    const balance = (code: string) => {
      const t = totals.find((x) => x.currency === code);
      const text = (v: Prisma.Decimal | null | undefined) => moneyText(v ?? ZERO, digitsOf(code));
      return { currency: code, orders: t?.orders ?? 0, revenue: text(t?.revenue), pending: text(t?.pending), due: text(t?.due), paid: text(paid.find((p) => p.currency === code)?._sum.amount) };
    };
    return {
      id: a.id,
      name: a.name,
      email: a.email,
      code: a.code,
      active: a.active,
      commissionRate: a.commissionRate.toString(),
      discountRate: a.discountRate.toString(),
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      returnDays: RETURN_DAYS,
      /** The store's currency first; others only if there were sales in them. */
      balances: [...new Set([currency, ...totals.map((t) => t.currency)])].map(balance),
      /** Newest first, the latest 50. */
      sales: sales.map(({ rate: percent, base, commission, settled, ...s }) => {
        const text = (v: Prisma.Decimal) => moneyText(v, digitsOf(s.currency));
        return { ...s, rate: percent.toString(), base: text(base), commission: text(commission), settled: text(settled) };
      }),
      payouts: payouts.map((p) => ({ id: p.id, currency: p.currency, amount: moneyText(p.amount, digitsOf(p.currency)), method: p.method, note: p.note, by: p.createdBy?.name ?? null, createdAt: p.createdAt })),
    };
  }
}
