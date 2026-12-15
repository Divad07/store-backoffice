import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { BadRequestException, Body, Controller, HttpCode, HttpException, HttpStatus, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { parse } from "../common/zod.js";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";
import { auth } from "./auth.js";
import { Allow2faSetup, CurrentStaff, type StaffContext } from "./auth.guard.js";
import { CODE_MINUTES, deliverCode, getTwoFactorState, maskPhone, normalizePhone, recordMethodChange } from "./two-factor-method.js";

const startSchema = z.object({
  method: z.enum(["email", "sms"]),
  password: z.string().min(1).max(128),
  phoneNumber: z.string().max(32).optional(),
});
const confirmSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });

/** Wait between codes for one person, and wrong tries allowed per code. */
const RESEND_AFTER_MS = 30_000;
const MAX_ATTEMPTS = 5;

interface PendingChange {
  method: "email" | "sms";
  phoneNumber: string | null;
  codeHash: string;
  attempts: number;
}

const pendingId = (userId: string) => `2fa-change:${userId}`;
const hashCode = (userId: string, code: string) => createHmac("sha256", config.BETTER_AUTH_SECRET).update(`${userId}:${code}`).digest("hex");
const newCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");
const fail = (code: string, message: string, status = HttpStatus.BAD_REQUEST) => new HttpException({ code, message }, status);

async function checkPassword(userId: string, password: string) {
  const account = await prisma.account.findFirst({ where: { userId, providerId: "credential" }, select: { password: true } });
  const ctx = await auth.$context;
  if (!account?.password || !(await ctx.password.verify({ hash: account.password, password }))) {
    throw fail("INVALID_PASSWORD", "That password isn't right.");
  }
}

/**
 * Set up or change your own sign-in method to an emailed or texted code. The new method only
 * takes effect once a code sent to the new email or phone is typed back, so a typo in a phone
 * number can never lock someone out. (Authenticator apps use Better Auth's /two-factor/enable.)
 */
@Controller("me/two-factor")
@Allow2faSetup()
export class TwoFactorController {
  /** Check the password, then send a code to the new email address or phone. */
  @Post("start")
  @HttpCode(200)
  async start(@CurrentStaff() staff: StaffContext, @Body() body: unknown) {
    const input = parse(startSchema, body);
    await checkPassword(staff.user.id, input.password);

    let phoneNumber: string | null = null;
    if (input.method === "sms") {
      phoneNumber = normalizePhone(input.phoneNumber ?? "");
      if (!phoneNumber) throw fail("INVALID_PHONE", "Enter a mobile number with its country code, such as +1 555 123 4567.");
    }

    const current = await getTwoFactorState(staff.user.id);
    if (current.method === input.method && (input.method === "email" || current.phoneNumber === phoneNumber)) {
      throw fail("ALREADY_IN_USE", input.method === "email" ? "You already get sign-in codes by email." : "You already get sign-in codes at this number.");
    }

    await this.send(staff, { method: input.method, phoneNumber });
    return { method: input.method, sentTo: input.method === "sms" ? maskPhone(phoneNumber) : staff.user.email, expiresInMinutes: CODE_MINUTES };
  }

  /** Send a fresh code for the change started with /start (no password needed again). */
  @Post("resend")
  @HttpCode(200)
  async resend(@CurrentStaff() staff: StaffContext) {
    const pending = await this.pending(staff.user.id);
    await this.send(staff, { method: pending.value.method, phoneNumber: pending.value.phoneNumber }, pending.updatedAt);
    return { ok: true };
  }

  /** Type the code back: the new method takes effect. */
  @Post("confirm")
  @HttpCode(200)
  async confirm(@CurrentStaff() staff: StaffContext, @Body() body: unknown, @Req() req: Request) {
    const { code } = parse(confirmSchema, body);
    const pending = await this.pending(staff.user.id);
    const { value } = pending;

    if (value.attempts >= MAX_ATTEMPTS) throw fail("TOO_MANY_ATTEMPTS", "Too many wrong tries for that code. Send a new code.");
    const expected = Buffer.from(value.codeHash, "hex");
    const given = Buffer.from(hashCode(staff.user.id, code), "hex");
    if (!timingSafeEqual(expected, given)) {
      await prisma.verification.update({ where: { id: pending.id }, data: { value: JSON.stringify({ ...value, attempts: value.attempts + 1 }) } });
      throw fail("INVALID_CODE", "That code isn't right. Check the newest message from us and try again.");
    }

    await prisma.verification.delete({ where: { id: pending.id } });
    await recordMethodChange(staff.user.id, value.method, value.phoneNumber, req.headers);
    return { method: value.method };
  }

  private async pending(userId: string) {
    const row = await prisma.verification.findFirst({ where: { identifier: pendingId(userId) }, orderBy: { createdAt: "desc" } });
    if (!row || row.expiresAt <= new Date()) throw fail("CODE_EXPIRED", "That code has expired. Start again to get a new one.");
    return { id: row.id, updatedAt: row.updatedAt, value: JSON.parse(row.value) as PendingChange };
  }

  private async send(staff: StaffContext, change: { method: "email" | "sms"; phoneNumber: string | null }, lastSentAt?: Date) {
    const userId = staff.user.id;
    const previous = lastSentAt ?? (await prisma.verification.findFirst({ where: { identifier: pendingId(userId) }, orderBy: { updatedAt: "desc" } }))?.updatedAt;
    if (previous && Date.now() - previous.getTime() < RESEND_AFTER_MS) {
      throw fail("TOO_SOON", "Wait a few seconds before asking for another code.", HttpStatus.TOO_MANY_REQUESTS);
    }

    const code = newCode();
    const value: PendingChange = { ...change, codeHash: hashCode(userId, code), attempts: 0 };
    await prisma.$transaction([
      prisma.verification.deleteMany({ where: { identifier: pendingId(userId) } }),
      prisma.verification.create({
        data: { id: randomUUID(), identifier: pendingId(userId), value: JSON.stringify(value), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) },
      }),
    ]);
    try {
      await deliverCode({ name: staff.user.name, email: staff.user.email, phoneNumber: change.phoneNumber }, change.method, code, "change");
    } catch (err) {
      console.error("[2fa] could not send code", err);
      throw new BadRequestException({ code: "SEND_FAILED", message: "We couldn't send the code. Try again in a moment." });
    }
  }
}
