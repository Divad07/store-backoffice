import { Controller, Get, NotFoundException, Param, Query } from "@nestjs/common";
import type { EmailStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { can } from "../common/rbac.js";
import { parse } from "../common/zod.js";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { emailSummary, summaryFields } from "./emails.js";
import { LAYOUT, placeOf } from "./templates.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  /** A template's key. */
  kind: z.string().max(60).optional(),
  /** A campaign's id. */
  campaign: z.string().max(60).optional(),
  status: z.enum(["queued", "failed", "sent", "delivered", "opened", "clicked", "bounced", "complained"]).optional(),
  sort: z.enum(["created"]).default("created"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});
const statsSchema = z.object({ days: z.coerce.number().int().refine((n) => [7, 30, 90].includes(n), "Choose 7, 30 or 90 days").default(30) });

/** "ana@example.com" → "a***@example.com" */
const masked = (email: string | null) => email && email.replace(/^(.).*(?=@)/, "$1***");
/** An email to an affiliate says nothing about a customer. A campaign says who is a customer, a support reply what they asked, the others who bought something. */
async function accessOf(role: string) {
  const [orders, customers, support] = await Promise.all([can(role, "orders", "view"), can(role, "customers", "view"), can(role, "support", "view")]);
  const sees = (e: { affiliateId: string | null; campaignId: string | null; ticketId: string | null }) => Boolean(e.affiliateId) || (e.campaignId ? customers : e.ticketId ? support : orders);
  return { orders, customers, support, sees };
}
/** For roles that may not know: how an email went, but not who got it or what it said. */
const withoutBuyer = <T extends ReturnType<typeof emailSummary>>(e: T) => ({ ...e, toEmail: masked(e.toEmail), subject: "", orderId: null, ticketId: null, lastError: null });

/** The log of emails to customers, and the numbers. */
@Controller("marketing/emails")
export class EmailsController {
  @Get()
  @RequirePermission("marketing", "view")
  async list(@Query() query: unknown, @CurrentStaff() me: StaffContext) {
    const { page, pageSize, q, kind, campaign, status, dir } = parse(listSchema, query);
    const access = await accessOf(me.user.role);
    const number = q && /^#?\d{1,9}$/.test(q) ? Number(q.replace("#", "")) : null;
    const where: Prisma.EmailMessageWhereInput = {
      ...(kind ? { kind } : {}),
      ...(campaign ? { campaignId: campaign } : {}),
      ...(status ? { status: { in: status === "queued" ? ["QUEUED", "SENDING"] : [status.toUpperCase() as EmailStatus] } } : {}),
      ...(q
        ? {
            OR: [
              ...(number !== null ? [{ order: { number } }] : []),
              // Finding an address or a name would reveal it.
              {
                AND: [
                  { OR: [{ toEmail: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }] },
                  {
                    OR: [
                      { affiliateId: { not: null } },
                      ...(access.customers ? [{ campaignId: { not: null } }] : []),
                      ...(access.support ? [{ ticketId: { not: null } }] : []),
                      ...(access.orders ? [{ campaignId: null, ticketId: null }] : []),
                    ],
                  },
                ],
              },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.emailMessage.count({ where }),
      prisma.emailMessage.findMany({ where, orderBy: [{ createdAt: dir }, { id: dir }], skip: (page - 1) * pageSize, take: pageSize, select: { ...summaryFields, order: { select: { number: true } } } }),
    ]);
    const items = rows.map(({ order, ...e }) => {
      const summary = { ...emailSummary(e), orderNumber: order?.number ?? null };
      return access.sees(e) ? summary : withoutBuyer(summary);
    });
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /**
   * Counts by the day an email was made, in the store's time zone. "Sent" left this server; the rest is what
   * Resend reported. An email that was opened or clicked was also delivered, even if that report got lost.
   */
  @Get("stats")
  @RequirePermission("marketing", "view")
  async stats(@Query() query: unknown) {
    const { days } = parse(statsSchema, query);
    const { timezone } = await getStoreSettings();
    const [byDay, byKind] = await Promise.all([
      prisma.$queryRaw<{ date: string; sent: number; delivered: number; problems: number }[]>`
        WITH days AS (
          SELECT d AS day,
                 (d AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS starts,
                 ((d + interval '1 day') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS ends
          FROM (SELECT date_trunc('day', now() AT TIME ZONE ${timezone}) - make_interval(days => n) AS d
                FROM generate_series(0, ${days - 1}::int) AS n) AS local
        )
        SELECT to_char(day, 'YYYY-MM-DD') AS date,
               COUNT(e."sentAt")::int AS sent,
               COUNT(COALESCE(e."deliveredAt", e."openedAt", e."clickedAt", e."complainedAt"))::int AS delivered,
               COUNT(e.id) FILTER (WHERE e.status IN ('FAILED', 'BOUNCED'))::int AS problems
        FROM days LEFT JOIN email_message e ON e."createdAt" >= starts AND e."createdAt" < ends
        GROUP BY day ORDER BY day`,
      prisma.$queryRaw<{ kind: string; name: string; trigger: string; deleted: boolean; waiting: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number }[]>`
        SELECT t.key AS kind, t.name, t.trigger, t."deletedAt" IS NOT NULL AS deleted,
               COUNT(*) FILTER (WHERE status IN ('QUEUED', 'SENDING'))::int AS waiting,
               COUNT("sentAt")::int AS sent,
               COUNT(COALESCE("deliveredAt", "openedAt", "clickedAt", "complainedAt"))::int AS delivered,
               COUNT(COALESCE("openedAt", "clickedAt"))::int AS opened,
               COUNT("clickedAt")::int AS clicked,
               COUNT("bouncedAt")::int AS bounced,
               COUNT("complainedAt")::int AS complained,
               COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed
        FROM email_template t LEFT JOIN email_message e ON e.kind = t.key AND e."createdAt" >= ((date_trunc('day', now() AT TIME ZONE ${timezone}) - make_interval(days => ${days - 1}::int)) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'
        WHERE t.key <> ${LAYOUT}
        GROUP BY t.key
        HAVING t."deletedAt" IS NULL OR COUNT(e.id) > 0
        ORDER BY t."createdAt", t.name`,
    ]);
    return {
      /** "console" = emails are printed in the server logs, not sent. `tracking` = Resend can report back. */
      mail: { driver: config.MAIL_DRIVER, tracking: Boolean(config.RESEND_WEBHOOK_SECRET) },
      byDay,
      /** One row per template, in the order of the steps that send them, then one for all campaigns. Deleted ones only if they were sent in this period. */
      byKind: byKind.sort((a, b) => placeOf(a.trigger) - placeOf(b.trigger)),
    };
  }

  @Get(":id")
  @RequirePermission("marketing", "view")
  async get(@Param("id") id: string, @CurrentStaff() me: StaffContext) {
    const email = await prisma.emailMessage.findUnique({ where: { id }, include: { order: { select: { number: true } }, template: { select: { name: true } }, campaign: { select: { name: true } } } });
    if (!email) throw new NotFoundException({ code: "EMAIL_NOT_FOUND", message: "This email doesn't exist any more." });
    const access = await accessOf(me.user.role);
    const summary = { ...emailSummary(email), orderNumber: email.order?.number ?? null, campaignName: email.campaign?.name ?? null };
    /** `html` is null when the customer was erased, and for roles that may not know who got it. */
    return access.sees(email) ? { ...summary, html: email.html, contentHidden: false } : { ...withoutBuyer(summary), html: null, contentHidden: true };
  }
}
