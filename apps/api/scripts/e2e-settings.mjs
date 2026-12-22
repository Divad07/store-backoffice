// End-to-end check of the settings pages: Payments, Checkout, Policies, Domains, Languages and Billing, and where each shows up.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 node scripts/e2e-settings.mjs
// Expects a fresh database (the payment methods as the migration left them, no pages or orders), REQUIRE_2FA=false, SEED_STAFF=true,
// MAIL_DRIVER=console and no GEMINI_API_KEY (see README). DATABASE_URL is the API's own, to read the emails it queued.
// Use a throwaway database.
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
const support = await signIn("support@example.com", STAFF_PASSWORD);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
let r;

const settings = async () => { const { updatedAt: _, ...s } = (await owner("GET", "/store-settings")).json; return s; };
const saveSettings = (patch) => settings().then((s) => owner("PUT", "/store-settings", { ...s, ...patch }));

// --- The new settings start as the store behaved before ---
let s = await settings();
ok(s.locale === "en-US" && s.requireEmail === false && s.requirePhone === false && s.defaultChannel === "ONLINE_STORE" && s.websiteUrl === null && s.invoiceNote === null && s.refundPolicyId === null,
  "The new settings start as the store behaved before", s);
ok(!("policies" in s) && !("paymentMethods" in s), "Store settings only hold what can be saved back", Object.keys(s));
r = await owner("PUT", "/store-settings", s);
ok(r.status === 200 && r.json.changed.length === 0, "Saving them back unchanged changes nothing", r.json);

// --- Domains ---
r = await saveSettings({ currency: "USD", websiteUrl: "  Shop.Example.com/  " });
ok(r.status === 200 && r.json.settings.websiteUrl === "https://shop.example.com", "A website without https:// or with a slash at the end is tidied", r.json?.settings?.websiteUrl);
r = await saveSettings({ websiteUrl: "https://example.com/store/" });
ok(r.json.settings.websiteUrl === "https://example.com/store", "A path is kept", r.json.settings.websiteUrl);
for (const [bad, label] of [["ftp://example.com", "another scheme"], ["https://example.com/?ref=1", "a query"], ["https://example.com/#top", "a #part"], ["localhost:3000x", "nonsense"], ["javascript:alert(1)", "a script"], ["https://user:pw@example.com", "a password"]]) {
  r = await saveSettings({ websiteUrl: bad });
  ok(r.status === 400, `A website with ${label} is refused`, r.json);
}
await saveSettings({ websiteUrl: "https://shop.example.com" });

// --- Languages ---
r = await saveSettings({ locale: "xx-XX" });
ok(r.status === 400, "An unknown format is refused", r.json);
r = await saveSettings({ locale: "de-DE" });
ok(r.status === 200 && r.json.settings.locale === "de-DE" && r.json.changed.join() === "locale", "The format for customers can be changed", r.json);

// --- Checkout ---
r = await saveSettings({ defaultChannel: "nope" });
ok(r.status === 400, "An unknown channel is refused", r.json);
r = await saveSettings({ requireEmail: "yes" });
ok(r.status === 400, "A switch must be on or off", r.json);
r = await saveSettings({ requirePhone: true, defaultChannel: "instagram", invoiceNote: "  Returns within 30 days.\nWrite to us first.  " });
ok(r.status === 200 && r.json.settings.requirePhone === true && r.json.settings.defaultChannel === "INSTAGRAM" && r.json.settings.invoiceNote === "Returns within 30 days.\nWrite to us first.", "Checkout settings are saved", r.json?.settings);

r = await support("GET", "/store-settings/order-options");
ok(r.status === 200 && r.json.defaultChannel === "instagram" && r.json.requirePhone === true && r.json.requireEmail === false && r.json.paymentMethods.join() === "Cash,Cash on delivery,Bank transfer,Card",
  "Whoever takes orders learns the rules, and the payment methods the store started with", r.json);

