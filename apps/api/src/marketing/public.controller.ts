/** What works without signing in: images inside emails, unsubscribing from campaigns, and Resend's delivery reports. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { BadRequestException, Controller, Get, Headers, HttpCode, NotFoundException, Param, Post, Req, Res, StreamableFile } from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import { Public } from "../auth/auth.guard.js";
import { readMedia } from "../catalog/media.js";
import { config } from "../config.js";
import { unsubscribe } from "../customers/consent.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreName } from "../store/store-settings.js";
import { recordEvent } from "./emails.js";
import { templatesUsing } from "./templates.js";

@Controller("email-images")
export class EmailImagesController {
  /** Only images that an email uses are public; the rest of the media library stays private. */
  @Get(":id")
  @Public()
  async file(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const media = await prisma.media.findUnique({ where: { id }, select: { id: true, contentType: true } });
    const data = media && (await templatesUsing(media.id)).length ? await readMedia(media.id) : null;
    if (!media || !data) throw new NotFoundException({ code: "IMAGE_NOT_FOUND", message: "No such image" });
    res.setHeader("Cache-Control", "public, max-age=86400");
    return new StreamableFile(data, { type: media.contentType });
  }
}

/** The token in a campaign email is all it takes: people can't be asked to sign in to stop getting emails. */
@Controller("unsubscribe")
export class UnsubscribeController {
  /** Changes nothing, so mail scanners that open every link don't unsubscribe anyone. */
  @Get(":token")
  @Public()
  async look(@Param("token") token: string) {
    const { customer } = await this.find(token);
    // A customer who was deleted gets nothing any more either.
    return { store: await getStoreName(), subscribed: Boolean(customer?.subscribedAt) };
  }

  /** From the page's button, or from the customer's email app (RFC 8058). Doing it twice is fine. */
  @Post(":token")
  @HttpCode(200)
  @Public()
  async leave(@Param("token") token: string) {
    const { id, customer } = await this.find(token);
    if (customer) {
      await prisma.$transaction(async (tx) => {
        if (await unsubscribe(tx, customer.id, "LINK")) await tx.emailMessage.updateMany({ where: { id, unsubscribedAt: null }, data: { unsubscribedAt: new Date() } });
      });
    }
    return { store: await getStoreName(), subscribed: false };
  }

  private async find(token: string) {
    const email = await prisma.emailMessage.findUnique({ where: { unsubscribeToken: token }, select: { id: true, customer: { select: { id: true, subscribedAt: true } } } });
    if (!email) throw new NotFoundException({ code: "LINK_NOT_VALID", message: "This link isn't valid." });
    return email;
  }
}

const MAX_AGE_SECONDS = 300;

/** Resend signs its webhooks the Svix way: HMAC-SHA256 of "id.timestamp.body". */
function isSigned(secret: string, body: Buffer, id = "", timestamp = "", signatures = ""): boolean {
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!id || !timestamp || !(age <= MAX_AGE_SECONDS)) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.`).update(body).digest();
  return signatures.split(" ").some((s) => {
    if (!s.startsWith("v1,")) return false;
    const given = Buffer.from(s.slice(3), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const eventSchema = z.object({
  type: z.string(),
  created_at: z.string().optional(),
  data: z.object({
    email_id: z.string().optional(),
    // { name: value }, or the list of { name, value } we sent.
    tags: z.union([z.array(z.object({ name: z.string(), value: z.string() })), z.record(z.string(), z.string())]).nullish().catch(null),
    bounce: z.object({ message: z.string().optional(), type: z.string().optional() }).nullish().catch(null),
    click: z.object({ link: z.string().optional() }).nullish().catch(null),
    failed: z.object({ reason: z.string().optional() }).nullish().catch(null),
  }),
});

@Controller("webhooks")
export class ResendWebhookController {
  @Post("resend")
  @HttpCode(200)
  @Public()
  async resend(@Req() req: Request, @Headers("svix-id") id?: string, @Headers("svix-timestamp") timestamp?: string, @Headers("svix-signature") signature?: string) {
    const secret = config.RESEND_WEBHOOK_SECRET;
    if (!secret) throw new NotFoundException({ code: "NOT_SET_UP", message: "RESEND_WEBHOOK_SECRET is not set" });
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || !isSigned(secret, body, id, timestamp, signature)) throw new BadRequestException({ code: "BAD_SIGNATURE", message: "The signature is wrong" });
    let json: unknown;
    try {
      json = JSON.parse(body.toString("utf8"));
    } catch {
      throw new BadRequestException({ code: "BAD_BODY", message: "The body isn't JSON" });
    }
    // Events about other things (contacts, domains) don't look like this; they are fine, just not for us.
    const event = eventSchema.safeParse(json);
    if (event.success) {
      const { type, created_at, data } = event.data;
      const at = new Date(created_at ?? Date.now());
      const tags = Array.isArray(data.tags) ? Object.fromEntries(data.tags.map((t) => [t.name, t.value])) : data.tags;
      await recordEvent({
        // Leaving isn't interest in the campaign, though the email was opened for it.
        type: type === "email.clicked" && data.click?.link?.includes("/unsubscribe/") ? "email.opened" : type,
        at: Number.isNaN(at.getTime()) ? new Date() : at,
        emailId: tags?.email_id,
        providerId: data.email_id,
        reason: data.bounce?.message ?? data.failed?.reason,
        // Such as a full mailbox.
        temporary: data.bounce?.type?.toLowerCase() === "transient",
      });
    }
    return { received: true };
  }
}
