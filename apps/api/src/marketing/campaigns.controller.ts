import { BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Campaign, CampaignStatus, Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo, type AuditAction } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { readThumbnail } from "../catalog/media.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { config } from "../config.js";
import { requireMedia } from "../content/media-library.js";
import { usedTags } from "../customers/customers.js";
import { deliver } from "../mail/mailer.js";
import { digitsOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { audienceOf, audienceSchema, countAudience, countsOf, ORDER_DAYS, ordersAfter, sampleCampaign, unsubscribeHeaders, type Counts } from "./campaigns.js";
import { blankFor } from "./defaults.js";
import { campaignSender, kickQueue } from "./emails.js";
import { CAMPAIGN, fieldsOf, findProblems, imageIds, textSchema, withImages, type TemplateText } from "./templates.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["draft", "scheduled", "started"]).optional(),
  sort: z.enum(["newest", "name"]).default("newest"),
  dir: z.enum(["asc", "desc"]).optional(),
});
const nameSchema = z.object({ name: z.string("Enter a name").trim().min(1, "Enter a name").max(80, "Use 80 characters or fewer for the name") });
/** The version the person was looking at. */
const versionSchema = z.object({ editedAt: z.iso.datetime() });
/** Null = now. */
const sendSchema = versionSchema.extend({ at: z.iso.datetime("Choose a date and time").nullable() });

const MAX_AHEAD_MS = 366 * 24 * 3600_000;

type WithMaker = Campaign & { createdBy: { name: string } | null };
const withMaker = { createdBy: { select: { name: true } } } as const;

/** "Sending" while some emails are still waiting. */
const shownStatus = (c: Campaign, counts: Counts) =>
  c.status !== "STARTED" ? (c.status.toLowerCase() as "draft" | "scheduled") : c.stoppedAt ? "stopped" : counts.waiting ? "sending" : "sent";

const summary = (c: WithMaker, counts: Counts) => ({
  id: c.id, name: c.name, subject: c.subject, status: shownStatus(c, counts), scheduledAt: c.scheduledAt, startedAt: c.startedAt, stoppedAt: c.stoppedAt,
  recipients: c.recipients, counts, createdAt: c.createdAt, by: c.createdBy?.name ?? null,
});

async function findCampaign(id: string): Promise<WithMaker> {
  const campaign = await prisma.campaign.findUnique({ where: { id }, include: withMaker });
  if (!campaign) throw new NotFoundException({ code: "CAMPAIGN_NOT_FOUND", message: "This campaign doesn't exist any more." });
  return campaign;
}

function requireCorrect(text: TemplateText) {
  const problems = findProblems(CAMPAIGN, text);
  if (problems.length) throw new BadRequestException({ code: "TEMPLATE_PROBLEMS", message: problems.join(" ") });
}