const product = (await owner("POST", "/catalog/products", { title: "Mug", status: "live", options: [], variants: [{ sku: "MUG", optionValues: [], price: "1234.50", stock: 50 }] })).json;
const order = (more) => ({ name: "Ana Reyes", email: "ana@example.com", phone: "", shippingAddress: null, items: [{ variantId: product.variants[0].id, quantity: 1, unitPrice: "1234.50" }], shippingCost: "0", discount: "0", ...more });
r = await owner("POST", "/orders", order());
ok(r.status === 400 && r.json.issues?.[0]?.path?.join() === "phone", "An order without the phone number the store asks for is refused", r.json);
r = await owner("POST", "/orders", order({ phone: "+63 917 555 0100" }));
const placed = r.json;
ok(r.status === 201 && placed.channel === "instagram", "A new order starts on the store's default channel", [r.status, placed?.channel]);
r = await owner("POST", "/orders", order({ phone: "+63 917 555 0101", channel: "phone" }));
ok(r.json.channel === "phone", "Staff can still choose another channel", r.json.channel);
r = await owner("PUT", `/orders/${placed.id}/contact`, { updatedAt: placed.updatedAt, name: "Ana Reyes", email: "ana@example.com", phone: "" });
ok(r.status === 400 && r.json.issues?.[0]?.path?.join() === "phone", "The phone number can't be taken off an order either", r.json);
await saveSettings({ requirePhone: false, requireEmail: true });
r = await owner("POST", "/orders", order({ email: "", phone: "+63 917 555 0102" }));
ok(r.status === 400 && r.json.issues?.[0]?.path?.join() === "email", "Nor an order without the email address it asks for", r.json);

// --- Payments ---
r = await owner("GET", "/payments");
const pay = r.json;
ok(r.status === 200 && pay.updatedAt === null && pay.methods.map((m) => m.name).join() === "Cash,Cash on delivery,Bank transfer,Card", "The payment methods start as the four the order screen suggested", pay);
r = await owner("PUT", "/payments", { methods: [{ name: "Cash" }, { name: "cash " }], updatedAt: null });
ok(r.status === 400 && /twice/.test(r.json.message), "A method can't be in the list twice", r.json);
r = await owner("PUT", "/payments", { methods: [{ name: "" }], updatedAt: null });
ok(r.status === 400, "A method needs a name", r.json);
r = await owner("PUT", "/payments", { methods: Array.from({ length: 21 }, (_, i) => ({ name: `M${i}` })), updatedAt: null });
ok(r.status === 400, "There can be up to 20 methods", r.json);
const methods = [
  { name: "Bank transfer", instructions: "  BPI Savings\r\nAccount 1234-5678   \nAna's Shop Inc.  " },
  { name: "GCash", instructions: "0917 555 0100" },
  { name: "Cash on delivery", instructions: "" },
];
r = await owner("PUT", "/payments", { methods, updatedAt: null });
const saved = r.json;
ok(r.status === 200 && saved.changed.join() === "methods" && saved.methods.map((m) => [m.name, m.instructions].join("=")).join("|") === "Bank transfer=BPI Savings\nAccount 1234-5678\nAna's Shop Inc.|GCash=0917 555 0100|Cash on delivery=",
  "Methods are saved in order, instructions tidied but their lines kept", saved);
r = await owner("PUT", "/payments", { methods, updatedAt: null });
ok(r.status === 409 && r.json.code === "PAYMENTS_CHANGED", "A save over someone else's newer one is refused", r.json);
r = await owner("PUT", "/payments", { methods, updatedAt: saved.updatedAt });
ok(r.status === 200 && r.json.changed.length === 0, "Saving the same methods changes nothing", r.json);
r = await support("GET", "/store-settings/order-options");
ok(r.json.paymentMethods.join() === "Bank transfer,GCash,Cash on delivery", "The payment dialog offers the new methods at once", r.json.paymentMethods);
const logged = await db.query(`SELECT metadata FROM audit_log WHERE action = 'PAYMENT_SETTINGS_CHANGED' ORDER BY "createdAt" DESC LIMIT 1`);
ok(logged.rows[0]?.metadata?.changed?.methods?.[1]?.[0] === "Bank transfer: BPI Savings / Account 1234-5678 / Ana's Shop Inc.", "The audit log has the methods before and after", logged.rows[0]);

