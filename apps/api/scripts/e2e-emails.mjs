// End-to-end check of order emails: templates, sending, retries, webhooks, log, statistics, images, permissions, GDPR, audit log.
// Usage: API_URL=http://localhost:4000 node scripts/e2e-emails.mjs
// Plays the part of Resend on port 4599. Expects no orders, products or published or added templates, and an API started with
// REQUIRE_2FA=false SEED_STAFF=true MAIL_DRIVER=resend RESEND_API_KEY=test RESEND_API_URL=http://localhost:4599
// RESEND_WEBHOOK_SECRET=whsec_dGVzdC1zZWNyZXQtdGVzdC1zZWNyZXQ= (see README). Use a throwaway database.
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? API;
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "Staff-Demo-123!";
const SECRET = process.env.RESEND_WEBHOOK_SECRET ?? "whsec_dGVzdC1zZWNyZXQtdGVzdC1zZWNyZXQ=";

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)?.slice(0, 800)}` : ""}`);
  if (!cond) failures++;
};

// --- A stand-in for Resend ---
const outbox = [];
let answer = null; // { status, message } = refuse
createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const reply = (status, json) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(json));
    if (answer) return reply(answer.status, { message: answer.message });
    const mail = { ...JSON.parse(body), key: req.headers["idempotency-key"], id: `re_${outbox.length + 1}` };
    outbox.push(mail);
    reply(200, { id: mail.id });
  });
}).listen(4599);

const until = async (check, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const found = await check();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
};

