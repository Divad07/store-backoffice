// End-to-end check of sales reports: days in the store's time zone, refunds, products, channels, periods, permissions, CSV.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 node scripts/e2e-reports.mjs
// Expects no orders or products, REQUIRE_2FA=false and SEED_STAFF=true (see README). DATABASE_URL is the API's own, to move
// payment dates back. Use a throwaway database.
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

const product = (title, variants, options = []) => owner("POST", "/catalog/products", { title, status: "live", options, variants });
const tee = (await product("Tee", [{ sku: "TEE-S", optionValues: ["S"], price: "19.99", stock: 50 }, { sku: "TEE-M", optionValues: ["M"], price: "19.99", stock: 50 }], [{ name: "Size", values: ["S", "M"] }])).json;
const mug = (await product("Mug", [{ sku: "MUG", optionValues: [], price: "0.10", stock: 100 }])).json;
const line = (v, unitPrice, quantity) => ({ variantId: v.id, quantity, unitPrice });
const place = async (items, more = {}) => (await owner("POST", "/orders", { name: "Ana", email: "ana@example.com", phone: "", shippingAddress: null, items, ...more })).json;
const step = async (o, name, body = {}) => (await owner("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body })).json;
const paidAt = async (o, at) => { await db.query(`UPDATE "order" SET "paidAt" = $2 WHERE id = $1`, [o.id, at]); };

// 15 March 23:30 and 16 March 00:30 in Manila are the same day in UTC.
let first = await step(await place([line(tee.variants[0], "19.99", 2), line(mug.variants[0], "0.10", 3)], { shippingCost: "5", discount: "1.28" }), "paid");
const second = await step(await place([line(tee.variants[0], "19.99", 1), line(tee.variants[1], "19.99", 1)], { channel: "instagram" }), "paid");
await place([line(mug.variants[0], "0.10", 50)]); // never paid
first = await step(first, "refunds", { amount: "10" });
await paidAt(first, "2026-03-15 15:30:00");
await paidAt(second, "2026-03-15 16:30:00");
await db.query(`UPDATE order_refund SET "createdAt" = '2026-03-17 16:00:00' WHERE "orderId" = $1`, [first.id]); // midnight, so 18 March

const march = "from=2026-03-14&to=2026-03-18";
r = await owner("GET", `/reports/sales?${march}`);
const report = r.json;
ok(r.status === 200 && report.days.map((d) => d.date).join() === "2026-03-14,2026-03-15,2026-03-16,2026-03-17,2026-03-18", "Every day of the period is there, oldest first", r);
const [empty, d15, d16, d17, d18] = report.days;
ok(empty.orders === 0 && empty.total === "0.00" && d17.net === "0.00", "A day without sales is all zeros", empty);
ok(d15.orders === 1 && d15.products === "40.28" && d15.discounts === "1.28" && d15.shipping === "5.00" && d15.total === "44.00" && d15.refunds === "0.00", "An order counts on the day it was paid in the store's time zone", d15);
ok(d16.orders === 1 && d16.total === "39.98", "Half an hour after midnight is the next day", d16);
ok(d18.orders === 0 && d18.refunds === "10.00" && d18.net === "-10.00", "A refund counts on the day it was made", d18);
ok(report.totals.orders === 2 && report.totals.total === "83.98" && report.totals.refunds === "10.00" && report.totals.net === "73.98", "The totals add up exactly", report.totals);

ok(report.products.map((p) => [p.sku, p.quantity, p.orders, p.sales].join()).join("|") === "TEE-S,3,2,59.97|TEE-M,1,1,19.99|MUG,3,1,0.30", "Products are listed per variant, highest sales first, without unpaid orders", report.products);
ok(report.productCount === 3 && report.products[0].optionValues.join() === "S" && report.products[2].optionValues.length === 0, "They have their options", report.products);
ok(Math.abs(report.products.reduce((n, p) => n + Number(p.sales), 0) - Number(report.totals.products)) < 0.001, "The products add up to the total for products");

r = await owner("GET", `/reports/sales?${march}&channel=instagram`);
ok(r.json.totals.total === "39.98" && r.json.totals.refunds === "0.00" && r.json.productCount === 2, "A channel narrows days, refunds and products", r.json);
r = await owner("GET", "/reports/sales?from=2026-03-18&to=2026-03-18");
ok(r.json.days.length === 1 && r.json.totals.net === "-10.00" && r.json.productCount === 0, "One day can be a period", r.json);

// --- Periods ---
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
r = await owner("GET", "/reports/sales");
ok(r.json.days.length === 30 && r.json.to === today, "Without a choice it is the last 30 days", [r.json.from, r.json.to]);
r = await owner("GET", "/reports/sales?period=7d");
ok(r.json.days.length === 7 && r.json.to === today, "The last 7 days end today");
r = await owner("GET", "/reports/sales?period=month");
ok(r.json.from === `${today.slice(0, 8)}01` && r.json.to === today, "This month runs up to today", [r.json.from, r.json.to]);
const thisMonth = r.json.from;
r = await owner("GET", "/reports/sales?period=last_month");
ok(r.json.from.endsWith("-01") && new Date(Date.parse(r.json.to) + 86_400_000).toISOString().slice(0, 10) === thisMonth, "Last month is the whole month before", [r.json.from, r.json.to]);
for (const [q, label] of [["from=2026-03-02&to=2026-03-01", "A period that ends before it starts"], ["from=2026-03-01", "Half a period"], ["from=2024-01-01&to=2025-06-01", "More than 366 days"], ["from=2026-03-01&to=2999-01-01", "A day in the future"], ["from=2026-02-30&to=2026-03-01", "A day that doesn't exist"], ["channel=nope", "An unknown channel"]]) {
  r = await owner("GET", `/reports/sales?${q}`);
  ok(r.status === 400, `${label} is refused`, r);
}

// --- CSV ---
r = await owner("GET", `/reports/sales/export?${march}`);
let lines = r.text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(r.headers.get("content-type").startsWith("text/csv") && r.headers.get("content-disposition").includes("sales-by-day-2026-03-14-to-2026-03-18.csv"), "The export is a CSV file named after the period", r.headers.get("content-disposition"));
ok(lines.length === 6 && lines[2] === "2026-03-15,1,USD,40.28,1.28,5,44,0,44" && lines[5] === "2026-03-18,0,USD,0,0,0,0,10,-10", "It has the days, and a negative amount stays a number", lines);
lines = (await owner("GET", `/reports/sales/export?${march}&by=product&channel=instagram`)).text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(lines.length === 3 && lines[1] === "Tee,M,TEE-M,1,1,USD,19.99", "Products can be exported, for one channel", lines);

// --- Who may look ---
ok((await marketer("GET", "/reports/sales")).status === 200 && (await marketer("GET", "/reports/sales/export")).status === 200, "A role that can view reports sees and exports them");
ok((await support("GET", "/reports/sales")).status === 403 && (await support("GET", "/reports/sales/export")).status === 403, "A role without reports doesn't");

// --- Later changes ---
await owner("DELETE", `/catalog/products/${tee.id}`);
r = await owner("GET", `/reports/sales?${march}`);
ok(r.json.totals.total === "83.98" && r.json.products[0].title === "Tee" && r.json.products[0].quantity === 3 && r.json.productCount === 3, "Deleted products keep their sales", r.json.products);
await db.query(`UPDATE "order" SET currency = 'EUR' WHERE id = $1`, [second.id]);
r = await owner("GET", `/reports/sales?${march}`);
ok(r.json.totals.total === "44.00" && r.json.otherCurrencyOrders === 1, "An order in another currency is left out, and counted", r.json.totals);

await db.end();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