// --- Policies ---
r = await owner("POST", "/content/pages", { title: "Refunds", slug: "refunds", body: "<p>Within 30 days.</p>", status: "draft" });
const refunds = r.json;
r = await owner("POST", "/content/pages", { title: "Privacy", slug: "privacy", body: "<p>We keep little.</p>", status: "live" });
const privacy = r.json;
r = await saveSettings({ refundPolicyId: "nope" });
ok(r.status === 400 && r.json.code === "PAGE_NOT_FOUND", "A page that doesn't exist can't be a policy", r.json);
r = await saveSettings({ refundPolicyId: refunds.id, privacyPolicyId: privacy.id });
ok(r.status === 200 && r.json.changed.sort().join() === "privacyPolicyId,refundPolicyId", "Pages are chosen as policies", r.json);
r = await owner("GET", "/store-settings/policies");
const pol = r.json;
ok(r.status === 200 && pol.pages.length === 2 && pol.policies.map((p) => [p.kind, p.live, p.url].join()).join("|") === "refund,false,|privacy,true,https://shop.example.com/pages/privacy",
  "Only a live policy has an address on the website", pol.policies);

// --- What customers get: an email ---
r = await owner("PUT", "/marketing/templates/order_placed/enabled", { enabled: true });
ok(r.status === 200, "The order confirmation is switched on", r.json);
r = await owner("POST", "/orders", order({ phone: "", channel: "online_store" }));
const emailed = r.json;
const mail = (await db.query(`SELECT subject, html FROM email_message WHERE "orderId" = $1 AND kind = 'order_placed'`, [emailed.id])).rows[0];
ok(mail !== undefined, "Placing the order queued its confirmation", emailed);
ok(mail?.html.includes("1.234,50") && mail.html.includes("$"), "Money is written the way the store's format writes it", mail?.html.match(/[\d.,]+\s*\$|\$\s*[\d.,]+/g));
const month = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" }).format(new Date());
ok(mail?.html.includes(month), "So is the date", month);
ok(mail?.html.includes("How to pay") && /BPI Savings<br\s*\/?>Account 1234-5678/.test(mail.html) && mail.html.includes("GCash") && !mail.html.includes("<strong>Cash on delivery</strong>"),
  "An unpaid order says how to pay, for the methods with instructions", mail?.html.slice(mail.html.indexOf("How to pay") - 50, mail.html.indexOf("How to pay") + 400));
