/** Customer rules: what a valid customer looks like, and how one is read and saved. */
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma/prisma.js";
import { isCountry } from "../store/store-settings.js";
import { unsubscribe } from "./consent.js";

const MAX_ADDRESSES = 20;
export const MAX_TAGS = 20;

// ---------- Validation ----------

const requiredText = (max: number, label: string) =>
  z.string(`Enter ${label}`).trim().min(1, `Enter ${label}`).max(max, `Use ${max} characters or fewer for ${label}`);
export const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `Use ${max} characters or fewer for ${label}`).nullish().transform((v) => v || null);

/** "+1 (512) 555-0147" → "+15125550147" */
export const plainPhone = (text: string) => (text.trim().startsWith("+") ? "+" : "") + text.replace(/\D/g, "");
export const looksLikePhone = (text: string) => /^[+()\d\s.-]+$/.test(text);

/** Numbers are stored as digits, so "512-555" also finds +1 (512) 555…, and leading zeros of a local number are left out. */
export function phoneSearch(q: string): string | null {
  const digits = looksLikePhone(q) ? q.replace(/\D/g, "").replace(/^0+/, "") : "";
  return digits.length >= 3 ? digits : null;
}

export const addressFields = {
  recipient: optionalText(120, "the recipient"),
  line1: requiredText(120, "the street address"),
  line2: optionalText(120, "the apartment, suite or floor"),
  city: requiredText(80, "the city"),
  region: optionalText(80, "the state, province or region"),
  postalCode: optionalText(20, "the postal code"),
  country: z.string("Choose a country").trim().toUpperCase().refine(isCountry, "Choose a country from the list"),
};
const addressSchema = z.object({ id: z.string().optional(), ...addressFields });

/** Shared with orders, which keep their own copy of these. */
export const contactFields = {
  name: requiredText(120, "a name"),
  email: optionalText(254, "the email address")
    .transform((v) => v?.toLowerCase() ?? null)
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address"),
  phone: optionalText(40, "the phone number")
    .refine((v) => v === null || (looksLikePhone(v) && v.replace(/\D/g, "").length >= 5), "Enter a valid phone number: digits, spaces and + ( ) - only")
    .transform((v) => v && plainPhone(v)),
};

export const tagsSchema = z
  .array(requiredText(40, "a tag"))
  .max(MAX_TAGS, `A customer can have up to ${MAX_TAGS} tags`)
  .transform((tags) => mergeTags([], tags));

/** `added` after `current`, without a second copy that differs only in case. */
export const mergeTags = (current: string[], added: string[]) =>
  added.reduce((all, a) => (all.some((t) => t.toLowerCase() === a.toLowerCase()) ? all : [...all, a]), current);

export const customerSchema = z
  .object({
    ...contactFields,
    tags: tagsSchema.default([]),
    /** The first is the default address. */
    addresses: z.array(addressSchema).max(MAX_ADDRESSES, `A customer can have up to ${MAX_ADDRESSES} addresses`).default([]),
  })
  .refine((c) => c.email || c.phone, { message: "Enter an email address or a phone number", path: ["email"] });
export type CustomerInput = z.output<typeof customerSchema>;

/** The one note beside the customer. Empty removes it. */
export const customerNoteSchema = z.object({ updatedAt: z.iso.datetime(), note: optionalText(5000, "the note") });
/** A comment on the timeline. */
export const noteSchema = z.object({ text: requiredText(5000, "a note") });

// ---------- Reading ----------

export const customerInclude = {
  addresses: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
  notes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { author: { select: { name: true } } } },
  consents: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { createdBy: { select: { name: true } } } },
} satisfies Prisma.CustomerInclude;
export type FullCustomer = Prisma.CustomerGetPayload<{ include: typeof customerInclude }>;

export async function findCustomer(tx: Prisma.TransactionClient, id: string): Promise<FullCustomer> {
  const customer = await tx.customer.findUnique({ where: { id }, include: customerInclude });
  if (!customer) throw new NotFoundException({ code: "CUSTOMER_NOT_FOUND", message: "This customer doesn't exist any more." });
  return customer;
}

const toAddress = ({ id, recipient, line1, line2, city, region, postalCode, country }: FullCustomer["addresses"][number]) =>
  ({ id, recipient, line1, line2, city, region, postalCode, country });

export const toNote = (n: Pick<FullCustomer["notes"][number], "id" | "text" | "author" | "createdAt">) => ({ id: n.id, text: n.text, author: n.author?.name ?? null, createdAt: n.createdAt });

