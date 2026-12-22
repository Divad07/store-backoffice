import { randomBytes } from "node:crypto";
import { BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Req } from "@nestjs/common";
import type { EmailTemplate, Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { readThumbnail } from "../catalog/media.js";
import { parse } from "../common/zod.js";
import { requireMedia } from "../content/media-library.js";
import { deliver } from "../mail/mailer.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { blankFor, originalOf, ORIGINALS } from "./defaults.js";
import { sampleValues } from "./order-emails.js";
import { sampleAffiliateValues } from "./affiliate-emails.js";
import { sampleReplyValues } from "../support/replies.js";
import { sampleReturnValues } from "../support/returns.js";
import { CAMPAIGN, fieldsOf, findProblems, imageIds, isAffiliateStep, isReturnStep, LAYOUT, layoutHtml, placeOf, publishedText, render, SUPPORT_REPLY, textSchema, TRIGGERS, withImages, type Kind, type TemplateText } from "./templates.js";

/** The version the person was editing. */
const versionSchema = z.object({ editedAt: z.iso.datetime() });

const MAX_TEMPLATES = 100;
const nameSchema = z.object({ name: z.string("Enter a name").trim().min(1, "Enter a name").max(80, "Use 80 characters or fewer for the name") });
const createSchema = nameSchema.extend({
  trigger: z.enum(TRIGGERS, "Choose when to send it"),
  /** Start with the text of another template. */
  copyFrom: z.string().nullish(),
});

type TemplateKind = Exclude<Kind, typeof CAMPAIGN>;
/** Campaigns have a row for the log, but no text here. */
const IS_TEMPLATE = { key: { not: CAMPAIGN }, deletedAt: null };
const kindOf = (t: EmailTemplate) => t.trigger as TemplateKind;
const notFound = () => new NotFoundException({ code: "TEMPLATE_NOT_FOUND", message: "This email doesn't exist any more." });

async function findTemplate(tx: Prisma.TransactionClient, key: string): Promise<EmailTemplate> {
  const template = await tx.emailTemplate.findFirst({ where: { AND: [IS_TEMPLATE, { key }] } });
  if (!template) throw notFound();
  return template;
}

/** Two emails with the same name can't be told apart in the log. */
async function requireFreeName(tx: Prisma.TransactionClient, name: string, exceptKey?: string) {
  const taken = await tx.emailTemplate.findFirst({ where: { name: { equals: name, mode: "insensitive" }, deletedAt: null, ...(exceptKey ? { key: { not: exceptKey } } : {}) } });
  if (taken) throw new ConflictException({ code: "NAME_TAKEN", message: `There already is an email called ${taken.name}. Choose another name.` });
}

/** The emails customers get about their orders, and the layout around them. Staff can add their own. */
@Controller("marketing/templates")
export class TemplatesController {
  @Get()
  @RequirePermission("marketing", "view")
  async list() {
    const rows = await prisma.emailTemplate.findMany({
      where: IS_TEMPLATE,
      orderBy: [{ createdAt: "asc" }, { name: "asc" }],
      include: { versions: { orderBy: { number: "desc" }, take: 1, select: { number: true, createdAt: true, createdBy: { select: { name: true } } } } },
    });
    // In the order of the steps that send them, the layout last.
    return rows
      .sort((a, b) => placeOf(a.trigger) - placeOf(b.trigger))
      .map((t) => {
        const latest = t.versions[0];
        return {
          key: t.key,
          name: t.name,
          trigger: t.trigger,
          builtIn: originalOf(t.key) !== null,
          enabled: t.enabled,
          hasDraft: t.draftHtml !== null,
          /** Null = the original text, or for one that staff added: not published yet. */
          published: latest ? { number: latest.number, by: latest.createdBy?.name ?? null, createdAt: latest.createdAt } : null,
        };
      });
  }

  /** A new template starts as a draft, switched off. */
  @Post()
  @RequirePermission("marketing", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { name, trigger, copyFrom } = parse(createSchema, body);
    const key = `custom_${randomBytes(6).toString("hex")}`;
    await prisma.$transaction(async (tx) => {
      // One at a time, so two people can't take the same name.
      await tx.$queryRaw`SELECT key FROM email_template WHERE key = ${LAYOUT} FOR UPDATE`;
      await requireFreeName(tx, name);
      if ((await tx.emailTemplate.count({ where: IS_TEMPLATE })) >= MAX_TEMPLATES) {
        throw new ConflictException({ code: "TOO_MANY_TEMPLATES", message: `You can have up to ${MAX_TEMPLATES} emails. Delete one you don't use first.` });
      }
      let text: TemplateText = blankFor(trigger);
      if (copyFrom) {
        const source = await findTemplate(tx, copyFrom);
        if (source.key === LAYOUT) throw new BadRequestException({ code: "NOT_POSSIBLE", message: "The layout can't be used as an email." });
        text = (await publishedText(tx, source.key)) ?? { subject: source.draftSubject ?? "", html: source.draftHtml ?? "" };
      }
      await tx.emailTemplate.create({ data: { key, name, trigger, draftSubject: text.subject, draftHtml: text.html } });
    });
    await audit({ action: "EMAIL_TEMPLATE_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: key, metadata: { template: key, name } });
    return this.detail(key);
  }

  @Put(":key/name")
  @RequirePermission("marketing", "edit")
  async rename(@Param("key") key: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { name } = parse(nameSchema, body);
    const before = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT key FROM email_template WHERE key = ${LAYOUT} FOR UPDATE`;
      const template = await findTemplate(tx, key);
      if (key === LAYOUT) throw new BadRequestException({ code: "NOT_POSSIBLE", message: "The layout can't be renamed." });
      await requireFreeName(tx, name, key);
      await tx.emailTemplate.update({ where: { key }, data: { name } });
      return template.name;
    });
    if (before !== name) await audit({ action: "EMAIL_TEMPLATE_RENAMED", actorId: me.user.id, ...clientInfo(req.headers), targetId: key, metadata: { template: key, name, from: before } });
    return { name };
  }

  /** Emails already sent stay in the log. The ones that come with the back office can only be switched off. */
  @Delete(":key")
  @HttpCode(204)
  @RequirePermission("marketing", "edit")
  async remove(@Param("key") key: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const template = await findTemplate(prisma, key);
    if (originalOf(key)) throw new BadRequestException({ code: "NOT_POSSIBLE", message: "This email comes with the back office. Switch it off instead." });
    const { count } = await prisma.emailTemplate.updateMany({ where: { key, deletedAt: null }, data: { deletedAt: new Date(), enabled: false, draftSubject: null, draftHtml: null } });
    if (!count) throw notFound();
    await audit({ action: "EMAIL_TEMPLATE_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: key, metadata: { template: key, name: template.name } });
  }

  @Get(":key")
  @RequirePermission("marketing", "view")
  get(@Param("key") key: string) {
    return this.detail(key);
  }

  /** Keep changes without showing them to customers. Mistakes are allowed here, not when publishing. */
  @Put(":key/draft")
  @RequirePermission("marketing", "edit")
  async saveDraft(@Param("key") key: string, @Body() body: unknown) {
    const template = await findTemplate(prisma, key);
    const text = parse(textSchema, body);
    const { editedAt } = parse(versionSchema, body);
    await requireMedia(imageIds(text.html));
    await this.change(prisma, key, editedAt, { draftSubject: text.subject, draftHtml: text.html });
    return this.detail(key);
  }

  /** Throw the draft away and go back to what customers get now. */
  @Post(":key/discard")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async discard(@Param("key") key: string, @Body() body: unknown) {
    const template = await findTemplate(prisma, key);
    if (!(await publishedText(prisma, template.key))) throw new ConflictException({ code: "NOT_PUBLISHED", message: "This email was never published, so there is nothing to go back to." });
    await this.change(prisma, key, parse(versionSchema, body).editedAt, { draftSubject: null, draftHtml: null });
    return this.detail(key);
  }

  @Post(":key/publish")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async publish(@Param("key") key: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const template = await findTemplate(prisma, key);
    const text = parse(textSchema, body);
    const { editedAt } = parse(versionSchema, body);
    this.requireCorrect(kindOf(template), text);
    await requireMedia(imageIds(text.html));
    const number = await prisma.$transaction(async (tx) => {
      // Also locks the row, so two people can't publish the same number.
      await this.change(tx, key, editedAt, { draftSubject: null, draftHtml: null });
      const last = await tx.emailTemplateVersion.aggregate({ where: { templateKey: key }, _max: { number: true } });
      const next = (last._max.number ?? 0) + 1;
      await tx.emailTemplateVersion.create({ data: { templateKey: key, number: next, ...text, createdById: me.user.id } });
      return next;
    });
    await audit({ action: "EMAIL_TEMPLATE_PUBLISHED", actorId: me.user.id, ...clientInfo(req.headers), targetId: key, metadata: { template: key, name: template.name, version: number } });
    return this.detail(key);
  }

  @Put(":key/enabled")
  @RequirePermission("marketing", "edit")
  async switch(@Param("key") key: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const template = await findTemplate(prisma, key);
    const { enabled } = parse(z.object({ enabled: z.boolean() }), body);
    if (key === LAYOUT) throw new BadRequestException({ code: "NOT_POSSIBLE", message: "The layout is always used." });
    if (template.trigger === SUPPORT_REPLY) throw new BadRequestException({ code: "NOT_POSSIBLE", message: "Support replies are always sent: staff write them on the ticket." });
    if (enabled && !(await publishedText(prisma, key))) throw new ConflictException({ code: "NOT_PUBLISHED", message: "Publish this email before switching it on." });
    const { count } = await prisma.emailTemplate.updateMany({ where: { key, enabled: !enabled, deletedAt: null }, data: { enabled } });
    if (count) await audit({ action: enabled ? "EMAIL_SWITCHED_ON" : "EMAIL_SWITCHED_OFF", actorId: me.user.id, ...clientInfo(req.headers), targetId: key, metadata: { template: key, name: template.name } });
    return { enabled };
  }

  /** The text on screen, filled with a made-up order, affiliate or support reply. */
  @Post(":key/preview")
  @HttpCode(200)
  @RequirePermission("marketing", "view")
  async preview(@Param("key") key: string, @Body() body: unknown) {
    const template = await findTemplate(prisma, key);
    const text = parse(textSchema, body);
    const removed = new Set<string>();
    const email = await this.sample(kindOf(template), text, (what) => removed.add(what));
    // Small copies inside the page: the preview can't sign in to fetch them, and they aren't public before they are saved.
    const html = await withImages(email.html, async (id) => {
      const image = await readThumbnail(id);
      return image ? `data:image/webp;base64,${image.toString("base64")}` : "";
    });
    return { ...email, html, problems: findProblems(kindOf(template), text), removed: [...removed].slice(0, 20) };
  }

  /** Send the text on screen to the person asking, and nobody else. */
  @Post(":key/test")
  @HttpCode(200)
  @RequirePermission("marketing", "edit")
  async test(@Param("key") key: string, @Body() body: unknown, @CurrentStaff() me: StaffContext) {
    const template = await findTemplate(prisma, key);
    const text = parse(textSchema, body);
    this.requireCorrect(kindOf(template), text);
    const email = await this.sample(kindOf(template), text);
    try {
      await deliver({ to: me.user.email, subject: `[Test] ${email.subject}`, text: email.text, html: await withImages(email.html) });
    } catch (err) {
      throw new BadGatewayException({ code: "EMAIL_NOT_SENT", message: `The test email couldn't be sent. ${(err as Error).message}` });
    }
    return { to: me.user.email };
  }

  private requireCorrect(kind: Kind, text: TemplateText) {
    const problems = findProblems(kind, text);
    if (problems.length) throw new BadRequestException({ code: "TEMPLATE_PROBLEMS", message: problems.join(" ") });
  }

  private async sample(kind: TemplateKind, text: TemplateText, onRemoved?: (what: string) => void) {
    const store = await getStoreSettings();
    const values = isAffiliateStep(kind) ? sampleAffiliateValues(store) : kind === SUPPORT_REPLY ? sampleReplyValues(store) : isReturnStep(kind) ? sampleReturnValues(store) : sampleValues(store);
    // The layout is shown around a typical email.
    if (kind === LAYOUT) return render("order_placed", (await publishedText(prisma, "order_placed")) ?? ORIGINALS.order_placed, text.html, values, onRemoved);
    return render(kind, text, await layoutHtml(prisma), values, onRemoved);
  }

  /** Refused if someone else saved or published since `editedAt`. */
  private async change(tx: Prisma.TransactionClient, key: string, editedAt: string, data: { draftSubject: string | null; draftHtml: string | null }) {
    const { count } = await tx.emailTemplate.updateMany({ where: { key, editedAt: new Date(editedAt), deletedAt: null }, data: { ...data, editedAt: new Date() } });
    if (!count) throw new ConflictException({ code: "TEMPLATE_CHANGED", message: "Someone else just changed this email. Copy your text if you want to keep it, then reload." });
  }

  private async detail(key: string) {
    const t = await prisma.emailTemplate.findFirst({
      where: { AND: [IS_TEMPLATE, { key }] },
      include: { versions: { orderBy: { number: "desc" }, take: 30, include: { createdBy: { select: { name: true } } } } },
    });
    if (!t) throw notFound();
    const original = originalOf(key);
    const latest = t.versions[0];
    return {
      key,
      name: t.name,
      trigger: t.trigger,
      enabled: t.enabled,
      editedAt: t.editedAt,
      draft: t.draftHtml === null ? null : { subject: t.draftSubject ?? "", html: t.draftHtml },
      published: latest ? { subject: latest.subject, html: latest.html } : original,
      /** Null for emails that staff added. */
      original,
      fields: fieldsOf(kindOf(t)),
      /** Newest first; the first is in use. Empty = the original is, if there is one. */
      versions: t.versions.map((v) => ({ number: v.number, subject: v.subject, html: v.html, by: v.createdBy?.name ?? null, createdAt: v.createdAt })),
    };
  }
}