async function signIn(email, password) {
  const res = await fetch(`${API}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`Sign-in failed for ${email}: ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return async (method, path, body, type) => {
    const headers = { Origin: ORIGIN, Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": type ?? "application/json" }) };
    const r = await fetch(`${API}/api${path}`, { method, headers, body: body === undefined ? undefined : type ? body : JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text };
  };
}

let sent = 0;
async function webhook(event, { secret = SECRET, at = Math.floor(Date.now() / 1000), body = JSON.stringify(event) } = {}) {
  const id = `msg_${++sent}`;
  const signature = createHmac("sha256", Buffer.from(secret.replace("whsec_", ""), "base64")).update(`${id}.${at}.${body}`).digest("base64");
  const r = await fetch(`${API}/api/webhooks/resend`, { method: "POST", headers: { "Content-Type": "application/json", "svix-id": id, "svix-timestamp": String(at), "svix-signature": `v1,bm90aGluZw== v1,${signature}` }, body });
  return r.status;
}
const event = (type, mail, data = {}) => ({ type: `email.${type}`, created_at: new Date().toISOString(), data: { email_id: mail.id, tags: { email_id: mail.key }, ...data } });

const owner = await signIn(OWNER.email, OWNER.password);
const support = await signIn("support@example.com", STAFF_PASSWORD);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
const editor = await signIn("catalog@example.com", STAFF_PASSWORD);
let r;

// --- Orders to email about ---
const tee = (await owner("POST", "/catalog/products", { title: "Tee <b>bold</b>", status: "live", options: [], variants: [{ sku: "TEE", optionValues: [], price: "20", stock: 100 }] })).json;
const address = { line1: "120 Congress Ave", city: "Austin", country: "US" };
const ana = (await owner("POST", "/customers", { name: "Ana {{total}} <i>Reyes</i>", email: "ana@example.com" })).json;
const place = async (extra = {}) =>
  (await support("POST", "/orders", { name: ana.name, email: "ana@example.com", shippingAddress: address, items: [{ variantId: tee.variants[0].id, quantity: 2, unitPrice: "20" }], shippingCost: "5", discount: "0", ...extra })).json;
const step = async (o, name, body = {}) => (await support("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body })).json;
const emailsOf = async (o) => (await support("GET", `/orders/${o.id}/emails`)).json;

// --- Off until switched on ---
r = await marketer("GET", "/marketing/templates");
ok(r.json?.length === 15 && r.json.every((t) => t.enabled === (t.key === "support_reply") && !t.hasDraft && !t.published), "Every email but support replies starts switched off, with its original text", r);
const quiet = await place();
ok(quiet.number && (await emailsOf(quiet)).length === 0, "Nothing is sent while an email is off");
for (const key of ["order_placed", "order_paid", "order_shipped", "order_delivered", "order_refunded", "order_cancelled"]) {
  r = await marketer("PUT", `/marketing/templates/${key}/enabled`, { enabled: true });
  ok(r.json?.enabled === true, `${key} can be switched on`, r);
}
ok((await marketer("PUT", "/marketing/templates/layout/enabled", { enabled: true })).status === 400, "The layout has no switch");

// --- Sending ---
let order = await place();
let mail = await until(() => outbox.find((m) => m.subject.includes(`#${order.number}`)));
ok(mail?.to === "ana@example.com" && mail.subject === `We received your order #${order.number}`, "Placing an order emails the customer", mail);
ok(/^".+" <.+@.+>$/.test(mail.from) && mail.tags?.[0]?.value === mail.key, "It comes from the store's name and carries our id", mail);
ok(mail.html.includes("Ana {{total}} &lt;i&gt;Reyes&lt;/i&gt;") && mail.html.includes("Tee &lt;b&gt;bold&lt;/b&gt; × 2"), "Names with code or fields in them stay plain text", mail.html);
ok(mail.html.startsWith("<!doctype html>") && mail.html.includes("$45.00") && mail.html.includes("120 Congress Ave") && !mail.html.includes("Discount"), "The totals and address are there, and the empty discount isn't", mail.html);
ok(mail.text.includes("Total $45.00") && mail.text.includes("Ana {{total}} <i>Reyes</i>") && !/<(td|p|table|style)/.test(mail.text), "It has a plain-text copy", mail.text);
const settled = async (o, i = 0) => until(async () => { const e = (await emailsOf(o))[i]; return e && e.status !== "queued" ? e : null; });
let email = await settled(order);
ok(email?.status === "sent" && email.sentAt, "The order shows it as sent", email);

ok((await place({ email: "", phone: "(737) 555-0000" })).number && outbox.length === 1, "No address, no email");
const refused = await support("POST", "/orders", { name: "X", email: "x@example.com", shippingAddress: null, items: [{ variantId: tee.variants[0].id, quantity: 999, unitPrice: "20" }] });
await new Promise((res) => setTimeout(res, 300));
ok(refused.status === 409 && outbox.length === 1, "A refused order sends nothing");

order = await step(order, "paid", { method: "Cash" });
order = await step(order, "shipped", { carrier: "UPS", trackingNumber: "T-77" });
order = await step(order, "delivered");
order = await step(order, "refunds", { amount: "10", reason: "Secret reason" });
await until(() => outbox.length === 5);
const subjects = outbox.map((m) => m.subject).join("|");
ok(/Payment received.*on its way.*delivered.*Refund/.test(subjects), "Paid, shipped, delivered and refunded each send one, in order", subjects);
ok(outbox[2].html.includes("T-77") && outbox[2].html.includes("UPS") && outbox[4].html.includes("$10.00") && !outbox[4].html.includes("Secret"), "They hold the tracking number and the amount, not internal reasons");
let pickup = await place({ shippingAddress: null });
pickup = await step(pickup, "delivered");
let dropped = await place();
dropped = await step(dropped, "cancelled");
await until(() => outbox.length === 8);
await new Promise((res) => setTimeout(res, 300));
ok(outbox.length === 8 && outbox.at(-1).subject.includes("cancelled"), "Cancelling sends one, picking up doesn't", outbox.map((m) => m.subject));
ok(new Set(outbox.map((m) => m.key)).size === 8, "Every email has its own key against sending twice");

// --- Webhooks ---
ok((await webhook(event("delivered", mail), { secret: "whsec_d3Jvbmc=" })) === 400, "A webhook with a wrong signature is refused");
ok((await webhook(event("delivered", mail), { at: Math.floor(Date.now() / 1000) - 3600 })) === 400, "An old webhook can't be played again");
ok((await fetch(`${API}/api/webhooks/resend`, { method: "POST", body: "{}" })).status === 400, "An unsigned webhook is refused");
ok((await webhook(null, { body: "not json" })) === 400 && (await webhook({ type: "contact.created", data: {} })) === 200 && (await webhook({ type: "email.delivered", data: { email_id: "re_unknown" } })) === 200, "Odd and unknown events don't break anything");
const first = async () => (await emailsOf(order)).at(-1);
ok((await webhook(event("opened", mail))) === 200 && (await first()).status === "opened", "An open is recorded", await first());
await webhook(event("delivered", mail));
email = await first();
ok(email.status === "opened" && email.deliveredAt, "A late delivery report doesn't undo the open", email);
await webhook(event("clicked", mail, { tags: [{ name: "email_id", value: mail.key }] }));
const clickedAt = (await first()).clickedAt;
await webhook({ ...event("clicked", mail), created_at: new Date(Date.now() + 5000).toISOString() });
ok((await first()).status === "clicked" && (await first()).clickedAt === clickedAt, "A repeated click keeps the first date");
await webhook(event("bounced", outbox[1], { tags: undefined, bounce: { message: "Mailbox full" } }));
email = (await emailsOf(order)).find((e) => e.kind === "order_paid");
ok(email.status === "bounced" && email.lastError === "Mailbox full", "A bounce is found by Resend's id, and keeps the reason", email);

// --- Trouble and sending again ---
answer = { status: 500, message: "Down" };
let late = await place({ email: "late@example.com" });
email = await until(async () => { const e = (await emailsOf(late))[0]; return e?.lastError ? e : null; });
ok(email?.status === "queued" && email.lastError.includes("Down"), "When Resend is down, the order is placed and the email waits", email);
ok((await support("POST", `/orders/${late.id}/emails/${email.id}/resend`)).json?.code === "EMAIL_WAITING", "A waiting email can't be sent again");
answer = { status: 422, message: "Invalid address" };
const bad = await place({ email: "bad@example.com" });
email = await settled(bad);
ok(email?.status === "failed" && email.lastError.includes("Invalid address"), "An address Resend refuses fails straight away", email);
answer = null;
const before = outbox.length;
const twice = await Promise.all([1, 2].map(() => support("POST", `/orders/${bad.id}/emails/${email.id}/resend`)));
ok(twice.map((x) => x.status).sort().join() === "201,409", "A failed email can be sent again, and pressing twice sends one", twice);
await until(() => outbox.length > before);
email = await settled(bad);
ok(email?.status === "sent" && email.resent && outbox.at(-1).to === "bad@example.com" && outbox.at(-1).key === email.id, "It goes out as a new email", email);
ok((await support("POST", `/orders/${order.id}/emails/${email.id}/resend`)).status === 404, "An email can't be sent again through another order");

// --- Editing templates ---
const T = "/marketing/templates/order_shipped";
let t = (await marketer("GET", T)).json;
ok(t.published.html === t.original.html && t.versions.length === 0 && t.fields.some((f) => f.key === "tracking_number"), "A template opens with its original text and its fields", t);
const good = { subject: "Off it goes: {{order_number}}", html: "<p>Hi {{customer_name}}</p>{{#tracking_number}}<p>Track {{tracking_number}}</p>{{/tracking_number}}" };
r = await marketer("PUT", `${T}/draft`, { ...good, editedAt: t.editedAt });
ok(r.status === 200 && r.json.draft.html === good.html && r.json.published.html === t.original.html, "A draft is kept apart from what customers get", r);
ok((await marketer("PUT", `${T}/draft`, { ...good, editedAt: t.editedAt })).json?.code === "TEMPLATE_CHANGED", "Saving over someone else's changes is refused");
ok((await marketer("GET", "/marketing/templates")).json.find((x) => x.key === "order_shipped").hasDraft, "The list shows there is a draft");
t = r.json;
const problem = async (text, pattern, label) => {
  const p = await marketer("POST", `${T}/publish`, { ...good, ...text, editedAt: t.editedAt });
  ok(p.status === 400 && pattern.test(p.json?.message), label, p);
};
await problem({ html: "<p>{{custmer_name}}</p>" }, /custmer_name/, "A misspelled field can't be published");
await problem({ html: "<p>{{customer_name}</p>" }, /isn't finished/, "An unfinished field can't be published");
await problem({ html: "{{#carrier}}<p>x</p>" }, /isn't finished/, "An unclosed section can't be published");
await problem({ html: "<p>{{refund_amount}}</p>" }, /refund_amount/, "A field of another email can't be published");
await problem({ subject: "{{order_items}}" }, /subject/, "The products table can't go in the subject");
await problem({ subject: " " }, /subject/, "An email needs a subject");
await problem({ html: " " }, /empty/, "An empty email can't be published");
await problem({ html: "<html><body>x</body></html>" }, /layout/, "An email can't bring its own page around it");
await problem({ html: `<img src="media:nope">` }, /deleted/, "An image must be in the library");
ok((await marketer("POST", "/marketing/templates/layout/publish", { subject: "", html: "<p>No content</p>", editedAt: (await marketer("GET", "/marketing/templates/layout")).json.editedAt })).status === 400, "The layout must keep the place for the email");

const nasty = `<script>alert(1)</script><p onclick="x()">Hi</p><a href="javascript:alert(1)">a</a><iframe src="https://x.test"></iframe><form action="https://x.test"><input name="card"></form></td></table><p>{{nope}}</p><img src="https://img.test/a.png" onerror="x()">`;
r = await marketer("POST", `${T}/preview`, { subject: "S {{total}}", html: nasty });
ok(r.status === 200 && !/<script|onclick|javascript:|<iframe|<form|<input|onerror/i.test(r.json.html) && r.json.html.includes("https://img.test/a.png"), "Scripts, forms and frames are removed", r.json?.html);
ok(r.json.removed.includes("<script>") && r.json.removed.includes("<form>") && r.json.problems.length === 1 && r.json.subject === "S $70.00", "The preview says what was removed and what is wrong", r.json);
ok((r.json.html.match(/<table/g) ?? []).length === (r.json.html.match(/<\/table>/g) ?? []).length && r.json.html.includes("</html>"), "Stray tags don't break the layout");

const count = outbox.length;
r = await marketer("POST", `${T}/test`, good);
ok(r.json?.to === "marketing@example.com" && outbox.length === count + 1 && outbox.at(-1).to === "marketing@example.com" && outbox.at(-1).subject.startsWith("[Test]"), "A test goes to the person asking", r);

r = await marketer("POST", `${T}/publish`, { ...good, editedAt: t.editedAt });
ok(r.status === 200 && r.json.draft === null && r.json.versions.length === 1 && r.json.versions[0].by && r.json.published.html === good.html, "Publishing puts it in use and clears the draft", r);
let shipped = await place({ email: "new@example.com" });
shipped = await step(shipped, "shipped");
mail = await until(() => outbox.find((m) => m.subject === `Off it goes: ${shipped.number}`));
ok(mail && !mail.html.includes("Track "), "The next customer gets the new text, without the empty tracking line", mail);
t = r.json;
const race = await Promise.all([1, 2].map(() => marketer("POST", `${T}/publish`, { ...good, editedAt: t.editedAt })));
ok(race.map((x) => x.status).sort().join() === "200,409", "Two people publishing at once makes one version", race.map((x) => x.status));
t = (await marketer("PUT", `${T}/draft`, { ...good, subject: "Draft", editedAt: (await marketer("GET", T)).json.editedAt })).json;
r = await marketer("POST", `${T}/discard`, { editedAt: t.editedAt });
ok(r.json?.draft === null && r.json.versions.length === 2, "A draft can be thrown away", r);

// --- Images ---
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const image = (await marketer("POST", "/content/media?name=logo.png", png, "image/png")).json;
const publicImage = async () => (await fetch(`${API}/api/email-images/${image.id}`)).status;
ok((await publicImage()) === 404, "A library image isn't public");
const withImage = { ...good, html: `${good.html}<img src="media:${image.id}" alt="Logo">` };
r = await marketer("POST", `${T}/preview`, withImage);
ok(r.json?.html.includes("data:image/webp;base64,"), "The preview shows it before saving", r.json?.html?.slice(-300));
r = await marketer("POST", `${T}/publish`, { ...withImage, editedAt: (await marketer("GET", T)).json.editedAt });
ok(r.status === 200 && (await publicImage()) === 200, "Once an email uses it, everyone can open it", r.status);
shipped = await step(await place({ email: "pic@example.com" }), "shipped");
mail = await until(() => outbox.find((m) => m.subject === `Off it goes: ${shipped.number}`));
ok(new RegExp(`src="https?://[^"]+/api/email-images/${image.id}"`).test(mail?.html), "The email links to it with a full address", mail?.html);
r = await marketer("DELETE", `/content/media/${image.id}`);
ok(r.json?.code === "MEDIA_IN_USE" && r.json.message.includes("Order shipped email"), "It can't be deleted from the library", r);
ok((await marketer("POST", "/content/media/delete", { ids: [image.id] })).json?.kept === 1, "Not with several at once either");
ok((await marketer("GET", `/content/media/${image.id}`)).json?.uses.some((u) => u.kind === "email" && u.id === "order_shipped"), "The library shows where it is used");

// --- Templates that staff add ---
const all = "/marketing/templates";
const add = (body) => marketer("POST", all, body);
r = await add({ name: " Packing tips ", trigger: "order_shipped", copyFrom: "order_shipped" });
const tips = r.json;
ok(r.status === 201 && tips.name === "Packing tips" && !tips.enabled && tips.draft.html.includes(image.id) && tips.published === null && tips.original === null, "A new one starts as a switched-off draft, with the copied text", r);
ok((await add({ name: "packing TIPS", trigger: "manual" })).json?.code === "NAME_TAKEN" && (await add({ name: "order shipped", trigger: "manual" })).json?.code === "NAME_TAKEN", "Two emails can't have the same name");
ok((await Promise.all([{ name: " ", trigger: "manual" }, { name: "X", trigger: "layout" }, { name: "X", trigger: "nope" }, { name: "X" }, { name: "X", trigger: "manual", copyFrom: "layout" }, { name: "x".repeat(81), trigger: "manual" }].map(add))).every((x) => x.status === 400) && (await add({ name: "X", trigger: "manual", copyFrom: "nope" })).status === 404, "It needs a name and a moment, and can't copy the layout");
r = await Promise.all([1, 2].map(() => add({ name: "Only one", trigger: "manual" })));
ok(r.map((x) => x.status).sort().join() === "201,409", "Pressing Create twice makes one", r.map((x) => x.status));
const only = r.find((x) => x.status === 201).json;
ok(only.draft.html.includes("{{customer_name}}"), "A blank one starts with a greeting", only.draft);

const C = `${all}/${tips.key}`;
ok((await marketer("PUT", `${C}/enabled`, { enabled: true })).json?.code === "NOT_PUBLISHED" && (await marketer("POST", `${C}/discard`, { editedAt: tips.editedAt })).json?.code === "NOT_PUBLISHED", "It can't be switched on before it is published, and its draft can't be thrown away");
ok((await marketer("POST", `${C}/publish`, { subject: "Tips", html: "{{refund_amount}}", editedAt: tips.editedAt })).status === 400, "It can only use the fields of its moment");
r = await marketer("POST", `${C}/publish`, { subject: "Tips for {{order_number}}", html: "<p>{{carrier}} brings it</p>", editedAt: tips.editedAt });
ok(r.status === 200 && r.json.published && !r.json.enabled, "It can be published", r);
await step(await place({ email: "off@example.com" }), "shipped");
ok((await marketer("PUT", `${C}/enabled`, { enabled: true })).json?.enabled, "And then switched on");
shipped = await step(await place({ email: "both@example.com" }), "shipped", { carrier: "UPS" });
mail = await until(() => outbox.find((m) => m.subject === `Tips for ${shipped.number}`));
await until(() => outbox.filter((m) => m.to === "both@example.com").length === 3);
ok(mail?.html.includes("UPS brings it") && outbox.some((m) => m.subject === `Off it goes: ${shipped.number}`), "Shipping now sends both emails", mail);
ok(!outbox.some((m) => m.to === "off@example.com" && m.subject.startsWith("Tips")), "It wasn't sent while it was off");

const back = (await add({ name: "We got it back", trigger: "order_returned" })).json;
await marketer("POST", `${all}/${back.key}/publish`, { subject: "Back: {{order_number}}", html: "<p>Thanks</p>", editedAt: back.editedAt });
await marketer("PUT", `${all}/${back.key}/enabled`, { enabled: true });
shipped = await step(shipped, "delivered");
shipped = await step(shipped, "returned", { restock: true });
ok(await until(() => outbox.find((m) => m.subject === `Back: ${shipped.number}`)), "A return can send an email", shipped);

const O = `/orders/${shipped.id}/emails`;
ok((await support("GET", "/orders/email-templates")).json?.length === 0 && (await support("POST", O, { template: only.key })).status === 404, "Staff can't send one that is off");
await marketer("POST", `${all}/${only.key}/publish`, { subject: "About {{order_number}}", html: "<p>{{refunded_total}}{{tracking_number}}Hello {{customer_name}}</p>", editedAt: only.editedAt });
await marketer("PUT", `${all}/${only.key}/enabled`, { enabled: true });
r = await support("GET", "/orders/email-templates");
ok(r.json?.length === 1 && r.json[0].name === "Only one", "Staff see the ones they can send", r);
r = await Promise.all([1, 2].map(() => support("POST", O, { template: only.key })));
ok(r.map((x) => x.status).sort().join() === "201,409", "Staff can send it, and pressing twice sends one", r);
ok((await until(() => outbox.find((m) => m.subject === `About ${shipped.number}`)))?.to === "both@example.com", "It reaches the customer");
ok((await support("POST", O, { template: tips.key })).status === 404 && (await support("POST", O, {})).status === 400, "Automatic ones can't be sent by hand");
const silent = await place({ email: "", phone: "(737) 555-0001" });
ok((await support("POST", `/orders/${silent.id}/emails`, { template: only.key })).json?.code === "NO_ADDRESS", "Nor without an address");
ok((await marketer("GET", "/orders/email-templates")).status === 403 && (await marketer("POST", O, { template: only.key })).status === 403, "A marketer can't send to customers");

ok((await marketer("PUT", `${C}/name`, { name: "Care tips" })).json?.name === "Care tips" && (await marketer("PUT", `${C}/name`, { name: "care tips" })).status === 200, "It can be renamed");
ok((await marketer("PUT", `${C}/name`, { name: "Refund" })).status === 409 && (await marketer("PUT", `${all}/layout/name`, { name: "Frame" })).status === 400, "But not to a name in use, and not the layout");
ok((await emailsOf(shipped)).some((e) => e.name === "care tips"), "The order shows the new name");
ok((await marketer("DELETE", T)).status === 400 && (await marketer("DELETE", `${all}/layout`)).status === 400, "The ones that come with the back office can't be deleted");
ok((await marketer("DELETE", C)).status === 204 && (await marketer("GET", C)).status === 404 && (await marketer("DELETE", C)).status === 404 && !(await marketer("GET", all)).json.some((x) => x.key === tips.key), "Its own can be deleted");
ok((await marketer("PUT", `${C}/enabled`, { enabled: true })).status === 404 && (await marketer("PUT", `${C}/draft`, { ...good, editedAt: tips.editedAt })).status === 404, "A deleted one can't be changed");
const tipsMail = (await owner("GET", `/marketing/emails?kind=${tips.key}`)).json;
ok(tipsMail?.total === 1 && tipsMail.items[0].name === "care tips", "The log keeps what it sent", tipsMail);
const reship = await step(await place({ email: "after@example.com" }), "shipped");
await until(() => outbox.find((m) => m.subject === `Off it goes: ${reship.number}`));
ok(!outbox.some((m) => m.subject === `Tips for ${reship.number}`), "And it isn't sent any more");
ok((await add({ name: "Care tips", trigger: "manual" })).status === 201, "Its name is free again");
r = (await marketer("GET", "/marketing/emails/stats?days=7")).json.byKind;
ok(r.find((k) => k.kind === tips.key)?.deleted && r.find((k) => k.name === "Only one")?.sent === 1 && !r.some((k) => k.kind === "layout"), "The numbers include them", r);

// --- Log and numbers ---
r = await owner("GET", "/marketing/emails?pageSize=100");
ok(r.json?.items.every((e) => !e.subject.startsWith("[Test]")) && r.json.total === r.json.items.length, "The log has the customers' emails, without tests", r.json?.total);
ok((await owner("GET", "/marketing/emails?q=late@")).json?.total === 1 && (await owner("GET", "/marketing/emails?status=bounced")).json?.total === 1 && (await owner("GET", `/marketing/emails?q=%23${order.number}&kind=order_paid`)).json?.total === 1, "It can be searched and filtered");
ok((await owner("GET", "/marketing/emails?status=nope")).status === 400 && (await owner("GET", "/marketing/emails/nope")).status === 404, "Odd requests are refused");
const one = r.json.items.find((e) => e.orderId === order.id && e.kind === "order_placed");
ok((await owner("GET", `/marketing/emails/${one.id}`)).json?.html.includes("120 Congress Ave"), "An email can be opened again");
const hidden = await marketer("GET", "/marketing/emails?pageSize=100");
ok(hidden.json?.total === r.json.total && hidden.json.items.some((e) => e.toEmail === "a***@example.com") && !/ana@|late@|Mailbox|Off it goes/.test(hidden.text), "Without access to orders, the log doesn't say who bought", hidden.json?.items?.[0]);
ok((await marketer("GET", `/marketing/emails/${one.id}`)).json?.html === null && (await marketer("GET", "/marketing/emails?q=late@")).json?.total === 0, "Nor do an email or the search");
r = await marketer("GET", "/marketing/emails/stats?days=7");
const placed = r.json?.byKind.find((k) => k.kind === "order_placed");
const paid = r.json?.byKind.find((k) => k.kind === "order_paid");
ok(r.json?.byDay.length === 7 && r.json.mail.tracking && placed.clicked === 1 && placed.delivered === 1 && placed.waiting === 1 && placed.failed === 1 && paid.bounced === 1, "The numbers add up by kind", r.json?.byKind);
ok(r.json.byDay.at(-1).sent === r.json.byKind.reduce((n, k) => n + k.sent, 0) && r.json.byDay.at(-1).problems === 2, "And by day", r.json.byDay.at(-1));

// --- Permissions ---
const calls = [["GET", "/marketing/templates"], ["GET", T], ["POST", `${T}/preview`, good], ["GET", "/marketing/emails"], ["GET", "/marketing/emails/stats"], ["GET", `/marketing/emails/${one.id}`], ["PUT", `${T}/draft`, good], ["POST", `${T}/publish`, good], ["POST", `${T}/discard`, good], ["POST", `${T}/test`, good], ["PUT", `${T}/enabled`, { enabled: false }], ["POST", all, { name: "Mine", trigger: "manual" }], ["PUT", `${T}/name`, { name: "Mine" }], ["DELETE", `${all}/${only.key}`]];
for (const [who, name] of [[editor, "A catalog editor"], [support, "A support agent"]]) {
  ok((await Promise.all(calls.map((c) => who(...c)))).every((x) => x.status === 403), `${name} can't open Marketing`);
}
ok((await marketer("GET", `/orders/${order.id}/emails`)).status === 403 && (await marketer("POST", `/orders/${order.id}/emails/${one.id}/resend`)).status === 403, "A marketer can't open or resend an order's emails");
ok((await fetch(`${API}/api/marketing/emails`)).status === 401, "Signed-out visitors see nothing");

// --- GDPR ---
r = await support("GET", `/customers/${ana.id}/export`);
ok(r.json?.emails.length === 8 && r.json.emails[0].text.includes("Congress"), "The data export has the customer's emails", r.json?.emails?.length);
// Close what is still open, so she can be deleted.
for (const o of (await owner("GET", `/orders?q=ana@example.com&pageSize=100`)).json.items) {
  const full = (await owner("GET", `/orders/${o.id}`)).json;
  if (full.fulfilment === "unfulfilled") await step(full, "cancelled");
}
await until(async () => (await owner("GET", "/marketing/emails?status=queued")).json.total === 1);
ok((await owner("DELETE", `/customers/${ana.id}`)).status === 204, "The customer can be deleted");
r = await owner("GET", `/marketing/emails/${one.id}`);
ok(r.json?.toEmail === null && r.json.html === null && r.json.subject === "" && r.json.sentAt, "Their emails keep the dates but nothing personal", r);
await webhook(event("complained", outbox[0]));
ok((await owner("GET", `/marketing/emails/${one.id}`)).json?.status === "clicked", "Later reports about them are ignored");
ok((await owner("POST", `/orders/${order.id}/emails/${one.id}/resend`)).json?.code === "EMAIL_ERASED", "And they can't be sent again");

// --- Audit log ---
for (const action of ["EMAIL_TEMPLATE_PUBLISHED", "EMAIL_SWITCHED_ON", "ORDER_EMAIL_RESENT", "ORDER_EMAIL_SENT", "EMAIL_TEMPLATE_CREATED", "EMAIL_TEMPLATE_RENAMED", "EMAIL_TEMPLATE_DELETED"]) {
  r = await owner("GET", `/audit-logs?pageSize=100&action=${action}`);
  ok(r.json?.items.length > 0 && !/ana@|bad@|both@/.test(r.text), `${action} is in the audit log, without addresses`, r.json);
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
