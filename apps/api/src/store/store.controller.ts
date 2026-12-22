import { BadRequestException, Body, Controller, Get, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, Public, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { channelSchema } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { notificationFields } from "./staff-notifications.js";
import { getStoreSettings, isCountry, isCurrency, isLocale, isTimezone, pageUrl, POLICY_KINDS, POLICY_LABELS, STORE_FIELDS, updateStoreSettings, type StoreSettings } from "./store-settings.js";

/** "https://shop.example.com/" and "shop.example.com" both become "https://shop.example.com". A path is kept, a query or a #part isn't allowed. */
function websiteUrl(raw: string) {
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try { url = new URL(withScheme); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol) || (!url.hostname.includes(".") && url.hostname !== "localhost") || url.search || url.hash || url.username || url.password) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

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
    websiteUrl: optional(200)
      .refine((v) => v === null || websiteUrl(v) !== null, "Enter the website's address, like https://shop.example.com")
      .transform((v) => v && websiteUrl(v)),
    locale: z.string("Choose a format from the list").refine(isLocale, "Choose a format from the list"),
    requireEmail: z.boolean(),
    requirePhone: z.boolean(),
    defaultChannel: channelSchema,
    invoiceNote: optional(1000),
    refundPolicyId: optional(40),
    privacyPolicyId: optional(40),
    shippingPolicyId: optional(40),
    termsPolicyId: optional(40),
  })
  .strict()
  .transform((s) => ({ ...s, taxName: s.taxRate ? s.taxName ?? "Tax" : null }));

const notificationsSchema = z.object({ notifyNewOrder: z.boolean(), notifyLowStock: z.boolean(), notifyDailySummary: z.boolean() }).partial().strict();

/** Only the row's own fields: what comes back is what can be saved again. */
const ownFields = (s: StoreSettings) => ({ ...(Object.fromEntries(STORE_FIELDS.map((f) => [f, s[f]])) as Omit<StoreSettings, "updatedAt">), updatedAt: s.updatedAt });

/**
 * Store details and how the store works: contact, address, currency, time zone, tax, checkout, policies, website and the format of
 * what customers get. Several settings screens each show some of the fields; saving always sends them all. Owner only (Settings).
 */
@Controller("store-settings")
export class StoreController {
  @Get()
  @RequirePermission("settings", "edit")
  async get() {
    return ownFields(await getStoreSettings());
  }

  @Put()
  @RequirePermission("settings", "edit")
  async update(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const data = parse(schema, body);
    const policyIds = POLICY_KINDS.flatMap((k) => data[`${k}PolicyId`] ?? []);
    if (policyIds.length) {
      const found = new Set((await prisma.page.findMany({ where: { id: { in: policyIds } }, select: { id: true } })).map((p) => p.id));
      const missing = POLICY_KINDS.find((k) => data[`${k}PolicyId`] && !found.has(data[`${k}PolicyId`]!));
      if (missing) throw new BadRequestException({ code: "PAGE_NOT_FOUND", message: `The page chosen as the ${POLICY_LABELS[missing].toLowerCase()} doesn't exist any more. Choose another.` });
    }
    const { settings, changed } = await updateStoreSettings(data, me.user.id);
    if (Object.keys(changed).length) {
      await audit({ action: "STORE_SETTINGS_CHANGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { changed } });
    }
    return { settings: ownFields(settings), changed: Object.keys(changed) };
  }

  /** What the Policies screen offers: every Content page, and for each policy the page chosen and whether customers can reach it. */
  @Get("policies")
  @RequirePermission("settings", "edit")
  async policies() {
    const [store, pages] = await Promise.all([
      getStoreSettings(),
      prisma.page.findMany({ orderBy: [{ title: "asc" }, { id: "asc" }], select: { id: true, title: true, slug: true, status: true } }),
    ]);
    return {
      websiteUrl: store.websiteUrl,
      pages: pages.map((p) => ({ id: p.id, title: p.title, slug: p.slug, live: p.status === "LIVE", url: pageUrl(store.websiteUrl, p.slug) })),
      policies: store.policies,
    };
  }

  /** What a new order and the payment dialog need to know. Anyone who sees orders. */
  @Get("order-options")
  @RequirePermission("orders", "view")
  async orderOptions() {
    const store = await getStoreSettings();
    return {
      defaultChannel: store.defaultChannel.toLowerCase(),
      requireEmail: store.requireEmail,
      requirePhone: store.requirePhone,
      paymentMethods: store.paymentMethods.map((m) => m.name),
    };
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
