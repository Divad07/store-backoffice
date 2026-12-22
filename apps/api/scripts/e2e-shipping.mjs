// End-to-end check of Settings → Shipping and delivery: rates and carriers, validation, saving over someone else's
// change, who may see and change them, and the audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-shipping.mjs
// Expects no shipping settings yet, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? API;
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "Staff-Demo-123!";

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)?.slice(0, 600)}` : ""}`);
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
    return { status: r.status, json, text };
  };
}

const owner = await signIn(OWNER.email, OWNER.password);
const manager = await signIn("manager@example.com", STAFF_PASSWORD);
const support = await signIn("support@example.com", STAFF_PASSWORD);
const editor = await signIn("catalog@example.com", STAFF_PASSWORD);
let r;

// The amounts below assume a currency with 2 decimals.
const store = (await owner("GET", "/store-settings")).json;
if (store.currency !== "USD") await owner("PUT", "/store-settings", { ...store, updatedAt: undefined, currency: "USD" });

// --- Nothing saved yet ---
r = await owner("GET", "/shipping");
ok(r.status === 200 && r.json.rates.length === 0 && r.json.carriers.length === 0 && r.json.updatedAt === null && r.json.currency === "USD", "At first there are no rates and no carriers", r);

// --- Saving ---
const body = {
  rates: [
    { name: " Standard (3–5 days) ", price: "5", freeOver: "50" },
    { name: "Express", price: "12.5", freeOver: "" },
    { name: "Same day", price: "", freeOver: null },
  ],
  carriers: [" UPS ", "FedEx"],
  updatedAt: null,
};
r = await owner("PUT", "/shipping", body);
let saved = r.json;
ok(r.status === 200 && saved.changed.join() === "rates,carriers" && saved.updatedAt, "The owner can save rates and carriers", r);
ok(saved.rates.map((x) => x.name).join("|") === "Standard (3–5 days)|Express|Same day", "Names are trimmed and the order is kept", saved.rates);
ok(saved.rates[0].price === "5.00" && saved.rates[0].freeOver === "50.00" && saved.rates[1].price === "12.50" && saved.rates[1].freeOver === null && saved.rates[2].price === "0.00", "Amounts are written with the currency's decimals; empty means free or never free", saved.rates);
ok(saved.carriers.join("|") === "UPS|FedEx", "Carriers are trimmed and kept in order", saved.carriers);

r = await owner("PUT", "/shipping", { rates: body.rates, carriers: body.carriers, updatedAt: saved.updatedAt });
ok(r.status === 200 && r.json.changed.length === 0 && r.json.updatedAt === saved.updatedAt, "Saving the same again changes nothing", r);

// Reordering is a change.
r = await owner("PUT", "/shipping", { rates: [body.rates[1], body.rates[0], body.rates[2]], carriers: body.carriers, updatedAt: saved.updatedAt });
ok(r.status === 200 && r.json.changed.join() === "rates" && r.json.rates[0].name === "Express", "Moving a rate up is saved", r);
saved = r.json;

// --- Someone else saved in between ---
r = await owner("PUT", "/shipping", { rates: [], carriers: [], updatedAt: null });
ok(r.status === 409 && r.json.code === "SHIPPING_CHANGED", "Saving over someone else's newer change is refused", r);
ok((await owner("GET", "/shipping")).json.rates.length === 3, "and nothing is lost");

// --- Validation ---
const refused = async (patch, label, pattern) => {
  const x = await owner("PUT", "/shipping", { rates: saved.rates.map(({ name, price, freeOver }) => ({ name, price, freeOver })), carriers: saved.carriers, updatedAt: saved.updatedAt, ...patch });
  ok(x.status === 400 && (!pattern || pattern.test(x.json?.message)), label, x.json);
};
await refused({ rates: [{ name: "  ", price: "1" }] }, "A rate needs a name", /rates\.0\.name: Enter a name/);
await refused({ rates: [{ name: "A", price: "1.234" }] }, "Prices have at most the currency's decimals", /rates\.0\.price: .*2 decimals/);
await refused({ rates: [{ name: "A", price: "-1" }] }, "Prices can't be negative", /rates\.0\.price/);
await refused({ rates: [{ name: "A", price: "1", freeOver: "lots" }] }, "The free-from amount must be a number", /rates\.0\.freeOver/);
await refused({ rates: [{ name: "Express", price: "1" }, { name: "EXPRESS", price: "2" }] }, "Two rates can't share a name", /two rates called EXPRESS/);
await refused({ rates: Array.from({ length: 21 }, (_, i) => ({ name: `R${i}`, price: "1" })) }, "There can be up to 20 rates", /up to 20/);
await refused({ carriers: ["UPS", "ups"] }, "A carrier can't be listed twice", /in the list twice/);
await refused({ carriers: [""] }, "A carrier needs a name");
await refused({ carriers: ["x".repeat(61)] }, "Carrier names have at most 60 characters");
await refused({ extra: true }, "Unknown fields are refused");
await refused({ updatedAt: "yesterday" }, "The version must be a date");

// --- Who may see and change them ---
for (const [who, as] of [["store manager", manager], ["support agent", support], ["catalog editor", editor]]) {
  ok((await as("GET", "/shipping")).status === 403 && (await as("PUT", "/shipping", { rates: [], carriers: [], updatedAt: saved.updatedAt })).status === 403, `A ${who} can't open or change the shipping settings`);
}
r = await support("GET", "/shipping/options");
ok(r.status === 200 && r.json.rates.length === 3 && r.json.rates[0].name === "Express" && r.json.carriers.join() === "UPS,FedEx" && !("updatedAt" in r.json), "Someone who handles orders gets the rates and carriers to choose from", r);
ok((await editor("GET", "/shipping/options")).status === 403, "Someone who can't see orders doesn't get them");

// --- Orders are unaffected: the rate only fills in the form ---
const mug = (await owner("POST", "/catalog/products", { title: "Shipping test mug", status: "live", options: [], variants: [{ sku: `SHIP-${Date.now()}`, optionValues: [], price: "20", stock: 10 }] })).json;
const address = { line1: "1 Main St", line2: "", city: "Austin", region: "TX", postalCode: "78701", country: "US" };
r = await owner("POST", "/orders", { name: "Ana", email: "ana.shipping@example.com", phone: "", shippingAddress: address, shippingMethod: "Express", items: [{ variantId: mug.variants[0].id, quantity: 1, unitPrice: "20.00" }], shippingCost: "12.50", discount: "0" });
const order = r.json;
ok(r.status === 201 && order.shippingMethod === "Express" && order.shippingCost === "12.50", "An order takes the rate's method and cost", r);
await owner("PUT", "/shipping", { rates: [{ name: "Express", price: "99", freeOver: null }], carriers: [], updatedAt: saved.updatedAt });
r = await owner("GET", `/orders/${order.id}`);
ok(r.json?.shippingCost === "12.50", "Changing a rate later doesn't change orders already placed", r.json?.shippingCost);
await owner("POST", `/orders/${order.id}/cancelled`, { updatedAt: r.json.updatedAt });

// --- Audit log ---
r = await owner("GET", "/audit-logs?action=SHIPPING_SETTINGS_CHANGED");
const entries = r.json?.items ?? [];
ok(entries.length === 3, "Each save that changed something is in the audit log", entries.length);
const first = entries.at(-1)?.metadata?.changed;
ok(first?.rates?.[1]?.[0] === "Standard (3–5 days): 5.00, free from 50.00" && first?.carriers?.[1]?.join() === "UPS,FedEx", "It shows the rates and carriers as they became", first);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll shipping checks passed.");
process.exit(failures ? 1 : 0);
