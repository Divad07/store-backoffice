/**
 * Customers as CSV: one row per customer, with their default address.
 *
 * - A row is matched by id, then by email address, then by phone number when it has no email. Others are added.
 * - Nothing is ever deleted: customers that aren't in the file, and addresses besides the default, stay as they are.
 * - A column that isn't in the file leaves that detail alone; an empty cell clears it. A row with an
 *   empty address keeps the address there is.
 * - Subscriptions are exported but never imported: how each person agreed has to be recorded, see consent.ts.
 * - All or nothing: a file with any error changes nothing.
 */
import type { Prisma } from "@prisma/client";
import { parseCsv, toCsv } from "../catalog/csv.js";
import { moneyText } from "../catalog/products.js";
import { digitsOf, spendingOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import { customerInclude, customerSchema, looksLikePhone, plainPhone, toDetail, type CustomerInput, type FullCustomer } from "./customers.js";

const ADDRESS_COLUMNS = { recipient: "recipient", address_line1: "line1", address_line2: "line2", city: "city", region: "region", postal_code: "postalCode", country: "country" } as const;
const COLUMNS = ["id", "name", "email", "phone", "tags", ...Object.keys(ADDRESS_COLUMNS)];
/** In the export for reading only. */
const READ_ONLY = ["email_subscription", "orders", "amount_spent", "currency"];
/** The same for both, so an exported file can always be imported again. */
export const MAX_ROWS = 10_000;

// ---------- Export ----------

/** `withOrders` adds what each customer ordered and spent, for roles that may see orders. */
export async function exportCustomers(where: Prisma.CustomerWhereInput, orderBy: Prisma.CustomerOrderByWithRelationInput[], withOrders: boolean) {
  const [customers, { currency }] = await Promise.all([
    prisma.customer.findMany({ where, orderBy, take: MAX_ROWS, include: { addresses: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 1 } } }),
    getStoreSettings(),
  ]);
  const spending = withOrders ? await spendingOf(customers.map((c) => c.id), currency) : null;
  const rows = customers.map((c) => {
    const address = c.addresses[0];
    const s = spending?.get(c.id);
    return [
      c.id, c.name, c.email, c.phone, c.tags.join("|"),
      ...Object.values(ADDRESS_COLUMNS).map((field) => address?.[field] ?? null),
      c.subscribedAt ? "yes" : "no",
      ...(s ? [s.orders, moneyText(s.spent, digitsOf(currency)), currency] : []),
    ];
  });
  return { rows: rows.length, csv: toCsv([[...COLUMNS, ...(withOrders ? READ_ONLY : READ_ONLY.slice(0, 1))], ...rows]) };
}

/** Headings and one example, for people starting from an empty sheet. */
export const customersTemplate = () =>
  toCsv([COLUMNS.slice(1), ["Ana Reyes", "ana@example.com", "+1 512 555 0147", "VIP|Wholesale", "", "120 Congress Ave", "", "Austin", "TX", "78701", "US"]]);

// ---------- Import ----------

export interface CustomerImportPlan {
  errors: { row: number | null; message: string }[];
  ignoredColumns: string[];
  unchanged: number;
  changes: { existing: FullCustomer | null; input: CustomerInput }[];
}

