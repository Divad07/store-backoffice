// End-to-end check of affiliates: codes on orders, commission, approval, refunds, payouts, emails, permissions, erasure, audit log.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 node scripts/e2e-affiliates.mjs
// Plays the part of Resend on port 4599 and needs the same API settings as e2e-emails.mjs (see README). DATABASE_URL is the API's own
// database, to move delivery dates back. Expects no orders, products or affiliates. Use a throwaway database.
import { createServer } from "node:http";
import pg from "pg";

const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? API;
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "Staff-Demo-123!";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)?.slice(0, 800)}` : ""}`);
  if (!cond) failures++;
};

const outbox = [];
createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    outbox.push(JSON.parse(body));
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ id: `re_${outbox.length}` }));
  });
}).listen(4599);
const mailTo = async (to, subject) => {
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const found = outbox.find((m) => m.to === to && m.subject.includes(subject));
    if (found) return found;
  }
  return null;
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
const A = "/marketing/affiliates";
let r;

const mug = (await owner("POST", "/catalog/products", { title: "Mug", status: "live", options: [], variants: [{ sku: "MUG", optionValues: [], price: "50", stock: 500 }] })).json;
const order = (extra = {}) => support("POST", "/orders", {
  name: "Buyer Bea", email: "bea@example.com", shippingAddress: { line1: "1 Street", city: "Manila", country: "PH" },
  items: [{ variantId: mug.variants[0].id, quantity: 2, unitPrice: "50" }], shippingCost: "10", discount: "0", ...extra,
});
const step = async (o, name, body = {}) => (await support("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body })).json;
const daysAgo = (o, days) => db.query(`UPDATE "order" SET "deliveredAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => $2) WHERE id = $1`, [o.id, days]);
const get = async (id) => (await marketer("GET", `${A}/${id}`)).json;
const balance = async (id) => (await get(id)).balances[0];
const saleOf = async (id, o) => (await get(id)).sales.find((s) => s.orderId === o.id);

// --- Adding one ---
for (const key of ["affiliate_welcome", "affiliate_sale", "affiliate_payout"]) {
  ok((await marketer("PUT", `/marketing/templates/${key}/enabled`, { enabled: true })).json?.enabled, `${key} can be switched on`);
  r = await marketer("GET", `/marketing/templates/${key}`);
  const p = (await marketer("POST", `/marketing/templates/${key}/preview`, r.json.original)).json;
  ok(p?.problems.length === 0 && p.html.includes("Maria Santos") && !/\{\{/.test(p.html), `${key} has a working original text`, p);
}
const input = { name: "Maria <b>Santos</b>", email: "Maria@Example.com", code: "maria10", commissionRate: "10", discountRate: "5" };
r = await marketer("POST", A, input);
const maria = r.json;
ok(r.status === 201 && maria.code === "MARIA10" && maria.email === "maria@example.com" && maria.active, "An affiliate can be added; the code becomes upper case", r);
let mail = await mailTo("maria@example.com", "Welcome");
ok(mail?.html.includes("MARIA10") && mail.html.includes("10%") && mail.html.includes("5% off") && mail.html.includes("Maria &lt;b&gt;"), "They get a welcome email", mail);
ok((await marketer("POST", A, { ...input, email: "other@example.com" })).json?.code === "CODE_TAKEN", "A code belongs to one affiliate");
ok((await marketer("POST", A, { ...input, code: "OTHER" })).json?.code === "EMAIL_TAKEN", "And so does an email address");
for (const bad of [{ code: "A B" }, { code: "AB" }, { commissionRate: "0" }, { commissionRate: "101" }, { commissionRate: "1.234" }, { discountRate: "-1" }, { email: "nope" }, { name: " " }]) {
  ok((await marketer("POST", A, { ...input, email: "new@example.com", code: "NEWCODE", ...bad })).status === 400, `Refused: ${JSON.stringify(bad)}`);
}

// --- On an order ---
r = await support("GET", "/orders/affiliate-code?code=%20maria10");
ok(r.json?.discountRate === "5" && r.json.name === input.name && !("email" in r.json), "Staff taking orders can look up a code", r);
ok((await support("GET", "/orders/affiliate-code?code=NOPE")).status === 404, "An unknown code is refused");
const affiliate = { code: "MARIA10", discountRate: "5" };
r = await order({ affiliate, discount: "3" });
let o = r.json;
ok(o?.discount === "8.00" && o.total === "102.00" && o.affiliate?.code === "MARIA10", "The code's discount comes on top of the one staff gave", r);
let sale = await saleOf(maria.id, o);
ok(sale?.base === "92.00" && sale.commission === "9.20" && sale.status === "pending", "Commission is on the products after discount, without shipping", sale);
mail = await mailTo("maria@example.com", "You made a sale");
ok(mail?.html.includes("$9.20") && mail.html.includes(`#${o.number}`) && !/Bea|bea@/.test(mail.html), "The sale email has the commission, and not who bought", mail);
ok((await order({ affiliate: { ...affiliate, discountRate: "20" } })).json?.code === "CODE_CHANGED", "Another discount than on the screen is refused");
ok((await order({ affiliate: { ...affiliate, code: "NOPE" } })).json?.code === "CODE_NOT_FOUND", "An order with an unknown code is refused");
ok((await order()).json?.affiliate === null, "An order without a code has no affiliate");
r = (await order({ affiliate, discount: "100", shippingCost: "10" })).json;
ok(r.total === "5.00" && (await saleOf(maria.id, r)).commission === "0.00", "A discount over the products' price never makes the commission negative", r);

// --- Pending until paid, delivered and 14 days later ---
o = await step(o, "shipped");
o = await step(o, "delivered");
await daysAgo(o, 15);
ok((await balance(maria.id)).due === "0.00", "Not due while the order isn't paid");
o = await step(o, "paid");
await daysAgo(o, 13);
ok((await balance(maria.id)).pending === "9.20" && (await balance(maria.id)).due === "0.00", "Not due within 14 days of delivery");
await daysAgo(o, 15);
let b = await balance(maria.id);
ok(b.due === "9.20" && b.pending === "0.00" && b.revenue === "102.00" && b.orders === 2, "Due after 14 days", b);

// --- Refunds, cancelling, returning ---
o = await step(o, "refunds", { amount: "51" });
ok((await balance(maria.id)).due === "4.60" && (await balance(maria.id)).revenue === "51.00", "Refunding half halves the commission", await balance(maria.id));
let cancelled = (await order({ affiliate })).json;
ok((await balance(maria.id)).pending === "9.50", "A new order adds pending commission");
cancelled = await step(cancelled, "cancelled");
ok((await balance(maria.id)).pending === "0.00" && (await saleOf(maria.id, cancelled)).status === "none", "Cancelling removes it");

// --- Payouts ---
const pay = (amount, extra = {}) => marketer("POST", `${A}/${maria.id}/payouts`, { currency: "USD", amount, method: "Bank transfer", ...extra });
ok((await marketer("DELETE", `${A}/${maria.id}`)).json?.code === "COMMISSION_OPEN", "An affiliate who is owed money can't be deleted");
ok((await pay("9.20")).json?.code === "BALANCE_CHANGED", "Another amount than what is due is refused");
const twice = await Promise.all([pay("4.60"), pay("4.60")]);
ok(twice.map((x) => x.status).sort().join() === "201,409", "Pressing the button twice records one payout", twice.map((x) => x.json?.code));
let m = await get(maria.id);
ok(m.payouts.length === 1 && m.payouts[0].amount === "4.60" && m.payouts[0].by && m.balances[0].due === "0.00" && m.balances[0].paid === "4.60" && m.sales.find((s) => s.orderId === o.id).status === "paid", "The payout is recorded and nothing is due", m);
mail = await mailTo("maria@example.com", "We paid your commission");
ok(mail?.html.includes("$4.60") && mail.html.includes("Bank transfer"), "They get an email about it", mail);
ok((await pay("0")).json?.code === "NOTHING_DUE", "Nothing due, nothing to pay");

o = await step(o, "refunds", { amount: "51" });
b = await balance(maria.id);
ok(b.due === "-4.60" && (await saleOf(maria.id, o)).status === "to_deduct", "A refund after the payout is owed back", b);
let next = (await order({ affiliate })).json;
for (const s of ["paid", "shipped", "delivered"]) next = await step(next, s);
await daysAgo(next, 20);
ok((await balance(maria.id)).due === "4.90", "And comes off the next payout", await balance(maria.id));
ok((await pay("4.90")).status === 201 && (await balance(maria.id)).due === "0.00" && (await balance(maria.id)).paid === "9.50", "Which settles both");
next = await step(next, "returned", { restock: true });
ok((await balance(maria.id)).due === "-9.50", "Returning removes the commission, also after a payout", await balance(maria.id));

// --- Changing ---
m = await get(maria.id);
r = await marketer("PUT", `${A}/${maria.id}`, { ...input, commissionRate: "20", active: false, updatedAt: m.updatedAt });
ok(r.json?.commissionRate === "20" && !r.json.active && r.json.sales.every((s) => s.rate === "10"), "A new commission leaves earlier sales alone", r);
ok((await marketer("PUT", `${A}/${maria.id}`, { ...input, updatedAt: m.updatedAt })).json?.code === "AFFILIATE_CHANGED", "A save over someone else's changes is refused");
ok((await support("GET", "/orders/affiliate-code?code=MARIA10")).status === 404 && (await order({ affiliate })).status === 409, "A paused affiliate's code doesn't work");

// --- List and numbers ---
const ben = (await marketer("POST", A, { name: "Ben", email: "ben@example.com", code: "BEN", commissionRate: "12.5", discountRate: "" })).json;
ok(ben.discountRate === "0" && (await order({ affiliate: { code: "BEN", discountRate: "0" } })).json?.discount === "0.00", "A code without a discount works");
r = await marketer("GET", A);
ok(r.json?.total === 2 && r.json.items.some((x) => x.id === ben.id && x.pending === "12.50" && x.orders === 1), "The list has their numbers", r);
for (const sort of ["name", "orders", "revenue", "due", "newest"]) for (const dir of ["asc", "desc"]) {
  const two = (await marketer("GET", `${A}?sort=${sort}&dir=${dir}&pageSize=1`)).json;
  if (two?.items.length !== 1 || two.pages !== 2) ok(false, `Sort by ${sort} ${dir}`, two);
}
ok((await marketer("GET", `${A}?sort=due&dir=asc`)).json.items[0].id === maria.id, "It can be sorted by what is due");
ok((await marketer("GET", `${A}?q=ben`)).json?.total === 1 && (await marketer("GET", `${A}?q=%25`)).json?.total === 0 && (await marketer("GET", `${A}?status=paused`)).json?.items[0]?.id === maria.id, "It can be searched and filtered");
r = await marketer("GET", `${A}/stats`);
ok(r.json?.paid === "9.50" && r.json.due === "0.00" && r.json.pending === "12.50", "The totals add up", r);

// --- Who may do what ---
ok((await support("GET", A)).status === 403 && (await support("GET", `${A}/${ben.id}`)).status === 403 && (await support("POST", `${A}/${ben.id}/payouts`, {})).status === 403, "Marketing access is needed");
ok((await marketer("GET", "/orders/affiliate-code?code=BEN")).status === 403, "Looking up a code needs access to orders");
r = await marketer("GET", "/marketing/emails?q=maria@");
ok(r.json?.total >= 4 && r.json.items.every((e) => e.toEmail === "maria@example.com" && e.affiliateId === maria.id), "The email log shows affiliates' addresses to marketers", r);
ok((await marketer("GET", `/marketing/emails/${r.json.items[0].id}`)).json?.html?.includes("Maria"), "And the content");
ok((await support("GET", `/orders/${o.id}/emails`)).json?.length === 0, "The order page doesn't list emails to the affiliate");

// --- Customer data ---
const bea = (await owner("POST", "/customers", { name: "Bea", email: "bea@example.com" })).json;
r = await owner("GET", `/customers/${bea.id}/export`);
ok(r.status === 200 && r.text.includes("Mug") && !/MARIA10|maria@/.test(r.text), "A customer's data export leaves the affiliate out", r.status);

// --- Erasing ---
ok((await marketer("DELETE", `${A}/${maria.id}`)).status === 204 && (await marketer("GET", `${A}/${maria.id}`)).status === 404, "An affiliate with nothing to come can be deleted");
const left = await db.query("SELECT (SELECT string_agg(a::text, '') FROM affiliate a WHERE id = $1) || COALESCE((SELECT string_agg(e::text, '') FROM email_message e WHERE \"affiliateId\" = $1), '') AS all", [maria.id]);
ok(!/maria|santos/i.test(left.rows[0].all), "Nothing about who they were is left", left.rows[0].all);
ok((await marketer("GET", `${A}/stats`)).json?.paid === "9.50", "The totals keep their payouts");
r = (await support("GET", `/orders/${o.id}`)).json;
ok(r.affiliate && r.affiliate.code === null, "Their orders stay", r.affiliate);
ok((await marketer("POST", A, input)).status === 201, "Their code and address can be used again");
for (const action of ["AFFILIATE_CREATED", "AFFILIATE_UPDATED", "AFFILIATE_PAID", "AFFILIATE_DELETED"]) {
  const log = await db.query("SELECT string_agg(metadata::text, ' ') AS text, COUNT(*)::int AS n FROM audit_log WHERE action = $1", [action]);
  ok(log.rows[0].n > 0 && !/maria|santos/i.test(log.rows[0].text ?? ""), `${action} is in the audit log, without who it was`, log.rows[0]);
}

console.log(failures ? `\n${failures} FAILED` : "\nAll passed");
process.exit(failures ? 1 : 0);
