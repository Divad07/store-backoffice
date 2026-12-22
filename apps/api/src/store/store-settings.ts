/**
 * Store details (one row). Cached in memory; re-read after a change or every 30 seconds.
 * Created on first read from STORE_NAME so existing setups keep their name.
 *
 * Besides the row itself, what customers get needs the policy pages and the payment methods, so they are read with it.
 * Whatever changes those calls forgetStoreSettings(), so nobody waits 30 seconds to see their change in an email.
 */
import type { OrderChannel, StoreSettings as Row } from "@prisma/client";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";

export const POLICY_KINDS = ["refund", "privacy", "shipping", "terms"] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number];
export const POLICY_LABELS: Record<PolicyKind, string> = { refund: "Refund policy", privacy: "Privacy policy", shipping: "Shipping policy", terms: "Terms of service" };

export interface StoreSettings {
  name: string;
  legalName: string | null;
  contactEmail: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  currency: string;
  timezone: string;
  shipsFrom: string | null;
  /** Tax already in the prices. Both are set, or neither. */
  taxName: string | null;
  /** In %, e.g. "17" or "8.25". */
  taxRate: string | null;
  /** The tax registration number, e.g. an EIN or a state sales tax permit number. */
  taxId: string | null;
  /** The store's website, e.g. "https://shop.example.com", without a slash at the end. */
  websiteUrl: string | null;
  /** How dates, numbers and money look in what customers get, e.g. "en-US". One of LOCALES. */
  locale: string;
  requireEmail: boolean;
  requirePhone: boolean;
  defaultChannel: OrderChannel;
  /** Printed at the bottom of invoices and packing slips. */
  invoiceNote: string | null;
  refundPolicyId: string | null;
  privacyPolicyId: string | null;
  shippingPolicyId: string | null;
  termsPolicyId: string | null;
  updatedAt: Date;
}

export const STORE_FIELDS = [
  "name", "legalName", "contactEmail", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "currency", "timezone", "shipsFrom", "taxName", "taxRate", "taxId",
  "websiteUrl", "locale", "requireEmail", "requirePhone", "defaultChannel", "invoiceNote", "refundPolicyId", "privacyPolicyId", "shippingPolicyId", "termsPolicyId",
] as const;
export type StoreField = (typeof STORE_FIELDS)[number];
type FieldValue = string | boolean | null;

/** A policy as customers reach it: only once its page is live and the store has a website to put it on. */
export interface Policy { kind: PolicyKind; label: string; pageId: string; title: string; slug: string; live: boolean; url: string | null }
export interface PaymentMethodInfo { name: string; instructions: string | null }
/** The row, with what goes out to customers along with it. */
export interface StoreContext extends StoreSettings {
  /** The policies that are chosen, in the order of POLICY_KINDS. */
  policies: Policy[];
  /** In the order staff put them. */
  paymentMethods: PaymentMethodInfo[];
}

/**
 * Locales customers' emails and printed papers can follow. Each changes how dates, numbers and money are written, not the language
 * of the words: those are the store's own, in its templates. Names are written out by the screen.
 */
export const LOCALES = [
  "en-US", "en-GB", "en-CA", "en-AU", "en-NZ", "en-IE", "en-IN", "en-PH", "en-SG", "en-ZA",
  "es-ES", "es-MX", "fr-FR", "fr-CA", "de-DE", "de-CH", "it-IT", "nl-NL", "pt-PT", "pt-BR",
  "sv-SE", "da-DK", "nb-NO", "fi-FI", "pl-PL", "cs-CZ", "ja-JP", "ko-KR", "zh-CN", "zh-TW",
] as const;
export const isLocale = (v: string) => (LOCALES as readonly string[]).includes(v);

const CACHE_MS = 30_000;
let cache: { value: StoreContext; loadedAt: number } | null = null;

