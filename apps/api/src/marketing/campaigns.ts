/** Campaigns: one email to a group of customers who agreed to receive them. Who gets it, what it looks like, and how it starts. */
import { randomBytes } from "node:crypto";
import { Prisma, type Campaign } from "@prisma/client";
import { z } from "zod";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings, type StoreSettings } from "../store/store-settings.js";
import { CAMPAIGN, escapeHtml, layoutHtml, render, storeValues, withImages, type TemplateText } from "./templates.js";

// ---------- Who gets it ----------

const needsDays = (orders: string) => orders === "RECENT" || orders === "LAPSED";
export const audienceSchema = z
  .object({
    /** Customers with any of these. Empty = all of them. */
    tags: z.array(z.string().min(1).max(40)).max(50, "Choose up to 50 tags").default([]),
    orders: z.string("Choose which orders count").toUpperCase().pipe(z.enum(["ANY", "ORDERED", "NEVER", "RECENT", "LAPSED"], "Choose which orders count")),
    days: z.number("Enter the number of days").int("Enter a whole number of days").min(1, "Enter at least 1 day").max(3650, "Enter up to 3,650 days").nullish(),
  })
  .refine((a) => !needsDays(a.orders) || a.days, { message: "Enter the number of days", path: ["days"] })
  .transform((a) => ({ tags: [...new Set(a.tags)], orders: a.orders, days: needsDays(a.orders) ? a.days! : null }));
export type Audience = z.output<typeof audienceSchema>;

export const audienceOf = (c: Pick<Campaign, "audienceTags" | "audienceOrders" | "audienceDays">): Audience => ({ tags: c.audienceTags, orders: c.audienceOrders, days: c.audienceDays });

/** Always and only people who are subscribed at this moment. */
function inAudience({ tags, orders, days }: Audience): Prisma.Sql {
  // Orders from before someone was a customer are found by their address, like on the customer page.
  const ordered = (since: number | null) => Prisma.sql`EXISTS (
    SELECT 1 FROM "order" o WHERE (o."customerId" = c.id OR (o."customerId" IS NULL AND o.email = c.email)) AND o.fulfilment <> 'CANCELLED'
    ${since ? Prisma.sql`AND o."createdAt" >= (now() AT TIME ZONE 'UTC') - make_interval(days => ${since}::int)` : Prisma.empty})`;
  const byOrders = {
    ANY: Prisma.sql`TRUE`,
    ORDERED: ordered(null),
    NEVER: Prisma.sql`NOT ${ordered(null)}`,
    RECENT: ordered(days),
    LAPSED: Prisma.sql`(${ordered(null)} AND NOT ${ordered(days)})`,
  }[orders];
  return Prisma.sql`c."subscribedAt" IS NOT NULL AND c.email IS NOT NULL AND ${tags.length ? Prisma.sql`c.tags && ${tags}::text[]` : Prisma.sql`TRUE`} AND ${byOrders}`;
}

