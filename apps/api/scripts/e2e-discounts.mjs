// End-to-end check of discount codes: adding, limits, dates, use on orders, affiliates' codes, list, permissions, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-discounts.mjs
// Expects no orders, products, affiliates or discounts, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? API;
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "Staff-Demo-123!";

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)?.slice(0, 800)}` : ""}`);
  if (!cond) failures++;
};

async function signIn(email, password) {
  const res = await fetch(`${API}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`Sign-in failed for ${email}: ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return async (method, path, body) => {
    const r = await fetch(`${API}/api${path}`, { method, headers: { Origin: ORIGIN, Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text };
  };
}
const owner = await signIn(OWNER.email, OWNER.password);
const support = await signIn("support@example.com", STAFF_PASSWORD);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
const D = "/marketing/discounts";
let r;

const mug = (await owner("POST", "/catalog/products", { title: "Mug", status: "live", options: [], variants: [{ sku: "MUG", optionValues: [], price: "50", stock: 500 }] })).json;
const order = (extra = {}, quantity = 2) => support("POST", "/orders", {
  name: "Buyer Bea", email: "bea@example.com", shippingAddress: { line1: "1 Street", city: "Manila", country: "PH" },
  items: [{ variantId: mug.variants[0].id, quantity, unitPrice: "50" }], shippingCost: "10", discount: "0", ...extra,
});
const add = (input) => marketer("POST", D, { type: "PERCENT", value: "10", ...input });
const look = (code) => support("GET", `/orders/discount-code?code=${encodeURIComponent(code)}`);
const get = async (code) => (await marketer("GET", `${D}?q=${code}`)).json.items.find((d) => d.code === code);
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString();

// --- Adding ---
r = await add({ code: "summer10", minSubtotal: "", usageLimit: "", startsAt: null, endsAt: null });
ok(r.status === 201 && r.json.code === "SUMMER10" && r.json.value === "10" && r.json.state === "active" && r.json.minSubtotal === null && r.json.usageLimit === null, "A code can be added; it becomes upper case, and empty fields mean none", r);
const summer = r.json;
ok((await add({ code: "SUMMER10" })).json?.code === "CODE_TAKEN", "A code exists once");
ok((await marketer("GET", `${D}/${summer.id}`)).json?.code === "SUMMER10" && (await marketer("GET", `${D}/nope`)).status === 404 && (await support("GET", `${D}/${summer.id}`)).status === 403, "One code can be opened, with access to marketing");
for (const bad of [{ code: "A B" }, { code: "AB" }, { value: "0" }, { value: "101" }, { value: "1.234" }, { value: "-5" }, { type: "FREE" }, { type: "AMOUNT", value: "0" }, { minSubtotal: "0" }, { usageLimit: "0" }, { usageLimit: "1.5" }, { usageLimit: "x" }, { endsAt: "tomorrow" }, { startsAt: inDays(2), endsAt: inDays(1) }]) {
  ok((await add({ code: "NEWCODE", ...bad })).status === 400, `Refused: ${JSON.stringify(bad)}`);
}

// --- On an order ---
r = await look(" summer10 ");
ok(r.json?.type === "PERCENT" && r.json.value === "10" && r.json.code === "SUMMER10", "Staff taking orders can look up a code", r);
ok((await look("NOPE")).json?.code === "DISCOUNT_NOT_FOUND", "An unknown code is refused");
const ten = { code: "SUMMER10", type: "PERCENT", value: "10" };
r = await order({ discountCode: ten, discount: "3" });
const first = r.json;
ok(first?.discount === "13.00" && first.total === "97.00" && first.discountCode?.code === "SUMMER10" && first.discountCode.amount === "10.00", "It comes off the products, on top of what staff gave", r);
ok((await order()).json?.discountCode === null, "An order without a code has none");
ok((await order({ discountCode: { ...ten, value: "20" } })).json?.code === "DISCOUNT_CHANGED", "Another discount than on the screen is refused");
ok((await order({ discountCode: { ...ten, code: "NOPE" } })).json?.code === "DISCOUNT_NOT_FOUND", "So is an unknown code");

await add({ code: "BIG", type: "AMOUNT", value: "80" });
const big = { code: "BIG", type: "AMOUNT", value: "80" };
r = await order({ discountCode: big }, 1);
ok(r.json?.discount === "50.00" && r.json.total === "10.00", "An amount never takes more than the products cost", r);
await add({ code: "MIN100", type: "AMOUNT", value: "15.50", minSubtotal: "100" });
const min = { code: "MIN100", type: "AMOUNT", value: "15.5" };
ok((await look("MIN100")).json?.minSubtotal === "100.00", "The lookup says what the minimum is");
ok((await order({ discountCode: min }, 1)).json?.code === "DISCOUNT_MINIMUM", "Below the minimum it is refused");
ok((await order({ discountCode: min }, 2)).json?.discount === "15.50", "At the minimum it works");

// --- With an affiliate's code ---
r = await marketer("POST", "/marketing/affiliates", { name: "Maria", email: "maria@example.com", code: "MARIA", commissionRate: "10", discountRate: "20" });
ok(r.status === 201, "An affiliate is ready", r);
ok((await add({ code: "MARIA" })).json?.code === "CODE_TAKEN" && (await marketer("POST", "/marketing/affiliates", { name: "Ben", email: "ben@example.com", code: "SUMMER10", commissionRate: "10" })).json?.code === "CODE_TAKEN", "A code can't be both a discount and an affiliate's");
r = await order({ discountCode: ten, affiliate: { code: "MARIA", discountRate: "20" } });
ok(r.json?.discount === "30.00" && r.json.discountCode.amount === "10.00", "Both can be used on one order", r);
const sale = (await marketer("GET", `/marketing/affiliates/${r.json.affiliate.id}`)).json.sales[0];
ok(sale.base === "70.00" && sale.commission === "7.00", "The commission is on what is left after both", sale);
r = await order({ discountCode: big, affiliate: { code: "MARIA", discountRate: "20" } }, 1);
ok(r.json?.discount === "50.00" && r.json.discountCode.amount === "40.00", "Together they never take more than the products cost", r);

// --- Limit ---
await add({ code: "ONCE", usageLimit: "1" });
const once = { code: "ONCE", type: "PERCENT", value: "10" };
const both = await Promise.all([order({ discountCode: once }), order({ discountCode: once })]);
ok(both.map((x) => x.status).sort().join() === "201,409", "Two orders at once can't both take the last use", both.map((x) => x.json?.code));
ok((await get("ONCE")).state === "used_up" && (await look("ONCE")).status === 409, "Then it is used up");
const taken = both.find((x) => x.status === 201).json;
await support("POST", `/orders/${taken.id}/cancelled`, { updatedAt: taken.updatedAt });
ok((await get("ONCE")).state === "active" && (await get("ONCE")).used === 0, "Cancelling the order gives the use back");

// --- Dates and pausing ---
await add({ code: "LATER", startsAt: inDays(1), endsAt: inDays(2) });
await add({ code: "OLD", startsAt: inDays(-2), endsAt: inDays(-1) });
await add({ code: "NOW", startsAt: inDays(-1), endsAt: inDays(1) });
ok((await get("LATER")).state === "scheduled" && (await look("LATER")).status === 409, "A code doesn't work before it starts");
ok((await get("OLD")).state === "expired" && (await look("OLD")).status === 409, "Nor after it ended");
ok((await get("NOW")).state === "active" && (await look("NOW")).status === 200, "In between it does");

let s = await get("SUMMER10");
ok(s.used === 2 && s.given === "20.00", "The list has how often it was used and what it gave", s);
r = await marketer("PUT", `${D}/${s.id}`, { ...s, value: "25", active: false });
ok(r.json?.value === "25" && r.json.state === "paused", "A code can be changed and paused", r);
ok((await marketer("PUT", `${D}/${s.id}`, { ...s, value: "30" })).json?.code === "DISCOUNT_CHANGED", "A save over someone else's changes is refused");
ok((await look("SUMMER10")).status === 409 && (await order({ discountCode: ten })).status === 409, "A paused code doesn't work");
ok((await support("GET", `/orders/${first.id}`)).json?.discount === "13.00", "Earlier orders keep their discount");

// --- Editing an order ---
r = await support("PUT", `/orders/${first.id}/contents`, { updatedAt: first.updatedAt, shippingMethod: null, contents: { items: [{ id: first.items[0].id, quantity: 2 }], shippingCost: "10", discount: "4" } });
ok(r.json?.discount === "4.00" && r.json.discountCode?.amount === "4.00", "Lowering an order's discount lowers what the code gave", r);

// --- List ---
r = await marketer("GET", D);
ok(r.json?.total === 7, "The list has every code", r.json?.total);
for (const sort of ["code", "used", "given", "ends", "newest"]) for (const dir of ["asc", "desc"]) {
  const page = (await marketer("GET", `${D}?sort=${sort}&dir=${dir}&pageSize=1`)).json;
  if (page?.items?.length !== 1 || page.pages !== 7) ok(false, `Sort by ${sort} ${dir}`, page);
}
ok((await marketer("GET", `${D}?sort=ends`)).json.items[0].code === "OLD", "Codes without an end come last");
for (const [status, code] of [["scheduled", "LATER"], ["expired", "OLD"], ["paused", "SUMMER10"]]) {
  r = await marketer("GET", `${D}?status=${status}`);
  ok(r.json?.total === 1 && r.json.items[0].code === code, `It can be filtered by ${status}`, r);
}
ok((await marketer("GET", `${D}?q=%25`)).json?.total === 0, "A % in the search is just a %");

// --- Who may do what ---
ok((await support("GET", D)).status === 403 && (await support("POST", D, {})).status === 403 && (await support("DELETE", `${D}/${summer.id}`)).status === 403, "Marketing access is needed");
ok((await marketer("GET", "/orders/discount-code?code=NOW")).status === 403, "Looking up a code needs access to orders");

// --- Deleting ---
ok((await marketer("DELETE", `${D}/${summer.id}`)).status === 204 && (await marketer("DELETE", `${D}/${summer.id}`)).status === 404, "A code can be deleted, once");
ok((await support("GET", `/orders/${first.id}`)).json?.discountCode?.code === "SUMMER10", "Orders still say which code was used");
ok((await add({ code: "SUMMER10" })).json?.used === 0, "The code can be used again, and counts from 0");
const log = (await owner("GET", "/audit-logs?pageSize=100")).json.items;
for (const action of ["DISCOUNT_CREATED", "DISCOUNT_UPDATED", "DISCOUNT_DELETED"]) ok(log.some((e) => e.action === action && e.metadata?.name), `${action} is in the audit log`);

console.log(failures ? `\n${failures} FAILED` : "\nAll passed");
process.exit(failures ? 1 : 0);