/** Emails to groups of customers who agreed to receive them. */
@Controller("marketing/campaigns")
export class CampaignsController {
  @Get()
  @RequirePermission("marketing", "view")
  async list(@Query() query: unknown) {
    const { page, pageSize, q, status, sort, dir } = parse(listSchema, query);
    const where: Prisma.CampaignWhereInput = {
      ...(status ? { status: status.toUpperCase() as CampaignStatus } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.campaign.count({ where }),
      prisma.campaign.findMany({ where, orderBy: [sort === "name" ? { name: dir ?? "asc" } : { createdAt: dir ?? "desc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize, include: withMaker }),
    ]);
    const counts = await countsOf(rows.map((c) => c.id));
    return { items: rows.map((c) => summary(c, counts(c.id))), total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /** What the screens need to know besides the campaigns. */
  @Get("options")
  @RequirePermission("marketing", "view")
  async options() {
    const [tags, subscribed, store] = await Promise.all([usedTags(), prisma.customer.count({ where: { subscribedAt: { not: null } } }), getStoreSettings()]);
    return {
      tags,
      subscribed,
      /** Commercial emails have to say where the sender is, in many countries. */
      hasAddress: Boolean(store.addressLine1 && store.city),
      mail: { driver: config.MAIL_DRIVER, tracking: Boolean(config.RESEND_WEBHOOK_SECRET) },
    };
  }

  /** How many customers would get it now. */
  @Post("audience")
  @HttpCode(200)
  @RequirePermission("marketing", "view")
  async audience(@Body() body: unknown) {
    return { count: await countAudience(parse(audienceSchema, body)) };
  }

  @Post("preview")
  @HttpCode(200)
  @RequirePermission("marketing", "view")
  async preview(@Body() body: unknown) {
    const text = parse(textSchema, body);
    const removed = new Set<string>();
    const email = await sampleCampaign(text, (what) => removed.add(what));
    const html = await withImages(email.html, async (id) => {
      const image = await readThumbnail(id);
      return image ? `data:image/webp;base64,${image.toString("base64")}` : "";
    });
    return { ...email, html, problems: findProblems(CAMPAIGN, text), removed: [...removed].slice(0, 20) };
  }

  /** Send the text on screen to the person asking, and nobody else. */
  @Post("test")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async test(@Body() body: unknown, @CurrentStaff() me: StaffContext) {
    const text = parse(textSchema, body);
    requireCorrect(text);
    const email = await sampleCampaign(text);
    const store = await getStoreSettings();
    try {
      await deliver({
        to: me.user.email, subject: `[Test] ${email.subject}`, text: email.text, html: await withImages(email.html),
        from: campaignSender(store.name), replyTo: store.contactEmail ?? undefined, headers: unsubscribeHeaders("example"),
      });
    } catch (err) {
      throw new BadGatewayException({ code: "EMAIL_NOT_SENT", message: `The test email couldn't be sent. ${(err as Error).message}` });
    }
    return { to: me.user.email };
  }

  @Post()
  @RequirePermission("marketing", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { name, copyFrom } = parse(nameSchema.extend({ copyFrom: z.string().nullish() }), body);
    const source = copyFrom ? await findCampaign(copyFrom) : null;
    const { subject, html } = source ?? blankFor(CAMPAIGN);
    const { id } = await prisma.campaign.create({
      data: { name, subject, html, createdById: me.user.id, ...(source ? { audienceTags: source.audienceTags, audienceOrders: source.audienceOrders, audienceDays: source.audienceDays } : {}) },
    });
    await this.log("CAMPAIGN_CREATED", { id, name }, me, req);
    return this.detail(id);
  }

  @Get(":id")
  @RequirePermission("marketing", "view")
  get(@Param("id") id: string) {
    return this.detail(id);
  }

  /** Mistakes in the text are allowed here, not when sending. */
  @Put(":id")
  @RequirePermission("marketing", "edit")
  async save(@Param("id") id: string, @Body() body: unknown) {
    const { name } = parse(nameSchema, body);
    const text = parse(textSchema, body);
    const { audience } = parse(z.object({ audience: audienceSchema }), body);
    const { editedAt } = parse(versionSchema, body);
    await findCampaign(id);
    await requireMedia(imageIds(text.html));
    await this.change(id, editedAt, { name, ...text, audienceTags: audience.tags, audienceOrders: audience.orders, audienceDays: audience.days });
    return this.detail(id);
  }

  /** Only before it was sent: afterwards it is the record of what customers got. */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("marketing", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const campaign = await findCampaign(id);
    const { count } = await prisma.campaign.deleteMany({ where: { id, status: "DRAFT" } });
    if (!count) throw new ConflictException({ code: "NOT_POSSIBLE", message: campaign.status === "SCHEDULED" ? "This campaign is scheduled. Cancel the schedule first." : "This campaign was sent, so it can't be deleted." });
    await this.log("CAMPAIGN_DELETED", campaign, me, req);
  }

  /** Send it now or later. Who gets it is decided when it starts, so someone who unsubscribes before that gets nothing. */
  @Post(":id/send")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async send(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { editedAt, at } = parse(sendSchema, body);
    const campaign = await findCampaign(id);
    const when = at ? new Date(at) : new Date();
    if (at && when.getTime() <= Date.now()) throw new BadRequestException({ code: "IN_THE_PAST", message: "Choose a time in the future." });
    if (when.getTime() > Date.now() + MAX_AHEAD_MS) throw new BadRequestException({ code: "TOO_FAR_AHEAD", message: "Choose a time within a year." });
    requireCorrect(campaign);
    await requireMedia(imageIds(campaign.html));
    if (!at && !(await countAudience(audienceOf(campaign)))) {
      throw new ConflictException({ code: "NOBODY", message: "Nobody in this audience agreed to receive campaigns, so there is no one to send it to." });
    }
    await this.change(id, editedAt, { status: "SCHEDULED", scheduledAt: when });
    await this.log(at ? "CAMPAIGN_SCHEDULED" : "CAMPAIGN_SENT", campaign, me, req, at ? { at } : {});
    if (!at) kickQueue();
    return this.detail(id);
  }

  /** Back to a draft, as long as it hasn't started. */
  @Post(":id/cancel")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async cancel(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const campaign = await findCampaign(id);
    const { count } = await prisma.campaign.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "DRAFT", scheduledAt: null } });
    if (!count) throw new ConflictException({ code: "NOT_POSSIBLE", message: "This campaign isn't waiting any more. Reload to see where it is now." });
    await this.log("CAMPAIGN_CANCELLED", campaign, me, req);
    return this.detail(id);
  }

  /** Emails that are still waiting are never sent. The others can't be called back. */
  @Post(":id/stop")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async stop(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const campaign = await findCampaign(id);
    const left = await prisma.$transaction(async (tx) => {
      const { count } = await tx.emailMessage.deleteMany({ where: { campaignId: id, status: "QUEUED" } });
      if (!count) throw new ConflictException({ code: "NOT_POSSIBLE", message: "Nothing is waiting to be sent any more." });
      await tx.campaign.update({ where: { id }, data: { stoppedAt: new Date() } });
      return count;
    });
    await this.log("CAMPAIGN_STOPPED", campaign, me, req, { notSent: left });
    return this.detail(id);
  }

  private log(action: AuditAction, campaign: Pick<Campaign, "id" | "name">, me: StaffContext, req: Request, extra: Prisma.InputJsonObject = {}) {
    return audit({ action, actorId: me.user.id, ...clientInfo(req.headers), targetId: campaign.id, metadata: { name: campaign.name, ...extra } });
  }

  /** Only drafts can be changed. Refused if someone else did since `editedAt`. */
  private async change(id: string, editedAt: string, data: Prisma.CampaignUncheckedUpdateManyInput) {
    const { count } = await prisma.campaign.updateMany({ where: { id, status: "DRAFT", editedAt: new Date(editedAt) }, data: { ...data, editedAt: new Date() } });
    if (!count) throw new ConflictException({ code: "CAMPAIGN_CHANGED", message: "Someone else just changed or sent this campaign. Copy your text if you want to keep it, then reload." });
  }

  private async detail(id: string) {
    const [campaign, counts, { currency }] = await Promise.all([findCampaign(id), countsOf([id]), getStoreSettings()]);
    const { orders, revenue } = await ordersAfter(campaign, currency);
    const audience = audienceOf(campaign);
    return {
      ...summary(campaign, counts(id)),
      html: campaign.html,
      audience: { ...audience, orders: audience.orders.toLowerCase() },
      editedAt: campaign.editedAt,
      fields: fieldsOf(CAMPAIGN),
      /** Placed within `days` days after a click. */
      result: { orders, revenue: moneyText(revenue, digitsOf(currency)), days: ORDER_DAYS },
    };
  }
}