export async function countAudience(audience: Audience): Promise<number> {
  const [row] = await prisma.$queryRaw<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM customer c WHERE ${inAudience(audience)}`;
  return row!.count;
}

// ---------- What it looks like ----------

const publicUrl = config.BETTER_AUTH_URL.replace(/\/$/, "");
/** A page with a button. Opening it changes nothing, because mail scanners open every link. */
const unsubscribePage = (token: string) => `${publicUrl}/unsubscribe/${token}`;

/** For the customer's email app, which shows its own unsubscribe button (RFC 8058). Gmail and Yahoo ask for this. */
export const unsubscribeHeaders = (token: string) => ({
  "List-Unsubscribe": `<${publicUrl}/api/unsubscribe/${token}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

/** Library images are still media:<id>. The unsubscribe line is always there, whatever the text and the layout say. */
function renderCampaign(text: TemplateText, layout: string, store: StoreSettings, customerName: string, token: string, onRemoved?: (what: string) => void) {
  const footer = `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e7ebef;font-size:13px;color:#5a6672;">You get this email because you agreed to receive news from ${escapeHtml(store.name)}. <a href="${unsubscribePage(token)}" style="color:#5a6672;">Unsubscribe</a></p>`;
  return render(CAMPAIGN, text, layout, { ...storeValues(store), customer_name: customerName }, onRemoved, footer);
}

/** With a made-up customer, for previews and tests. Its unsubscribe link says that it is an example. */
export async function sampleCampaign(text: TemplateText, onRemoved?: (what: string) => void) {
  return renderCampaign(text, await layoutHtml(prisma), await getStoreSettings(), "Ana Reyes", "example", onRemoved);
}

// ---------- Starting ----------

const INSERT_AT_ONCE = 500;

/** Put the emails of one campaign that is due in the queue. False = none is due. */
async function startNext(): Promise<boolean> {
  let id: string | undefined;
  try {
    return await prisma.$transaction(
      async (tx) => {
        // Locked, so only one server starts it, and nobody can cancel it halfway.
        const [due] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM campaign WHERE status = 'SCHEDULED' AND "scheduledAt" <= (now() AT TIME ZONE 'UTC') ORDER BY "scheduledAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
        if (!due) return false;
        id = due.id;
        const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
        const customers = await tx.$queryRaw<{ id: string; name: string; email: string }[]>`SELECT c.id, c.name, c.email FROM customer c WHERE ${inAudience(audienceOf(campaign))} ORDER BY c.id`;

        // Made once, with marks where each customer's name and link go: making it again for thousands of people takes too long.
        const [nameMark, tokenMark] = [randomBytes(12).toString("hex"), randomBytes(12).toString("hex")];
        const email = renderCampaign(campaign, await layoutHtml(tx), await getStoreSettings(), nameMark, tokenMark);
        const html = await withImages(email.html);
        for (let i = 0; i < customers.length; i += INSERT_AT_ONCE) {
          await tx.emailMessage.createMany({
            data: customers.slice(i, i + INSERT_AT_ONCE).map((c) => {
              const unsubscribeToken = randomBytes(24).toString("base64url");
              const fill = (text: string, name: string) => text.replaceAll(nameMark, () => name).replaceAll(tokenMark, unsubscribeToken);
              return {
                kind: CAMPAIGN, campaignId: campaign.id, customerId: c.id, toEmail: c.email, unsubscribeToken,
                subject: fill(email.subject, c.name), html: fill(html, escapeHtml(c.name)), text: fill(email.text, c.name),
              };
            }),
          });
        }
        await tx.campaign.update({ where: { id }, data: { status: "STARTED", startedAt: new Date(), recipients: customers.length } });
        return true;
      },
      { timeout: 120_000 },
    );
  } catch (err) {
    console.error(`[mail] campaign ${id ?? ""} couldn't start, it will be tried again`, err);
    if (!id) return false;
    // Later, so it doesn't hold up the others.
    await prisma.campaign.updateMany({ where: { id, status: "SCHEDULED" }, data: { scheduledAt: new Date(Date.now() + 5 * 60_000) } });
    return true;
  }
}

export async function startDueCampaigns(): Promise<void> {
  while (await startNext());
}

// ---------- How it went ----------

/** An order counts for a campaign when it was placed within this many days after the customer clicked. */
export const ORDER_DAYS = 7;

export interface Counts { waiting: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number; unsubscribed: number }
const NONE: Counts = { waiting: 0, sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, failed: 0, unsubscribed: 0 };

export async function countsOf(campaignIds: string[]): Promise<(id: string) => Counts> {
  const rows = !campaignIds.length ? [] : await prisma.$queryRaw<(Counts & { id: string })[]>`
    SELECT "campaignId" AS id,
           COUNT(*) FILTER (WHERE status IN ('QUEUED', 'SENDING'))::int AS waiting,
           COUNT("sentAt")::int AS sent,
           COUNT(COALESCE("deliveredAt", "openedAt", "clickedAt", "complainedAt"))::int AS delivered,
           COUNT(COALESCE("openedAt", "clickedAt"))::int AS opened,
           COUNT("clickedAt")::int AS clicked,
           COUNT("bouncedAt")::int AS bounced,
           COUNT("complainedAt")::int AS complained,
           COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
           COUNT("unsubscribedAt")::int AS unsubscribed
    FROM email_message WHERE "campaignId" = ANY(${campaignIds}) GROUP BY "campaignId"`;
  const found = new Map(rows.map(({ id, ...counts }) => [id, counts]));
  return (id) => found.get(id) ?? NONE;
}

/** Orders that followed a click, cancelled ones left out. Revenue is what was paid, after refunds, in the store's currency. */
export async function ordersAfter(campaign: Campaign, currency: string): Promise<{ orders: number; revenue: Prisma.Decimal }> {
  if (!campaign.startedAt) return { orders: 0, revenue: new Prisma.Decimal(0) };
  const [row] = await prisma.$queryRaw<{ orders: number; revenue: Prisma.Decimal }[]>`
    SELECT COUNT(*)::int AS orders, COALESCE(SUM(o.total - o."refundedTotal") FILTER (WHERE o.payment <> 'PENDING' AND o.currency = ${currency}), 0) AS revenue
    FROM "order" o
    WHERE o.fulfilment <> 'CANCELLED' AND EXISTS (
      SELECT 1 FROM email_message e
      WHERE e."campaignId" = ${campaign.id} AND o."createdAt" >= e."clickedAt" AND o."createdAt" < e."clickedAt" + make_interval(days => ${ORDER_DAYS}::int)
        AND (o."customerId" = e."customerId" OR (o."customerId" IS NULL AND o.email = e."toEmail")))`;
  return row!;
}
