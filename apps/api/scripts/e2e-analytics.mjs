// End-to-end check of business analytics: months in the store's time zone, a year earlier, customers, best sellers, channels, CSV, permissions.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 node scripts/e2e-analytics.mjs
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

// Months counted back from the current one in Manila: 0 is this month.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
const monthKey = (back) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7);
/** Noon in Manila on the 15th, as the UTC time the database holds. */
const midMonth = (back) => new Date(Date.UTC(year, month - 1 - back, 15, 4)).toISOString().replace("T", " ").slice(0, 19);
/** 00:30 in Manila on the 1st, which is still the month before in UTC. */
const justAfterMidnight = (back) => new Date(Date.UTC(year, month - 1 - back, 1, 0, 30) - 8 * 3_600_000).toISOString().replace("T", " ").slice(0, 19);

const product = (title, variants, options = []) => owner("POST", "/catalog/products", { title, status: "live", options, variants });
const tee = (await product("Tee", [{ sku: "TEE-S", optionValues: ["S"], price: "19.99", stock: 50 }, { sku: "TEE-M", optionValues: ["M"], price: "19.99", stock: 50 }], [{ name: "Size", values: ["S", "M"] }])).json;
const mug = (await product("Mug", [{ sku: "MUG", optionValues: [], price: "0.10", stock: 100 }])).json;
const ana = (await owner("POST", "/customers", { name: "Ana", email: "ana@example.com" })).json;
const ben = (await owner("POST", "/customers", { name: "Ben", email: "ben@example.com" })).json;
const cleo = (await owner("POST", "/customers", { name: "Cleo", email: "cleo@example.com" })).json;

