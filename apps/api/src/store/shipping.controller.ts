import { Body, ConflictException, Controller, Get, Put, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { digitsOf, money } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "./store-settings.js";

const MAX_RATES = 20;
const MAX_CARRIERS = 20;

const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const firstRepeat = (names: string[]) => names.find((n, i) => names.findIndex((other) => sameText(other, n)) !== i);

function shippingSchema(digits: number) {
  const rate = z.object({
    name: z.string("Enter a name for the rate").trim().min(1, "Enter a name for the rate").max(80, "Use 80 characters or fewer for the name"),
    price: z.preprocess((v) => (v === "" || v == null ? "0" : v), money(digits, "the price")),
    // Empty = never free.
    freeOver: z.preprocess((v) => (v === "" ? null : v), money(digits, "the amount for free shipping").nullish().transform((v) => v ?? null)),
  });
  return z
    .object({
      rates: z.array(rate).max(MAX_RATES, `You can have up to ${MAX_RATES} shipping rates`),
      carriers: z
        .array(z.string("Enter the carrier's name").trim().min(1, "Enter the carrier's name").max(60, "Use 60 characters or fewer for a carrier"))
        .max(MAX_CARRIERS, `You can have up to ${MAX_CARRIERS} carriers`),
      /** The version the person was editing; null when nothing was ever saved. */
      updatedAt: z.iso.datetime().nullable(),
    })
    .strict()
    .superRefine(({ rates, carriers }, ctx) => {
      const rate = firstRepeat(rates.map((r) => r.name));
      if (rate) ctx.addIssue({ code: "custom", path: ["rates"], message: `There are two rates called ${rate}. Give each its own name, so staff can tell them apart.` });
      const carrier = firstRepeat(carriers);
      if (carrier) ctx.addIssue({ code: "custom", path: ["carriers"], message: `${carrier} is in the list twice.` });
    });
}

type RateRow = { name: string; price: Prisma.Decimal; freeOver: Prisma.Decimal | null };

/** Rates and carriers, with amounts written the way the store's currency writes them. */
async function load() {
  const [settings, rates, { currency }] = await Promise.all([
    prisma.shippingSettings.findUnique({ where: { id: 1 } }),
    prisma.shippingRate.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] }),
    getStoreSettings(),
  ]);
  const digits = digitsOf(currency);
  return {
    rates: rates.map((r) => ({ id: r.id, name: r.name, price: moneyText(r.price, digits), freeOver: r.freeOver && moneyText(r.freeOver, digits) })),
    carriers: settings?.carriers ?? [],
    currency,
    updatedAt: settings?.updatedAt ?? null,
  };
}

/** One line per rate, so the audit log shows what each one was before and after. */
const describe = (r: RateRow, digits: number) =>
  `${r.name}: ${moneyText(r.price, digits)}${r.freeOver ? `, free from ${moneyText(r.freeOver, digits)}` : ""}`;

/**
 * Settings → Shipping and delivery: the rates staff choose from on a new order, and the carriers they ship with.
 * Neither is enforced on orders: a rate fills in the method and cost, which staff can still change.
 */
@Controller("shipping")
export class ShippingController {
  @Get()
  @RequirePermission("settings", "edit")
  get() {
    return load();
  }

  /** Replaces all the rates and carriers. Refused if someone else saved since `updatedAt`. */
  @Put()
  @RequirePermission("settings", "edit")
  async update(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const digits = digitsOf((await getStoreSettings()).currency);
    const input = parse(shippingSchema(digits), body);

    const changed = await prisma.$transaction(async (tx) => {
      // One save at a time, so two people can't both pass the version check.
      await tx.$executeRaw`LOCK TABLE shipping_settings IN SHARE ROW EXCLUSIVE MODE`;
      const current = await tx.shippingSettings.findUnique({ where: { id: 1 } });
      const seen = input.updatedAt ? new Date(input.updatedAt).getTime() : null;
      if ((current?.updatedAt.getTime() ?? null) !== seen) {
        throw new ConflictException({ code: "SHIPPING_CHANGED", message: "Someone else just changed the shipping settings. Reload to see their changes, then make yours again." });
      }
      const before = await tx.shippingRate.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] });
      const from = { rates: before.map((r) => describe(r, digits)), carriers: current?.carriers ?? [] };
      const to = { rates: input.rates.map((r) => describe(r, digits)), carriers: input.carriers };
      const diff = {
        ...(from.rates.join("\n") !== to.rates.join("\n") && { rates: [from.rates, to.rates] }),
        ...(from.carriers.join("\n") !== to.carriers.join("\n") && { carriers: [from.carriers, to.carriers] }),
      };
      if (!Object.keys(diff).length) return diff;

      await tx.shippingRate.deleteMany();
      await tx.shippingRate.createMany({ data: input.rates.map((r, position) => ({ ...r, position })) });
      await tx.shippingSettings.upsert({
        where: { id: 1 },
        create: { id: 1, carriers: input.carriers, updatedById: me.user.id },
        update: { carriers: input.carriers, updatedById: me.user.id },
      });
      return diff;
    });

    if (Object.keys(changed).length) {
      await audit({ action: "SHIPPING_SETTINGS_CHANGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { changed } });
    }
    return { ...(await load()), changed: Object.keys(changed) };
  }

  /** What a new order and the "Mark as fulfilled" dialog offer. Anyone who sees orders. */
  @Get("options")
  @RequirePermission("orders", "view")
  async options() {
    const { rates, carriers } = await load();
    return { rates, carriers };
  }
}
