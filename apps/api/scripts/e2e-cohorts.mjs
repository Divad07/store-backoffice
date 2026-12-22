// End-to-end check of customer cohorts: first orders in the store's time zone, active customers per month after, money, channels, CSV, permissions.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 node scripts/e2e-cohorts.mjs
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
/** Noon in Manila on the 15th, as the UTC time the database holds; `hour` moves it within that day. */
const midMonth = (back, hour = 4) => new Date(Date.UTC(year, month - 1 - back, 15, hour)).toISOString().replace("T", " ").slice(0, 19);
/** 00:30 in Manila on the 1st, which is still the month before in UTC. */
const justAfterMidnight = (back) => new Date(Date.UTC(year, month - 1 - back, 1, 0, 30) - 8 * 3_600_000).toISOString().replace("T", " ").slice(0, 19);

const product = (title, variants, options = []) => owner("POST", "/catalog/products", { title, status: "live", options, variants });
const tee = (await product("Tee", [{ sku: "TEE-S", optionValues: ["S"], price: "19.99", stock: 50 }], [{ name: "Size", values: ["S"] }])).json;
const mug = (await product("Mug", [{ sku: "MUG", optionValues: [], price: "0.10", stock: 100 }])).json;
const customer = async (name) => (await owner("POST", "/customers", { name, email: `${name.toLowerCase()}@example.com` })).json;
const [ana, ben, cleo, dan, eve] = [await customer("Ana"), await customer("Ben"), await customer("Cleo"), await customer("Dan"), await customer("Eve")];

