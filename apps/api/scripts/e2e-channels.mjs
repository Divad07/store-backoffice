// End-to-end check of sales channel reports: every channel side by side, the days before, customers, refunds, CSV, permissions.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 node scripts/e2e-channels.mjs
// Expects no orders, products or customers, REQUIRE_2FA=false and SEED_STAFF=true (see README). DATABASE_URL is the API's own, to move
// order dates back. Use a throwaway database.
import pg from "pg";

const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? API;
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "Staff-Demo-123!";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)?.slice(0, 900)}` : ""}`);
  if (!cond) failures++;
};

async function signIn(email, password) {
  const res = await fetch(`${API}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`Sign-in failed for ${email}: ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return async (method, path, body) => {
    const headers = { Origin: ORIGIN, Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
    const r = await fetch(`${API}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text, headers: r.headers };
  };
}

const owner = await signIn(OWNER.email, OWNER.password);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
const support = await signIn("support@example.com", STAFF_PASSWORD);
let r;

// Manila is 8 hours ahead of UTC, all year.
const { updatedAt: _, ...store } = (await owner("GET", "/store-settings")).json;
r = await owner("PUT", "/store-settings", { ...store, currency: "USD", timezone: "Asia/Manila" });
ok(r.status === 200, "The store is in Manila", r);

// Days counted back from today in Manila.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const dayKey = (back) => new Date(Date.parse(today) - back * 86_400_000).toISOString().slice(0, 10);
/** That time in Manila `back` days ago, as the UTC time the database holds. */
const at = (back, hour, minute = 0) => new Date(Date.parse(today) - back * 86_400_000 + (hour - 8) * 3_600_000 + minute * 60_000).toISOString().replace("T", " ").slice(0, 19);

const product = (title, variants, options = []) => owner("POST", "/catalog/products", { title, status: "live", options, variants });
const tee = (await product("Tee", [{ sku: "TEE-S", optionValues: ["S"], price: "19.99", stock: 50 }], [{ name: "Size", values: ["S"] }])).json;
const mug = (await product("Mug", [{ sku: "MUG", optionValues: [], price: "0.10", stock: 100 }])).json;
const customer = async (name) => (await owner("POST", "/customers", { name, email: `${name.toLowerCase()}@example.com` })).json;
const [ana, ben, cleo, dan] = [await customer("Ana"), await customer("Ben"), await customer("Cleo"), await customer("Dan")];

const line = (v, quantity) => ({ variantId: v.id, quantity, unitPrice: v.price });
const place = async (who, items, more = {}) => (await owner("POST", "/orders", { customerId: who?.id, name: who?.name ?? "Guest", email: who?.email ?? "guest@example.com", phone: "", shippingAddress: null, items, shippingCost: "0", discount: "0", ...more })).json;
const step = async (o, name, body = {}) => (await owner("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body })).json;
const dated = (o, when) => db.query(`UPDATE "order" SET "createdAt" = $2, "paidAt" = CASE WHEN "paidAt" IS NULL THEN NULL ELSE $2::timestamp END WHERE id = $1`, [o.id, when]);
const paid = async (who, items, when, channel = "online_store") => { const o = await step(await place(who, items, { channel }), "paid"); await dated(o, when); return o; };
const refund = async (o, amount) => owner("POST", `/orders/${o.id}/refunds`, { updatedAt: (await owner("GET", `/orders/${o.id}`)).json.updatedAt, amount });

// The 7 days before the last 7: Ben's first order, on Instagram, and a guest at 23:30 on the last of those days.
const b1 = await paid(ben, [line(tee.variants[0], 1)], at(10, 12), "instagram");
await paid(null, [line(mug.variants[0], 1)], at(7, 23, 30));
// The last 7 days. Ana's first order was by phone, then she bought online and got 10 back.
await paid(ana, [line(mug.variants[0], 1)], at(3, 12), "phone");
const a2 = await paid(ana, [line(tee.variants[0], 2)], at(2, 12));
ok((await refund(a2, "10")).status < 300, "A refund is recorded today on Ana's online order");
// Ben came back on Instagram, and today got 5 back on his order from before the period.
await paid(ben, [line(mug.variants[0], 3)], at(1, 12), "instagram");
ok((await refund(b1, "5")).status < 300, "A refund is recorded today on Ben's older order");
// A guest in person half an hour into the first day, still the day before in UTC. Dan's first order is by phone and not paid yet.
await paid(null, [line(mug.variants[0], 2)], at(6, 0, 30), "in_person");
await place(dan, [line(mug.variants[0], 1)], { channel: "phone" });
// Cleo's order was cancelled.
await step(await place(cleo, [line(mug.variants[0], 1)]), "cancelled");

// --- The last 7 days ---
r = await owner("GET", "/reports/channels?period=7d");
const report = r.json;
ok(r.status === 200 && report.from === dayKey(6) && report.to === today && report.compareFrom === dayKey(13) && report.compareTo === dayKey(7), "The last 7 days are compared with the 7 days before", [report.from, report.to, report.compareFrom, report.compareTo]);
ok(report.channels.map((c) => c.channel).join() === "online_store,instagram,phone,in_person", "Every channel is there, also in a fixed order", report.channels.map((c) => c.channel));
const [online, insta, phone, inPerson] = report.channels;
ok(online.orders === 1 && online.units === 2 && online.total === "39.98" && online.refunds === "10.00" && online.net === "29.98" && online.averageOrder === "39.98", "Online store: Ana's order, less her refund", online);
ok(online.customers === 1 && online.newCustomers === 0, "Ana isn't new online: her first order was by phone", online);
ok(insta.orders === 1 && insta.units === 3 && insta.total === "0.30" && insta.refunds === "5.00" && insta.net === "-4.70", "A refund counts in the channel of its order, on the day it was made", insta);
ok(insta.customers === 1 && insta.newCustomers === 0, "Ben isn't new: his first order was before the period", insta);
ok(phone.orders === 1 && phone.total === "0.10" && phone.customers === 2 && phone.newCustomers === 2, "An order not paid yet adds a customer but no money", phone);
ok(inPerson.orders === 1 && inPerson.units === 2 && inPerson.total === "0.20" && inPerson.customers === 0, "Half an hour after midnight counts on that day; guests aren't customers", inPerson);
ok(report.channels.map((c) => c.share).join() === "98.5,0.7,0.2,0.5", "Each channel's share of total sales", report.channels.map((c) => c.share));

const t = report.totals;
ok(t.orders === 4 && t.units === 8 && t.total === "40.58" && t.refunds === "15.00" && t.net === "25.58" && t.averageOrder === "10.15", "The totals add up exactly, the average rounded half up", t);
ok(t.customers === 3 && t.newCustomers === 2, "Someone who bought through two channels counts once in the total; cancelled orders don't count", t);
ok(t.before.orders === 2 && t.before.net === "20.09" && t.before.customers === 1, "The days before have Ben's first order and the guest at 23:30", t.before);
ok(insta.before.orders === 1 && insta.before.net === "19.99" && online.before.net === "0.10" && phone.before.orders === 0, "Each channel has its own days before", report.channels.map((c) => c.before));

// --- Other periods ---
r = await owner("GET", `/reports/channels?from=${dayKey(13)}&to=${dayKey(7)}`);
ok(r.json.totals.orders === 2 && r.json.channels[1].refunds === "0.00" && r.json.compareTo === dayKey(14) && r.json.compareFrom === dayKey(20), "Custom dates, compared with as many days before", [r.json.totals, r.json.compareFrom, r.json.compareTo]);
r = await owner("GET", "/reports/channels");
ok(r.json.from === dayKey(29) && r.json.totals.orders === 6, "The last 30 days by default", [r.json.from, r.json.totals.orders]);
for (const [q, label] of [["period=nope", "An unknown period"], [`from=${dayKey(1)}&to=${dayKey(2)}`, "A first day after the last"], ["from=2026-01-01", "Only a first day"]]) {
  r = await owner("GET", `/reports/channels?${q}`);
  ok(r.status === 400, `${label} is refused`, r);
}

// --- CSV ---
r = await owner("GET", "/reports/channels/export?period=7d");
const lines = r.text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(r.headers.get("content-type").startsWith("text/csv") && r.headers.get("content-disposition").includes(`sales-channels-${dayKey(6)}-to-${today}.csv`), "The export is a CSV file named after the period", r.headers.get("content-disposition"));
ok(lines.length === 6 && lines[1] === "Online store,1,2,USD,39.98,10,29.98,39.98,1,0,0.1" && lines[2] === "Instagram,1,3,USD,0.3,5,-4.7,0.3,1,0,19.99" && lines[5] === "All channels,4,8,USD,40.58,15,25.58,10.15,3,2,20.09", "It has every channel and the total", lines);

// --- Who may look ---
ok((await marketer("GET", "/reports/channels")).status === 200 && (await marketer("GET", "/reports/channels/export")).status === 200, "A role that can view reports sees and exports channels");
ok((await support("GET", "/reports/channels")).status === 403 && (await support("GET", "/reports/channels/export")).status === 403, "A role without reports doesn't");

// --- Later changes ---
await db.query(`UPDATE "order" SET currency = 'EUR' WHERE id = $1`, [a2.id]);
r = await owner("GET", "/reports/channels?period=7d");
ok(r.json.channels[0].orders === 0 && r.json.channels[0].refunds === "0.00" && r.json.otherCurrencyOrders === 1, "An order in another currency is left out, with its refunds, and counted", r.json.channels[0]);

await db.end();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
