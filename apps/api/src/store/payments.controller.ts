import { Body, ConflictException, Controller, Get, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { forgetStoreSettings } from "./store-settings.js";

const MAX_METHODS = 20;

const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const firstRepeat = (names: string[]) => names.find((n, i) => names.findIndex((other) => sameText(other, n)) !== i);

const paymentsSchema = z
  .object({
    methods: z
      .array(
        z.object({
          // As long as the payment method an order can hold (paidSchema in orders.ts).
          name: z.string("Enter a name for the payment method").trim().min(1, "Enter a name for the payment method").max(60, "Use 60 characters or fewer for the name"),
          instructions: z
            .string()
            .max(1000, "Use 1,000 characters or fewer for the instructions")
            .nullish()
            // Line breaks are kept: a bank account usually takes several lines.
            .transform((v) => v?.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").trim() || null),
        }),
      )
      .max(MAX_METHODS, `You can have up to ${MAX_METHODS} payment methods`),
    /** The version the person was editing; null when nothing was ever saved. */
    updatedAt: z.iso.datetime().nullable(),
  })
  .strict()
  .superRefine(({ methods }, ctx) => {
    const repeat = firstRepeat(methods.map((m) => m.name));
    if (repeat) ctx.addIssue({ code: "custom", path: ["methods"], message: `${repeat} is in the list twice.` });
  });

async function load() {
  const [settings, methods] = await Promise.all([
    prisma.paymentSettings.findUnique({ where: { id: 1 } }),
    prisma.paymentMethod.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] }),
  ]);
  return { methods: methods.map((m) => ({ id: m.id, name: m.name, instructions: m.instructions })), updatedAt: settings?.updatedAt ?? null };
}

/** One line per method, so the audit log shows what each was before and after. */
const describe = (m: { name: string; instructions: string | null }) => (m.instructions ? `${m.name}: ${m.instructions.replace(/\n/g, " / ")}` : m.name);

/**
 * Settings → Payments: the ways customers pay. Staff choose one when they mark an order as paid, and an unpaid invoice or an order email
 * shows the instructions. No money moves through the back office, and nothing here is enforced: staff can still type another method.
 */
@Controller("payments")
export class PaymentsController {
  @Get()
  @RequirePermission("settings", "edit")
  get() {
    return load();
  }

  /** Replaces the whole list. Refused if someone else saved since `updatedAt`. */
  @Put()
  @RequirePermission("settings", "edit")
  async update(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(paymentsSchema, body);

    const changed = await prisma.$transaction(async (tx) => {
      // One save at a time, so two people can't both pass the version check.
      await tx.$executeRaw`LOCK TABLE payment_settings IN SHARE ROW EXCLUSIVE MODE`;
      const current = await tx.paymentSettings.findUnique({ where: { id: 1 } });
      const seen = input.updatedAt ? new Date(input.updatedAt).getTime() : null;
      if ((current?.updatedAt.getTime() ?? null) !== seen) {
        throw new ConflictException({ code: "PAYMENTS_CHANGED", message: "Someone else just changed the payment methods. Reload to see their changes, then make yours again." });
      }
      const before = (await tx.paymentMethod.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] })).map(describe);
      const after = input.methods.map(describe);
      if (before.join("\n") === after.join("\n")) return null;

      await tx.paymentMethod.deleteMany();
      await tx.paymentMethod.createMany({ data: input.methods.map((m, position) => ({ ...m, position })) });
      await tx.paymentSettings.upsert({ where: { id: 1 }, create: { id: 1, updatedById: me.user.id }, update: { updatedById: me.user.id } });
      return { methods: [before, after] };
    });

    if (changed) {
      forgetStoreSettings();
      await audit({ action: "PAYMENT_SETTINGS_CHANGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { changed } });
    }
    return { ...(await load()), changed: changed ? ["methods"] : [] };
  }
}