const line = (v, quantity) => ({ variantId: v.id, quantity, unitPrice: v.price });
const place = async (who, items, more = {}) => (await owner("POST", "/orders", { customerId: who?.id, name: who?.name ?? "Guest", email: who?.email ?? "guest@example.com", phone: "", shippingAddress: null, items, shippingCost: "0", discount: "0", ...more })).json;
const step = async (o, name, body = {}) => (await owner("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body })).json;
const dated = (o, at) => db.query(`UPDATE "order" SET "createdAt" = $2, "paidAt" = CASE WHEN "paidAt" IS NULL THEN NULL ELSE $2::timestamp END WHERE id = $1`, [o.id, at]);
const paid = async (who, items, at, more) => { const o = await step(await place(who, items, more), "paid"); await dated(o, at); return o; };

// Three months ago Ana (online store) and Ben (Instagram) ordered for the first time. Ben got 0.10 back.
await paid(ana, [line(tee.variants[0], 2)], midMonth(3));
const b1 = await paid(ben, [line(mug.variants[0], 3)], midMonth(3), { channel: "instagram" });
r = await owner("POST", `/orders/${b1.id}/refunds`, { updatedAt: (await owner("GET", `/orders/${b1.id}`)).json.updatedAt, amount: "0.10" });
ok(r.status < 300, "A refund is recorded on Ben's first order", r);
// Ana came back last month by phone, and this month with an order that isn't paid yet.
await paid(ana, [line(mug.variants[0], 1)], midMonth(1), { channel: "phone" });
await place(ana, [line(mug.variants[0], 1)]);
// Dan first ordered 13 months ago, before the last 12 months, and came back two months ago.
await paid(dan, [line(mug.variants[0], 1)], midMonth(13));
await paid(dan, [line(mug.variants[0], 1)], midMonth(2));
// Eve's first order is half an hour into last month in Manila, still the month before in UTC.
await paid(eve, [line(mug.variants[0], 1)], justAfterMidnight(1));
// Cleo's first order was cancelled, so her first order that counts is this month's. A guest bought too.
const c1 = await step(await place(cleo, [line(mug.variants[0], 1)]), "cancelled");
await dated(c1, midMonth(1));
await step(await place(cleo, [line(tee.variants[0], 1)]), "paid");
await step(await place(null, [line(mug.variants[0], 5)]), "paid");

// --- The last 12 months ---
r = await owner("GET", "/reports/cohorts");
const report = r.json;
ok(r.status === 200 && report.cohorts.length === 12 && report.cohorts[0].month === monthKey(11) && report.cohorts[11].month === monthKey(0), "There is a cohort for each of the last 12 months, oldest first", report?.cohorts?.map((c) => c.month));
ok(report.from === `${monthKey(11)}-01` && report.to === today, "They run from the 1st of the first month to today", [report.from, report.to]);
ok(report.cohorts.every((c, i) => c.active.length === 12 - i && c.spent.length === 12 - i), "Each cohort has a column for every month up to this one", report.cohorts.map((c) => c.active.length));

const byMonth = new Map(report.cohorts.map((c) => [c.month, c]));
const three = byMonth.get(monthKey(3));
ok(three.customers === 2 && three.active.join() === "2,0,1,1" && three.orders.join() === "2,0,1,1", "Ana and Ben started three months ago; Ana came back two months later, and again this month with an unpaid order", three);
ok(three.net.join() === "40.18,0.00,0.10,0.00", "Money is paid orders less refunds, in the month the order was placed; an unpaid order adds nothing", three.net);
ok(three.spent.join() === "20.09,20.09,20.14,20.14", "What a customer spent adds up month by month, divided by the cohort's size", three.spent);
ok(byMonth.get(monthKey(2)).customers === 0, "Dan's second order doesn't start a cohort: his first was before the period", byMonth.get(monthKey(2)));
const one = byMonth.get(monthKey(1));
ok(one.customers === 1 && one.active.join() === "1,0" && one.net[0] === "0.10", "Half an hour after midnight on the 1st counts in that month; a cancelled first order doesn't start a cohort", one);
const now = byMonth.get(monthKey(0));
ok(now.customers === 1 && now.active.join() === "1" && now.net[0] === "19.99", "Cleo's cohort is the month of her first order that wasn't cancelled; guests aren't customers", now);

const t = report.totals;
ok(t.customers === 4 && t.repeatCustomers === 1 && t.repeatRate === 25 && t.orders === 6 && t.net === "60.37" && t.spentPerCustomer === "15.09", "The totals: 4 new customers, 1 came back in a later month", t);
const a = report.average;
ok(a.length === 12 && a[0].retention === 100 && a[0].customers === 4 && a[0].spent === "15.07", "Month 0 is everyone", a[0]);
ok(a[1].customers === 3 && a[1].retention === 0 && a[1].spent === "13.43", "Month 1 only counts the cohorts old enough to have one", a[1]);
ok(a[2].customers === 2 && a[2].retention === 50 && a[2].spent === "20.14" && a[3].retention === 50, "Months 2 and 3 have Ana and Ben's cohort only", a.slice(2, 4));
ok(a.slice(4).every((x) => x.retention === null && x.spent === null && x.customers === 0), "Months no cohort with customers has reached have no average", a.slice(4));

// --- Periods and channels ---
r = await owner("GET", "/reports/cohorts?period=24m");
const dan24 = r.json.cohorts.find((c) => c.month === monthKey(13));
ok(r.json.cohorts.length === 24 && r.json.totals.customers === 5 && r.json.totals.repeatCustomers === 2, "The last 24 months include Dan, who came back", r.json.totals);
ok(dan24.customers === 1 && dan24.active.length === 14 && dan24.active[11] === 1 && dan24.active.filter(Boolean).length === 2, "Dan's cohort shows him back 11 months later", dan24);
r = await owner("GET", "/reports/cohorts?period=6m");
ok(r.json.cohorts.length === 6 && r.json.from === `${monthKey(5)}-01`, "The last 6 months", [r.json.cohorts.length, r.json.from]);
r = await owner("GET", "/reports/cohorts?channel=instagram");
const insta = r.json.cohorts.find((c) => c.month === monthKey(3));
ok(r.json.totals.customers === 1 && insta.customers === 1 && insta.net[0] === "0.20" && insta.active.join() === "1,0,0,0", "A channel keeps the customers whose first order came from it", r.json.totals);
r = await owner("GET", "/reports/cohorts?channel=phone");
ok(r.json.totals.customers === 0, "Ana's later order by phone doesn't put her in the phone cohorts", r.json.totals);
for (const [q, label] of [["period=3y", "An unknown period"], ["channel=nope", "An unknown channel"]]) {
  r = await owner("GET", `/reports/cohorts?${q}`);
  ok(r.status === 400, `${label} is refused`, r);
}

// --- CSV ---
r = await owner("GET", "/reports/cohorts/export?period=6m");
let lines = r.text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(r.headers.get("content-type").startsWith("text/csv") && r.headers.get("content-disposition").includes(`customer-cohorts-retention-${monthKey(5)}-01-to-${today}.csv`), "The export is a CSV file named after what it shows and the period", r.headers.get("content-disposition"));
ok(lines[0] === "First order,Customers,Month 0,Month 1,Month 2,Month 3,Month 4,Month 5" && lines[3] === `${monthKey(3)},2,100,0,50,50` && lines[6] === `${monthKey(0)},1,100` && lines[1] === `${monthKey(5)},0,0,0,0,0,0,0`, "By default it has the percent of each cohort that ordered each month", lines);
r = await owner("GET", "/reports/cohorts/export?period=6m&show=customers");
lines = r.text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(lines[3] === `${monthKey(3)},2,2,0,1,1`, "Or the customers", lines[3]);
r = await owner("GET", "/reports/cohorts/export?period=6m&show=spent");
lines = r.text.replace(/^\uFEFF/, "").trim().split("\r\n");
ok(lines[0].startsWith("First order,Customers,Currency,Month 0") && lines[3] === `${monthKey(3)},2,USD,20.09,20.09,20.14,20.14`, "Or what a customer spent so far, with the currency", lines);

// --- Who may look ---
ok((await marketer("GET", "/reports/cohorts")).status === 200 && (await marketer("GET", "/reports/cohorts/export")).status === 200, "A role that can view reports sees and exports cohorts");
ok((await support("GET", "/reports/cohorts")).status === 403 && (await support("GET", "/reports/cohorts/export")).status === 403, "A role without reports doesn't");

// --- Later changes ---
await db.query(`UPDATE "order" SET currency = 'EUR' WHERE id = $1`, [b1.id]);
r = await owner("GET", "/reports/cohorts");
const moved = r.json.cohorts.find((c) => c.month === monthKey(3));
ok(moved.customers === 2 && moved.net[0] === "39.98", "An order in another currency still makes a customer, but adds no money", moved);

await db.end();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