export const toDetail = (c: FullCustomer) => ({
  id: c.id,
  name: c.name,
  email: c.email,
  phone: c.phone,
  tags: c.tags,
  /** The one note beside the customer; the timeline comments are in `notes`. */
  note: c.note,
  addresses: c.addresses.map(toAddress),
  notes: c.notes.map(toNote),
  /** Since when they agree to receive campaigns, or null. */
  subscribedAt: c.subscribedAt,
  /** Newest first. */
  consents: c.consents.map((e) => ({ id: e.id, subscribed: e.subscribed, reason: e.reason.toLowerCase(), note: e.note, by: e.createdBy?.name ?? null, createdAt: e.createdAt })),
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/**
 * Everything the store holds about one person, for a GDPR access request. Notes are about the
 * customer, so they are included; who wrote them is staff data, so it isn't.
 */
export const toPersonalData = (c: FullCustomer, orders: object[], emails: object[], tickets: object[], returns: object[], store: string) => ({
  store,
  exportedAt: new Date(),
  customer: { id: c.id, name: c.name, email: c.email, phone: c.phone, tags: c.tags, note: c.note, subscribedAt: c.subscribedAt, createdAt: c.createdAt, updatedAt: c.updatedAt },
  addresses: c.addresses.map(toAddress).map(({ id: _, ...address }) => address),
  notes: c.notes.map((n) => ({ text: n.text, createdAt: n.createdAt })),
  consent: c.consents.map(({ subscribed, reason, note, createdAt }) => ({ subscribed, reason, note, createdAt })),
  orders,
  emails,
  tickets,
  returns,
});

/** Every tag in use, with how many customers have it. */
export function usedTags(tx: Prisma.TransactionClient = prisma) {
  return tx.$queryRaw<{ tag: string; count: number }[]>`
    SELECT tag, COUNT(*)::int AS count FROM customer, unnest(tags) AS tag GROUP BY tag ORDER BY lower(tag), tag`;
}

/** "vip" joins an existing "VIP" instead of starting a second tag. */
export async function knownSpelling(tx: Prisma.TransactionClient, tags: string[]): Promise<string[]> {
  const known = new Map((tags.length ? await usedTags(tx) : []).map((t) => [t.tag.toLowerCase(), t.tag]));
  return tags.map((t) => known.get(t.toLowerCase()) ?? t);
}

// ---------- Saving ----------

const conflict = (code: string, message: string) => new ConflictException({ code, message });

const changedMeanwhile = (name: string) =>
  conflict("CUSTOMER_CHANGED", `Someone else changed ${name} while you were editing. Reload to see their changes, then make yours again.`);

/** Create a customer, or replace an existing one with `input`. Addresses left out are removed. */
export async function saveCustomer(
  tx: Prisma.TransactionClient,
  existing: { customer: FullCustomer; expectedUpdatedAt: Date } | null,
  input: CustomerInput,
  updatedById: string,
): Promise<string> {
  const current = existing?.customer;
  if (input.email) {
    const owner = await tx.customer.findUnique({ where: { email: input.email }, select: { id: true, name: true } });
    if (owner && owner.id !== current?.id) throw conflict("EMAIL_TAKEN", `${input.email} already belongs to ${owner.name}.`);
  }
  const { addresses, ...fields } = input;
  const spelled = await knownSpelling(tx, fields.tags);
  const data = { ...fields, tags: fields.tags.map((t, i) => (current?.tags.includes(t) ? t : spelled[i]!)), updatedById };

  let customerId: string;
  if (current) {
    customerId = current.id;
    // Matching on updatedAt refuses the save if someone else changed the customer in the meantime.
    const { count } = await tx.customer.updateMany({ where: { id: customerId, updatedAt: existing.expectedUpdatedAt }, data });
    if (!count) throw changedMeanwhile(current.name);
    // Nobody at the new address agreed to anything.
    if (current.email !== input.email) await unsubscribe(tx, customerId, "EMAIL_CHANGED", updatedById);
  } else {
    customerId = (await tx.customer.create({ data, select: { id: true } })).id;
  }

  const before = new Set(current?.addresses.map((a) => a.id));
  const kept = addresses.flatMap((a) => (a.id ? [a.id] : []));
  if (new Set(kept).size !== kept.length || kept.some((id) => !before.has(id))) {
    throw new BadRequestException({ code: "ADDRESS_NOT_FOUND", message: "An address you edited doesn't exist any more. Reload the page and try again." });
  }
  if (current) await tx.customerAddress.deleteMany({ where: { customerId, id: { notIn: kept } } });
  for (const [sortOrder, { id, ...address }] of addresses.entries()) {
    if (id) await tx.customerAddress.update({ where: { id }, data: { ...address, sortOrder } });
    else await tx.customerAddress.create({ data: { ...address, customerId, sortOrder } });
  }
  return customerId;
}

/** Replaces the note, unless someone else changed the customer in the meantime. */
export async function saveNote(tx: Prisma.TransactionClient, customer: FullCustomer, expectedUpdatedAt: Date, note: string | null, updatedById: string) {
  const { count } = await tx.customer.updateMany({ where: { id: customer.id, updatedAt: expectedUpdatedAt }, data: { note, updatedById } });
  if (!count) throw changedMeanwhile(customer.name);
}

/** Two people adding the same email at once: the database refuses the second. */
export function rethrowEmail(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw conflict("EMAIL_TAKEN", "That email address was just used for another customer.");
  }
  throw err;
}

/** Which parts differ, for the audit log: names of fields only, never the values. */
export function changedFields(before: FullCustomer, after: FullCustomer): string[] {
  const [a, b] = [toDetail(before), toDetail(after)];
  return (["name", "email", "phone", "tags", "addresses"] as const).filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]));
}