ok(mail?.html.includes('href="https://shop.example.com/pages/privacy"') && !mail.html.includes("pages/refunds"), "The layout links to the live policies only", mail?.html.match(/href="[^"]*"/g));
ok(mail?.html.includes('href="https://shop.example.com"'), "And to the store's website", mail?.html.match(/href="[^"]*"/g));

// A page change shows in the next email straight away, not after the settings are read again.
r = await owner("PUT", `/content/pages/${refunds.id}`, { title: "Refunds", slug: "returns", body: "<p>Within 30 days.</p>", status: "live", updatedAt: refunds.updatedAt });
ok(r.status === 200, "The refund policy goes live, at another address", r.json);
r = await owner("POST", "/orders", order({ phone: "", channel: "online_store" }));
const second = (await db.query(`SELECT html FROM email_message WHERE "orderId" = $1`, [r.json.id])).rows[0];
ok(second?.html.includes('href="https://shop.example.com/pages/returns"') && second.html.includes("Refund policy"), "The next email links to it at once", second?.html.match(/href="[^"]*"/g));

// --- Paid orders don't ask to be paid ---
const { editedAt } = (await owner("GET", "/marketing/templates/order_paid")).json;
r = await owner("POST", "/marketing/templates/order_paid/publish", { editedAt, subject: "Paid #{{order_number}}", html: "<p>Paid {{total}} by {{payment_method}}.</p>{{#payment_instructions}}<p>STILL-TO-PAY</p>{{/payment_instructions}}" });
ok(r.status === 200 && (await owner("PUT", "/marketing/templates/order_paid/enabled", { enabled: true })).status === 200, "A payment email that would show how to pay is published and switched on", r.json);
r = await owner("POST", `/orders/${emailed.id}/paid`, { updatedAt: (await owner("GET", `/orders/${emailed.id}`)).json.updatedAt, method: "GCash" });
ok(r.status < 300, "The order is paid by GCash", r.json);
const paidMail = (await db.query(`SELECT html FROM email_message WHERE "orderId" = $1 AND kind = 'order_paid'`, [emailed.id])).rows[0];
ok(paidMail?.html.includes("by GCash") && !paidMail.html.includes("STILL-TO-PAY"), "Once paid, an email no longer says how to pay", paidMail?.html.slice(0, 300));
r = await owner("POST", "/marketing/templates/order_placed/preview", { subject: "{{store_url}}", html: "<p>{{payment_instructions}}</p><p>{{policy_links}}</p><p>{{refund_policy_url}} {{terms_url}}</p>" });
ok(r.status === 200 && r.json.problems.length === 0 && r.json.subject === "https://shop.example.com" && r.json.html.includes("BPI Savings") && r.json.html.includes("pages/returns"), "Templates can use the new fields, and a preview fills them in", r.json);
r = await owner("POST", "/marketing/templates/order_placed/preview", { subject: "{{policy_links}}", html: "<p>Hi</p>" });
ok(r.json.problems.some((p) => p.includes("can't be used in the subject")), "Links, being HTML, can't go in a subject", r.json.problems);

// --- What customers get: printed papers ---
r = await support("GET", `/orders/invoices?ids=${placed.id}`);
const printed = r.json?.store;
ok(r.status === 200 && printed.locale === "de-DE" && printed.note === "Returns within 30 days.\nWrite to us first." && printed.websiteUrl === "https://shop.example.com", "Invoices know the format, the note and the website", printed);
ok(printed.paymentInstructions.map((m) => m.name).join() === "Bank transfer,GCash" && printed.policies.map((p) => p.url).join() === "https://shop.example.com/pages/returns,https://shop.example.com/pages/privacy",
  "And how to pay, and the live policies in order", printed);

// Deleting a page that is a policy leaves no policy behind.
r = await owner("DELETE", `/content/pages/${privacy.id}`);
ok(r.status === 204 && (await settings()).privacyPolicyId === null, "A deleted page stops being a policy", r.status);
r = await support("GET", `/orders/invoices?ids=${placed.id}`);
ok(r.json.store.policies.length === 1, "And is no longer printed", r.json.store.policies);

// --- Billing ---
r = await owner("GET", "/services");
const services = r.json;
ok(r.status === 200 && services.email.provider === "console" && services.email.ready === true && services.ai.ready === false && services.sms.provider === "console" && typeof services.email.waiting === "number",
  "Billing says which services are set up", services);
ok(!JSON.stringify(services).match(/re_[A-Za-z0-9]|whsec_|AIza/), "Without showing any key", services);
r = await owner("POST", "/services/email/test");
ok(r.status === 201 && r.json.ok === true && r.json.to === OWNER.email && r.json.provider === "console", "A test email goes to the person asking", r.json);
r = await owner("POST", "/services/email/test");
ok(r.status === 429 && r.json.code === "TEST_TOO_SOON", "Only once in a while", r.json);
r = await owner("POST", "/services/ai/test");
ok(r.status === 201 && r.json.ok === false && /GEMINI_API_KEY/.test(r.json.message), "Trying the AI without a key says so", r.json);

// --- Who may change them ---
for (const [method, path] of [["GET", "/payments"], ["PUT", "/payments"], ["GET", "/services"], ["POST", "/services/email/test"], ["GET", "/store-settings/policies"]]) {
  ok((await marketer(method, path, method === "PUT" ? { methods: [], updatedAt: null } : undefined)).status === 403, `${method} ${path} is for Settings only`);
}
ok((await marketer("GET", "/store-settings/order-options")).status === 403, "Order options are for those who see orders");

// Back to how the store was, for the next run of other tests.
await saveSettings({ locale: "en-US", requireEmail: false, defaultChannel: "online_store", invoiceNote: null, refundPolicyId: null, websiteUrl: null });

await db.end();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