const pick = (row: Row): StoreSettings => ({
  ...(Object.fromEntries(STORE_FIELDS.map((f) => [f, row[f]])) as Omit<StoreSettings, "updatedAt">),
  taxRate: row.taxRate?.toString() ?? null,
  updatedAt: row.updatedAt,
});

/** The web address of a page on the store's website, or null without a website. */
export const pageUrl = (websiteUrl: string | null, slug: string) => (websiteUrl ? `${websiteUrl}/pages/${slug}` : null);

export async function getStoreSettings(): Promise<StoreContext> {
  if (cache && Date.now() - cache.loadedAt < CACHE_MS) return cache.value;
  const row = await prisma.storeSettings.upsert({
    where: { id: 1 },
    create: { id: 1, name: config.STORE_NAME },
    update: {},
  });
  const settings = pick(row);
  const ids = POLICY_KINDS.map((k) => settings[`${k}PolicyId`]).filter((id): id is string => id !== null);
  const [pages, methods] = await Promise.all([
    ids.length ? prisma.page.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, slug: true, status: true } }) : [],
    prisma.paymentMethod.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }], select: { name: true, instructions: true } }),
  ]);
  const byId = new Map(pages.map((p) => [p.id, p]));
  const policies = POLICY_KINDS.flatMap((kind): Policy[] => {
    const page = byId.get(settings[`${kind}PolicyId`] ?? "");
    if (!page) return [];
    const live = page.status === "LIVE";
    return [{ kind, label: POLICY_LABELS[kind], pageId: page.id, title: page.title, slug: page.slug, live, url: live ? pageUrl(settings.websiteUrl, page.slug) : null }];
  });
  cache = { value: { ...settings, policies, paymentMethods: methods }, loadedAt: Date.now() };
  return cache.value;
}

/** After a change to something read with the settings: a policy page, a payment method. */
export function forgetStoreSettings() {
  cache = null;
}

export async function getStoreName(): Promise<string> {
  return (await getStoreSettings()).name;
}

/** Save new values. Returns the fields that changed, as { field: [from, to] }. */
export async function updateStoreSettings(next: Omit<StoreSettings, "updatedAt">, updatedById: string) {
  const current = await getStoreSettings();
  const changed: Partial<Record<StoreField, [FieldValue, FieldValue]>> = {};
  for (const f of STORE_FIELDS) if ((current[f] ?? null) !== (next[f] ?? null)) changed[f] = [current[f] ?? null, next[f] ?? null];
  if (Object.keys(changed).length) {
    await prisma.storeSettings.update({ where: { id: 1 }, data: { ...next, updatedById } });
  }
  cache = null;
  return { settings: pick(await prisma.storeSettings.findUniqueOrThrow({ where: { id: 1 } })), changed };
}

// ---------- Validation helpers (Node's built-in ICU data) ----------

const currencies = new Set(Intl.supportedValuesOf("currency"));
const timezones = new Set([...Intl.supportedValuesOf("timeZone"), "UTC"]);
const regionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
/** Two-letter codes that are groupings, not countries. */
const NOT_COUNTRIES = new Set(["EU", "EZ", "UN", "QO", "ZZ", "XA", "XB"]);

export const isCurrency = (c: string) => currencies.has(c);
export const isTimezone = (tz: string) => timezones.has(tz);
export function isCountry(code: string) {
  return /^[A-Z]{2}$/.test(code) && !NOT_COUNTRIES.has(code) && regionNames.of(code) !== code;
}

// ---------- Writing for customers ----------

/** Money the way the store's locale writes it, e.g. "$1,234.50" or "1.234,50 €". */
export const moneyFormat = (currency: string, locale: string) => {
  const format = new Intl.NumberFormat(locale, { style: "currency", currency });
  return (value: string | number) => format.format(Number(value));
};
/** A date the way the store's locale writes it, in the store's time zone, e.g. "December 22, 2026" or "22. Dezember 2026". */
export const dateFormat = (locale: string, timezone: string) => {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: timezone });
  return (value: Date) => format.format(value);
};