const line = (v, quantity) => ({ variantId: v.id, quantity, unitPrice: v.price });
const place = async (who, items, more = {}) => (await owner("POST", "/orders", { customerId: who?.id, name: who?.name ?? "Guest", email: who?.email ?? "guest@example.com", phone: "", shippingAddress: null, items, shippingCost: "0", discount: "0", ...more })).json;
const step = async (o, name, body = {}) => (await owner("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body })).json;
const dated = (o, at) => db.query(`UPDATE "order" SET "createdAt" = $2, "paidAt" = CASE WHEN "paidAt" IS NULL THEN NULL ELSE $2::timestamp END WHERE id = $1`, [o.id, at]);

// Ana first bought 13 months ago: in the year before the last 12 months.
const a1 = await step(await place(ana, [line(tee.variants[0], 2)]), "paid");
await dated(a1, midMonth(13));
// Two months ago Ana came back, and Ben bought twice: his first order ever and a second one.
const a2 = await step(await place(ana, [line(tee.variants[1], 1)]), "paid");
await dated(a2, midMonth(2));
const b1 = await step(await place(ben, [line(mug.variants[0], 3)]), "paid");
await dated(b1, midMonth(2));
const b2 = await step(await place(ben, [line(tee.variants[0], 1)]), "paid");
await dated(b2, midMonth(2).replace("04:00", "05:00"));
// Half an hour into last month in Manila, still the month before in UTC.
const d = await step(await place(ana, [line(mug.variants[0], 1)]), "paid");
await dated(d, justAfterMidnight(1));
// This month: a guest on Instagram, a cancelled order, and a refund on Ana's order from two months ago.
const g = await step(await place(null, [line(mug.variants[0], 1)], { channel: "instagram" }), "paid");
const c = await step(await place(cleo, [line(mug.variants[0], 1)]), "cancelled");
await dated(c, midMonth(1));
r = await owner("POST", `/orders/${a2.id}/refunds`, { updatedAt: (await owner("GET", `/orders/${a2.id}`)).json.updatedAt, amount: "10" });
ok(r.status < 300, "A refund is recorded this month", r);

// --- The last 12 months ---
r = await owner("GET", "/reports/analytics");
const report = r.json;
ok(r.status === 200 && report.months.length === 12 && report.months[0].month === monthKey(11) && report.months[11].month === monthKey(0), "The last 12 months are there, oldest first, this month included", report?.months?.map((m) => m.month));
ok(report.from === `${monthKey(11)}-01` && report.to === today, "They run from the 1st of the first month to today", [report.from, report.to]);
ok(report.compareFrom === `${monthKey(23)}-01` && report.compareTo === `${year - 1}${today.slice(4)}`.replace(/-02-29$/, "-02-28"), "They are compared with the same days a year earlier", [report.compareFrom, report.compareTo]);

const t = report.totals;
ok(t.orders === 5 && t.total === "40.48" && t.refunds === "10.00" && t.net === "30.48" && t.averageOrder === "8.10", "Sales add up exactly: paid orders, refunds, net and the average order", t);
ok(t.customers === 2 && t.newCustomers === 1 && t.returningCustomers === 2, "Guests and cancelled orders don't count as customers; Ana and Ben both came back, Ben is new", t);
ok(report.before.orders === 1 && report.before.net === "39.98" && report.before.customers === 1 && report.before.newCustomers === 1 && report.before.returningCustomers === 0, "The year before has Ana's first order", report.before);

const [two, one, now] = report.months.slice(9);
ok(two.orders === 3 && two.total === "40.28" && two.net === "40.28" && two.averageOrder === "13.43", "Two months ago: three paid orders", two);
ok(two.customers === 2 && two.newCustomers === 1 && two.returningCustomers === 2, "Someone whose first and second order fall in one month is both new and returning", two);
ok(one.orders === 1 && one.total === "0.10" && one.customers === 1 && one.returningCustomers === 1, "Half an hour after midnight on the 1st counts in that month", one);
ok(one.before.month === monthKey(13) && one.before.orders === 1 && one.before.net === "39.98" && one.before.customers === 1, "Each month has the same month a year earlier", one.before);
ok(now.orders === 1 && now.refunds === "10.00" && now.net === "-9.90" && now.customers === 0, "A refund counts in the month it was made", now);
ok(report.months[0].orders === 0 && report.months[0].net === "0.00" && report.months[0].averageOrder === "0.00", "A month without sales is all zeros", report.months[0]);

ok(report.products.map((p) => [p.title, p.quantity, p.orders, p.sales, p.share].join()).join("|") === "Tee,2,2,39.98,98.8|Mug,5,3,0.50,1.2", "Best sellers are whole products, highest sales first, with their share", report.products);
ok(report.products[0].salesBefore === "39.98" && report.products[1].salesBefore === null && report.productCount === 2, "They are compared with a year earlier, when they sold then", report.products);
ok(report.products[0].units.length === 12 && report.products[0].units[9] === 2 && report.products[1].units.slice(9).join() === "3,1,1", "Each has its units per month", report.products.map((p) => p.units));

// --- Channels and periods ---
r = await owner("GET", "/reports/analytics?channel=instagram");
ok(r.json.totals.orders === 1 && r.json.totals.total === "0.10" && r.json.totals.refunds === "0.00" && r.json.totals.customers === 0 && r.json.productCount === 1, "A channel narrows sales, refunds, customers and products", r.json.totals);
r = await owner("GET", "/reports/analytics?period=24m");
ok(r.json.months.length === 24 && r.json.totals.orders === 6 && r.json.totals.newCustomers === 2, "The last 24 months include Ana's first order", r.json.totals);
r = await owner("GET", "/reports/analytics?period=this_year");
ok(r.json.from === `${year}-01-01` && r.json.to === today && r.json.months.length === month, "This year runs from 1 January to today", [r.json.from, r.json.months.length]);
r = await owner("GET", "/reports/analytics?period=last_year");
ok(r.json.from === `${year - 1}-01-01` && r.json.to === `${year - 1}-12-31` && r.json.months.length === 12 && r.json.compareFrom === `${year - 2}-01-01`, "Last year is the whole year before", [r.json.from, r.json.to, r.json.compareFrom]);
for (const [q, label] of [["period=nope", "An unknown period"], ["channel=nope", "An unknown channel"]]) {
  r = await owner("GET", `/reports/analytics?${q}`);
  ok(r.status === 400, `${label} is refused`, r);
}

// --- CSV ---
r = await owner("GET", "/reports/analytics/export");
const lines = r.text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(r.headers.get("content-type").startsWith("text/csv") && r.headers.get("content-disposition").includes(`business-analytics-${report.from}-to-${today}.csv`), "The export is a CSV file named after the period", r.headers.get("content-disposition"));
ok(lines.length === 13 && lines[10] === `${monthKey(2)},3,USD,40.28,0,40.28,13.43,2,1,2,0` && lines[11] === `${monthKey(1)},1,USD,0.1,0,0.1,0.1,1,0,1,39.98` && lines[12] === `${monthKey(0)},1,USD,0.1,10,-9.9,0.1,0,0,0,0`, "It has every month, with net sales a year earlier", lines);

// --- Who may look ---
ok((await marketer("GET", "/reports/analytics")).status === 200 && (await marketer("GET", "/reports/analytics/export")).status === 200, "A role that can view reports sees and exports analytics");
ok((await support("GET", "/reports/analytics")).status === 403 && (await support("GET", "/reports/analytics/export")).status === 403, "A role without reports doesn't");

// --- Later changes ---
await owner("DELETE", `/catalog/products/${tee.id}`);
r = await owner("GET", "/reports/analytics");
ok(r.json.products[0].title === "Tee" && r.json.products[0].deleted === true && r.json.products[0].quantity === 2 && r.json.products[0].salesBefore === "39.98", "A deleted product keeps its sales and its year-earlier figure", r.json.products[0]);
await db.query(`UPDATE "order" SET currency = 'EUR' WHERE id = $1`, [g.id]);
r = await owner("GET", "/reports/analytics");
ok(r.json.totals.orders === 4 && r.json.otherCurrencyOrders === 1, "An order in another currency is left out of sales, and counted", r.json.totals);

await db.end();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
