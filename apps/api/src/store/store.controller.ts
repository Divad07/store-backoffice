import { Body, Controller, Get, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, Public, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { notificationFields } from "./staff-notifications.js";
import { getStoreSettings, isCountry, isCurrency, isTimezone, updateStoreSettings } from "./store-settings.js";

/** Optional text: trimmed, empty becomes null. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .nullish()
    .transform((v) => (v ? v : null));

const schema = z
  .object({
    name: z.string().trim().min(1, "Enter the store name").max(80, "Use 80 characters or fewer"),
    legalName: optional(120),
    contactEmail: optional(254).refine((v) => v === null || z.string().email().safeParse(v).success, "Enter a valid email address"),
    phone: optional(40).refine((v) => v === null || /^[+()\d\s.-]{5,40}$/.test(v), "Use digits, spaces and + ( ) - only"),
    addressLine1: optional(120),
    addressLine2: optional(120),
    city: optional(80),
    region: optional(80),
    postalCode: optional(20),
    country: optional(2).transform((v) => v?.toUpperCase() ?? null).refine((v) => v === null || isCountry(v), "Choose a country from the list"),
    currency: z.string().trim().toUpperCase().refine(isCurrency, "Choose a currency from the list"),
    timezone: z.string().trim().refine(isTimezone, "Choose a time zone from the list"),
    shipsFrom: optional(80),
    taxName: optional(20),
    taxRate: optional(6)
      .refine((v) => v === null || (/^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100), "Enter the tax rate as a percentage from 0 to 100, with up to 2 decimals")
      // "17.00" is the same rate as "17"; 0 is no tax.
      .transform((v) => (v && Number(v) ? String(Number(v)) : null)),
    taxId: optional(40).refine((v) => v === null || /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/.test(v), "Use letters, digits, spaces and - . / only"),
  })
  .strict()
  .transform((s) => ({ ...s, taxName: s.taxRate ? s.taxName ?? "Tax" : null }));

const notificationsSchema = z.object({ notifyNewOrder: z.boolean(), notifyLowStock: z.boolean(), notifyDailySummary: z.boolean() }).partial().strict();

/** Store details: name, contact, address, currency and time zone. Owner only (Settings). */
@Controller("store-settings")
export class StoreController {
  @Get()
  @RequirePermission("settings", "edit")
  get() {
    return getStoreSettings();
  }

  @Put()
  @RequirePermission("settings", "edit")
  async update(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const data = parse(schema, body);
    const { settings, changed } = await updateStoreSettings(data, me.user.id);
    if (Object.keys(changed).length) {
      await audit({ action: "STORE_SETTINGS_CHANGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { changed } });
    }
    return { settings, changed: Object.keys(changed) };
  }

  /** The emails the signed-in person gets about the store. */
  @Get("notifications")
  @RequirePermission("settings", "edit")
  notifications(@CurrentStaff() me: StaffContext) {
    return prisma.user.findUniqueOrThrow({ where: { id: me.user.id }, select: notificationFields });
  }

  @Put("notifications")
  @RequirePermission("settings", "edit")
  setNotifications(@Body() body: unknown, @CurrentStaff() me: StaffContext) {
    return prisma.user.update({ where: { id: me.user.id }, data: parse(notificationsSchema, body), select: notificationFields });
  }

  /** Only the store's name, for the sign-in page. */
  @Get("public")
  @Public()
  async publicInfo() {
    const { name } = await getStoreSettings();
    return { name };
  }
}