export async function planCustomerImport(text: string): Promise<CustomerImportPlan> {
  const plan: CustomerImportPlan = { errors: [], ignoredColumns: [], unchanged: 0, changes: [] };
  const fail = (row: number | null, message: string) => plan.errors.push({ row, message });

  if (text.includes("\uFFFD")) {
    fail(null, "Some letters in this file can't be read. In Excel, save it as “CSV UTF-8 (Comma delimited)”.");
    return plan;
  }
  let records: ReturnType<typeof parseCsv>;
  try {
    records = parseCsv(text);
  } catch (err) {
    fail(null, (err as Error).message);
    return plan;
  }

  const header = (records[0]?.cells ?? []).map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  const twice = header.find((h, i) => h && header.indexOf(h) !== i);
  plan.ignoredColumns = header.filter((h) => h && !COLUMNS.includes(h));
  if (twice) fail(1, `The column ${twice} is there twice.`);
  if (!["id", "email", "phone"].some((c) => header.includes(c))) fail(1, "The file needs an email or a phone column.");
  if (records.length < 2) fail(null, "The file has no customers in it.");
  if (records.length - 1 > MAX_ROWS) fail(null, `The file has more than ${MAX_ROWS.toLocaleString("en")} rows. Split it into smaller files.`);
  if (plan.errors.length) return plan;

  const rows = records.slice(1).map(({ row, cells }) => {
    const get = (column: string) => (header.includes(column) ? cells[header.indexOf(column)] ?? "" : undefined);
    const phone = get("phone") ?? "";
    return { row, get, id: get("id") ?? "", email: (get("email") ?? "").toLowerCase(), phone: looksLikePhone(phone) ? plainPhone(phone) : "" };
  });
  const filled = (key: "id" | "email" | "phone") => [...new Set(rows.map((r) => r[key]).filter(Boolean))];
  const known = await prisma.customer.findMany({
    where: { OR: [{ id: { in: filled("id") } }, { email: { in: filled("email") } }, { phone: { in: filled("phone") } }] },
    include: customerInclude,
  });
  const byId = new Map(known.map((c) => [c.id, c]));
  const byEmail = new Map(known.flatMap((c) => (c.email ? [[c.email, c] as const] : [])));
  const byPhone = new Map<string, FullCustomer[]>();
  for (const c of known) if (c.phone) byPhone.set(c.phone, [...(byPhone.get(c.phone) ?? []), c]);

  /** Who a row is about, by customer or by email or phone for new ones → the row that had them first. */
  const seen = new Map<string, number>();
  for (const { row, get, id, email, phone } of rows) {
    if (id && !byId.has(id)) {
      fail(row, `No customer has the id ${id}. Empty that cell to add them as a new customer.`);
      continue;
    }
    const samePhone = !id && !email && phone ? byPhone.get(phone) ?? [] : [];
    if (samePhone.length > 1) {
      fail(row, `${samePhone.length} customers have the phone number ${phone}. Export them and use their id to say which one.`);
      continue;
    }
    const current = (id ? byId.get(id) : email ? byEmail.get(email) : samePhone[0]) ?? null;

    const keys = [...new Set([...(current ? [`id ${current.id}`] : []), ...(email ? [`email ${email}`] : !current && phone ? [`phone ${phone}`] : [])])];
    const earlier = keys.map((k) => seen.get(k)).find((r) => r !== undefined);
    if (earlier !== undefined) {
      fail(row, `This is the same customer as row ${earlier}.`);
      continue;
    }
    for (const k of keys) seen.set(k, row);

    const owner = email ? byEmail.get(email) : undefined;
    if (owner && current && owner.id !== current.id) {
      fail(row, `${email} already belongs to ${owner.name}.`);
      continue;
    }

    const before = current && toDetail(current);
    const cells = Object.entries(ADDRESS_COLUMNS).map(([column, field]) => [field, get(column)] as const);
    const [first, ...others] = before?.addresses ?? [];
    const address = cells.some(([, value]) => value) ? { ...first, ...Object.fromEntries(cells.filter(([, value]) => value !== undefined)) } : first;
    const parsed = customerSchema.safeParse({
      name: get("name") ?? before?.name ?? "",
      email: get("email") ?? before?.email,
      phone: get("phone") ?? before?.phone,
      tags: get("tags")?.split("|").map((t) => t.trim()).filter(Boolean) ?? before?.tags,
      addresses: address ? [address, ...others] : [],
    });
    if (!parsed.success) {
      for (const message of new Set(parsed.error.issues.map((i) => i.message))) fail(row, `${message}.`);
      continue;
    }
    const same = before && customerSchema.safeParse(before);
    if (same?.success && JSON.stringify(same.data) === JSON.stringify(parsed.data)) plan.unchanged++;
    else plan.changes.push({ existing: current, input: parsed.data });
  }
  return plan;
}
