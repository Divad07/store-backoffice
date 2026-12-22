/**
 * Store details (one row). Cached in memory; re-read after a change or every 30 seconds.
 * Created on first read from STORE_NAME so existing setups keep their name.
 */
import type { StoreSettings as Row } from "@prisma/client";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";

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
  updatedAt: Date;
}

export const STORE_FIELDS = [
  "name", "legalName", "contactEmail", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "currency", "timezone", "shipsFrom", "taxName", "taxRate", "taxId",
] as const;
export type StoreField = (typeof STORE_FIELDS)[number];

const CACHE_MS = 30_000;
let cache: { value: StoreSettings; loadedAt: number } | null = null;

const pick = (row: Row): StoreSettings => ({
  ...(Object.fromEntries(STORE_FIELDS.map((f) => [f, row[f]])) as Omit<StoreSettings, "updatedAt">),
  taxRate: row.taxRate?.toString() ?? null,
  updatedAt: row.updatedAt,
});

export async function getStoreSettings(): Promise<StoreSettings> {
  if (cache && Date.now() - cache.loadedAt < CACHE_MS) return cache.value;
  const row = await prisma.storeSettings.upsert({
    where: { id: 1 },
    create: { id: 1, name: config.STORE_NAME },
    update: {},
  });
  cache = { value: pick(row), loadedAt: Date.now() };
  return cache.value;
}

export async function getStoreName(): Promise<string> {
  return (await getStoreSettings()).name;
}

/** Save new values. Returns the fields that changed, as { field: [from, to] }. */
export async function updateStoreSettings(next: Omit<StoreSettings, "updatedAt">, updatedById: string) {
  const current = await getStoreSettings();
  const changed: Partial<Record<StoreField, [string | null, string | null]>> = {};
  for (const f of STORE_FIELDS) if ((current[f] ?? null) !== (next[f] ?? null)) changed[f] = [current[f] ?? null, next[f] ?? null];
  if (Object.keys(changed).length) {
    await prisma.storeSettings.update({ where: { id: 1 }, data: { ...next, updatedById } });
  }
  cache = null;
  return { settings: await getStoreSettings(), changed };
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
