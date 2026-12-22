// End-to-end check of campaigns: consent, audiences, sending, scheduling, stopping, unsubscribing, bounces, numbers, permissions, GDPR, audit log.
// Usage: DATABASE_URL=… API_URL=http://localhost:4000 node scripts/e2e-campaigns.mjs
// Plays the part of Resend on port 4599 and needs the same API settings as e2e-emails.mjs (see README), plus
// CAMPAIGN_MAIL_FROM=news@news.example.com. DATABASE_URL is the API's own database, to move order dates back.
// Expects no orders, products, customers or campaigns. Use a throwaway database.
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";

const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? API;
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? "Staff-Demo-123!";
const SECRET = process.env.RESEND_WEBHOOK_SECRET ?? "whsec_dGVzdC1zZWNyZXQtdGVzdC1zZWNyZXQ=";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)?.slice(0, 800)}` : ""}`);
  if (!cond) failures++;
};

// --- A stand-in for Resend ---
const outbox = [];
let delay = 0;
createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const mail = JSON.parse(body);
    outbox.push(mail);
    const id = `re_${outbox.length}`;
    if (delay) await new Promise((r) => setTimeout(r, delay));
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ id }));
  });
}).listen(4599);
const until = async (check, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const found = await check();
    if (found) return found;
  }
  return null;
};
const to = (address) => outbox.filter((m) => m.to === address && !m.subject.startsWith("[Test]"));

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
let hooks = 0;
async function webhook(type, mail, data = {}, at = new Date()) {
  const body = JSON.stringify({ type, created_at: at.toISOString(), data: { tags: mail.tags, ...data } });
  const [id, timestamp] = [`msg_${++hooks}`, Math.floor(Date.now() / 1000)];
  const signature = createHmac("sha256", Buffer.from(SECRET.replace("whsec_", ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  const res = await fetch(`${API}/api/webhooks/resend`, { method: "POST", headers: { "Content-Type": "application/json", "svix-id": id, "svix-timestamp": String(timestamp), "svix-signature": `v1,${signature}` }, body });
  if (res.status !== 200) throw new Error(`Webhook refused: ${res.status}`);
}

const owner = await signIn(OWNER.email, OWNER.password);
const support = await signIn("support@example.com", STAFF_PASSWORD);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
const editor = await signIn("catalog@example.com", STAFF_PASSWORD);
const C = "/marketing/campaigns";
let r;

// --- Consent ---
const add = async (name, tags = []) => (await support("POST", "/customers", { name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, tags })).json;
const agree = (c, how = "Asked at the counter") => support("PUT", `/customers/${c.id}/consent`, { subscribed: true, how });
const person = async (c) => (await owner("GET", `/customers/${c.id}`)).json;
const ana = await add("Ana <b>$&</b>", ["VIP"]);
const ben = await add("Ben", ["VIP", "Wholesale"]);
const cleo = await add("Cleo", ["Wholesale"]);
const dan = await add("Dan");
const eve = await add("Eve", ["VIP"]);
ok(ana.subscribedAt === null && ana.consents.length === 0, "A new customer isn't subscribed", ana);
ok((await support("PUT", `/customers/${ana.id}/consent`, { subscribed: true, how: " " })).status === 400, "Staff have to say how they agreed");
ok((await marketer("PUT", `/customers/${ana.id}/consent`, { subscribed: true, how: "x" })).status === 403, "Recording consent needs Customers edit");
r = await agree(ana);
ok(r.json?.subscribedAt && r.json.consents.length === 1 && r.json.consents[0].note === "Asked at the counter" && r.json.consents[0].by === "Sam Support", "Consent is kept with when, how and who recorded it", r);
ok(r.json.updatedAt === ana.updatedAt, "It doesn't get in the way of someone editing the customer");
ok((await agree(ana)).json?.consents.length === 1, "Recording it twice changes nothing");
const phone = (await support("POST", "/customers", { name: "Phone only", phone: "(512) 555-0199" })).json;
ok((await agree(phone)).json?.code === "NO_ADDRESS", "Someone without an email address can't be subscribed");
for (const c of [ben, cleo, dan]) await agree(c);
r = await owner("PUT", `/customers/${dan.id}`, { ...(await person(dan)), email: "dan2@example.com" });
ok(r.json?.subscribedAt === null && r.json.consents[0].reason === "email_changed", "Another address ends the subscription: nobody agreed for that one", r);
r = await owner("PUT", `/customers/${cleo.id}`, { ...(await person(cleo)), name: "Cleo Tan" });
ok(r.json?.subscribedAt, "Another name doesn't", r);
await agree(dan);
const names = async (q) => (await marketer("GET", `/customers?${q}&sort=name`)).json.items.map((c) => c.name.split(" ")[0]).join();
ok((await names("subscribed=yes")) === "Ana,Ben,Cleo,Dan" && (await names("subscribed=no")) === "Eve,Phone", "Customers can be filtered by subscription");

// --- Audiences ---
const mug = (await owner("POST", "/catalog/products", { title: "Mug", status: "live", options: [], variants: [{ sku: "MUG", optionValues: [], price: "50", stock: 500 }] })).json;
const order = async (c, extra = {}) => (await support("POST", "/orders", { customerId: c?.id, name: c?.name, email: c?.email, phone: "", shippingAddress: null, items: [{ variantId: mug.variants[0].id, quantity: 1, unitPrice: "50" }], shippingCost: "0", discount: "0", ...extra })).json;
await order(ana);
const old = await order(ben);
await db.query(`UPDATE "order" SET "createdAt" = "createdAt" - interval '100 days' WHERE id = $1`, [old.id]);
const gone = await order(cleo);
await support("POST", `/orders/${gone.id}/cancelled`, { updatedAt: gone.updatedAt });
const count = async (audience) => (await marketer("POST", `${C}/audience`, { tags: [], orders: "any", days: null, ...audience })).json?.count;
ok((await count({})) === 4, "Everyone who is subscribed, and nobody else", await count({}));
ok((await count({ tags: ["VIP"] })) === 2 && (await count({ tags: ["VIP", "Wholesale"] })) === 3 && (await count({ tags: ["nobody"] })) === 0, "By tag: any of them");
ok((await count({ orders: "ordered" })) === 2 && (await count({ orders: "never" })) === 2, "By orders, cancelled ones left out");
ok((await count({ orders: "recent", days: 30 })) === 1 && (await count({ orders: "lapsed", days: 30 })) === 1 && (await count({ orders: "recent", days: 101 })) === 2, "By how long ago they ordered");
ok((await count({ orders: "lapsed", days: 30, tags: ["Wholesale"] })) === 1, "Both together");
ok((await marketer("POST", `${C}/audience`, { tags: [], orders: "recent" })).status === 400, "Days are needed for that");
r = await marketer("GET", `${C}/options`);
ok(r.json?.subscribed === 4 && r.json.tags.length === 2 && r.json.mail.tracking, "The screen knows the tags and the number of subscribers", r);

// --- Writing ---
r = await marketer("POST", C, { name: "Spring" });
let spring = r.json;
ok(r.status === 201 && spring.status === "draft" && spring.html.includes("{{customer_name}}"), "A campaign starts as a draft", r);
const text = { subject: "Hello {{customer_name}}", html: `<h1>New mugs</h1><p>Dear {{customer_name}}, look at <a href="https://shop.example.com">our shop</a>.</p><script>x</script></td>` };
const save = (c, patch) => marketer("PUT", `${C}/${c.id}`, { name: c.name, subject: c.subject, html: c.html, audience: c.audience, editedAt: c.editedAt, ...patch });
r = await save(spring, { ...text, audience: { tags: ["VIP"], orders: "any", days: null } });
const before = spring;
spring = r.json;
ok(r.status === 200 && spring.audience.tags.join() === "VIP", "It can be saved", r);
ok((await save(before, {})).json?.code === "CAMPAIGN_CHANGED", "Not over someone else's newer changes");
r = await marketer("POST", `${C}/preview`, text);
ok(r.json?.html.includes("Dear Ana Reyes") && r.json.html.includes("/unsubscribe/example") && r.json.text.includes("Unsubscribe (") && r.json.removed.includes("<script>") && !r.json.problems.length, "The preview has the unsubscribe link", r);
ok((r.json.html.match(/<table/g) ?? []).length === (r.json.html.match(/<\/table>/g) ?? []).length && r.json.html.includes("</html>"), "Stray tags don't break the layout");
r = await marketer("POST", `${C}/preview`, { subject: "", html: "{{order_number}}" });
ok(r.json?.problems.length === 2, "Mistakes are pointed out", r.json?.problems);
r = await marketer("POST", `${C}/test`, text);
ok(r.json?.to === "marketing@example.com" && outbox.length === 1 && outbox[0].subject === "[Test] Hello Ana Reyes" && outbox[0].from.includes("news@news.example.com"), "A test goes to the person asking", r);

// --- Permissions ---
ok((await editor("GET", C)).status === 403 && (await support("GET", C)).status === 403, "Campaigns need access to Marketing");
ok((await marketer("GET", "/marketing/templates")).json?.every((t) => t.key !== "campaign") && (await marketer("GET", "/marketing/templates/campaign")).status === 404 && (await marketer("PUT", "/marketing/templates/campaign/enabled", { enabled: true })).status === 404, "Campaigns aren't an email template");
ok((await marketer("POST", "/marketing/templates", { name: "X", trigger: "campaign" })).status === 400, "And no template can use them as its step");

// --- Sending ---
const send = (c, at = null) => marketer("POST", `${C}/${c.id}/send`, { editedAt: c.editedAt, at });
const get = async (c) => (await marketer("GET", `${C}/${c.id}`)).json;
const make = async (name, patch = {}) => (await save((await marketer("POST", C, { name })).json, { ...text, ...patch })).json;
const broken = await make("Broken", { html: "{{oops}}" });
ok((await send(broken)).json?.code === "TEMPLATE_PROBLEMS", "One with mistakes can't be sent");
const nobody = await make("Nobody", { audience: { tags: ["nobody"], orders: "any", days: null } });
ok((await send(nobody)).json?.code === "NOBODY", "Nor one for nobody");
const twice = await Promise.all([send(spring), send(spring)]);
ok(twice.map((x) => x.status).sort().join() === "200,409", "Pressing send twice sends it once", twice.map((x) => x.status));
await until(async () => (await get(spring)).status === "sent");
const [toAna, toBen] = [to(ana.email)[0], to(ben.email)[0]];
ok(outbox.length === 3 && toAna && toBen && !to(eve.email).length, "The audience gets it, people who didn't agree don't", outbox.map((m) => m.to));
ok(toAna?.subject === "Hello Ana <b>$&</b>" && toAna.html.includes("Dear Ana &#60;b&#62;$&#38;&#60;/b&#62;") && toBen.html.includes("Dear Ben,") && !/<script|\{\{/.test(toAna.html), "With their own name, safely", toAna);
const token = (m) => /\/unsubscribe\/([\w-]+)"/.exec(m.html)?.[1];
ok(token(toAna)?.length === 32 && token(toAna) !== token(toBen) && toAna.headers["List-Unsubscribe"].endsWith(`/api/unsubscribe/${token(toAna)}>`) && toAna.headers["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click", "And their own way to unsubscribe", toAna?.headers);
ok(toAna.from.includes("<news@news.example.com>"), "From the address for campaigns", toAna.from);
spring = await get(spring);
ok(spring.recipients === 2 && spring.counts.sent === 2 && spring.startedAt, "The campaign counts them", spring);
ok((await save(spring, {})).status === 409 && (await marketer("DELETE", `${C}/${spring.id}`)).status === 409 && (await send(spring)).status === 409, "A sent campaign can't be changed, deleted or sent again");

// --- What happened ---
const hourAgo = new Date(Date.now() - 3600_000);
for (const type of ["email.delivered", "email.opened"]) await webhook(type, toAna, {}, hourAgo);
await webhook("email.clicked", toAna, { click: { link: "https://shop.example.com" } }, hourAgo);
await webhook("email.clicked", toBen, { click: { link: `http://localhost:3000/unsubscribe/${token(toBen)}` } }, hourAgo);
const bought = await order(ana);
await support("POST", `/orders/${bought.id}/paid`, { updatedAt: bought.updatedAt, method: "Cash" });
await order(ben);
await db.query(`UPDATE "order" SET "createdAt" = "createdAt" - interval '1 day' WHERE "customerId" = $1 AND id <> $2`, [ana.id, bought.id]);
spring = await get(spring);
ok(spring.counts.clicked === 1 && spring.counts.opened === 2, "A click on unsubscribe isn't counted as interest", spring.counts);
ok(spring.result.orders === 1 && Number(spring.result.revenue) === 50, "Orders after a click are counted, others aren't", spring.result);

// --- Unsubscribing ---
const visitor = async (method, t) => { const x = await fetch(`${API}/api/unsubscribe/${t}`, { method, ...(method === "POST" ? { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" } : {}) }); return { status: x.status, json: await x.json() }; };
r = await visitor("GET", token(toBen));
ok(r.status === 200 && r.json.subscribed && Object.keys(r.json).sort().join() === "store,subscribed" && (await person(ben)).subscribedAt, "Opening the link changes nothing, and says nothing about the customer", r);
ok((await visitor("POST", "nonsense")).status === 404, "A made-up link does nothing");
r = await visitor("POST", token(toBen));
const left = await person(ben);
ok(r.status === 200 && !r.json.subscribed && left.subscribedAt === null && left.consents[0].reason === "link" && !left.consents[0].subscribed, "The button unsubscribes them, without signing in", left.consents);
ok((await visitor("POST", token(toBen))).status === 200 && (await person(ben)).consents.length === 2, "Twice is fine");
ok((await get(spring)).counts.unsubscribed === 1, "The campaign counts it");

// --- Bounces and spam ---
await webhook("email.bounced", toAna, { bounce: { message: "Mailbox full", type: "Transient" } });
ok((await person(ana)).subscribedAt, "A full mailbox doesn't end the subscription");
const second = await make("Second");
await send(second);
await until(async () => (await get(second)).status === "sent");
ok(!to(ben.email)[1] && to(cleo.email).length === 1 && to("dan2@example.com").length === 1, "The next one skips who unsubscribed", outbox.map((m) => m.to));
await webhook("email.bounced", to(cleo.email)[0], { bounce: { message: "No such mailbox", type: "Permanent" } });
await webhook("email.complained", to("dan2@example.com")[0]);
ok((await person(cleo)).consents[0].reason === "bounced" && (await person(dan)).consents[0].reason === "complained" && (await count({})) === 1, "An address that doesn't work and a spam complaint end it");

// --- Later, cancelling and stopping ---
let later = await make("Later");
ok((await send(later, new Date(Date.now() - 1000).toISOString())).json?.code === "IN_THE_PAST", "Not in the past");
later = (await send(later, new Date(Date.now() + 3600_000).toISOString())).json;
ok(later.status === "scheduled" && (await marketer("DELETE", `${C}/${later.id}`)).status === 409, "It can be scheduled");
later = (await marketer("POST", `${C}/${later.id}/cancel`)).json;
ok(later.status === "draft" && later.scheduledAt === null && (await marketer("POST", `${C}/${later.id}/cancel`)).status === 409, "And cancelled, once");
await agree(eve);
later = (await send(later, new Date(Date.now() + 1500).toISOString())).json;
ok(to(eve.email).length === 0, "Nothing goes out before its time");
await until(() => to(eve.email).length === 1, 20_000);
ok(to(eve.email).length === 1, "It starts by itself, also for someone who agreed after it was scheduled");

await db.query(`INSERT INTO customer (id, name, email, "subscribedAt", "updatedAt", tags) SELECT 'bulk' || n, 'Bulk ' || n, 'bulk' || n || '@example.com', now(), now(), '{Bulk}' FROM generate_series(1, 1200) n`);
delay = 100;
const bulk = await make("Bulk", { audience: { tags: ["Bulk"], orders: "any", days: null } });
await send(bulk);
await until(() => outbox.some((m) => m.to.startsWith("bulk")));
ok((await get(bulk)).recipients === 1200 && (await get(bulk)).status === "sending", "A large one starts quickly", await get(bulk));
// Campaign emails wait for an order email, not the other way round.
await marketer("PUT", "/marketing/templates/order_placed/enabled", { enabled: true });
await order(null, { name: "Walk In", email: "walkin@example.com" });
const [waiting] = (await db.query(`SELECT "customerId" FROM email_message WHERE "campaignId" = $1 AND status = 'QUEUED' ORDER BY "createdAt" DESC, id DESC LIMIT 1`, [bulk.id])).rows;
await owner("PUT", `/customers/${waiting.customerId}/consent`, { subscribed: false });
ok(!(await db.query(`SELECT 1 FROM email_message WHERE "customerId" = $1`, [waiting.customerId])).rows.length, "Unsubscribing takes someone out of the queue");
ok(await until(() => to("walkin@example.com").length === 1), "An order email goes before the rest of a campaign");
r = await marketer("POST", `${C}/${bulk.id}/stop`);
ok(r.json?.status === "stopped" && (await marketer("POST", `${C}/${bulk.id}/stop`)).status === 409, "It can be stopped halfway", r);
await new Promise((done) => setTimeout(done, 6000));
const total = outbox.length;
await new Promise((done) => setTimeout(done, 1500));
const stopped = await get(bulk);
ok(outbox.length === total && stopped.counts.waiting === 0 && stopped.counts.sent < 100, "Then nothing more goes out", stopped.counts);
delay = 0;

// --- Log and statistics ---
r = await marketer("GET", `/marketing/emails?campaign=${spring.id}`);
ok(r.json?.total === 2 && r.json.items.every((e) => e.toEmail.endsWith("@example.com") && e.subject), "The log shows a campaign's emails to a role that sees customers", r.json);
r = await marketer("GET", `/marketing/emails/${r.json.items[0].id}`);
ok(r.json?.campaignName === "Spring" && r.json.html, "And what they said", r);
ok((await marketer("GET", "/marketing/emails?q=walkin")).json?.total === 0 && (await marketer("GET", "/marketing/emails?q=eve@example.com")).json?.total === 1, "Searching an address doesn't reveal who ordered");
r = await marketer("GET", "/marketing/emails/stats?days=7");
const row = r.json?.byKind.at(-1);
ok(row?.kind === "campaign" && row.sent === (await db.query(`SELECT count("sentAt")::int AS n FROM email_message WHERE "campaignId" IS NOT NULL`)).rows[0].n, "The numbers have a row for campaigns", row);
r = await marketer("GET", `${C}?status=started&sort=name`);
ok(r.json?.items.map((c) => c.name).join() === "Bulk,Later,Second,Spring" && r.json.items[3].counts.sent === 2, "The list can be filtered and sorted", r.json?.items.map((c) => c.name));

// --- Copies, images ---
r = await marketer("POST", C, { name: "Spring again", copyFrom: spring.id });
ok(r.json?.subject === text.subject && r.json.audience.tags.join() === "VIP" && r.json.status === "draft", "A campaign can be copied", r);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
r = await marketer("POST", "/content/media?name=mug.png&alt=Mug", png, "image/png");
const image = r.json;
const publicImage = () => fetch(`${API}/api/email-images/${image?.id}`).then((x) => x.status);
ok(image?.id && (await publicImage()) === 404, "A library image starts private", r);
await make("Picture", { html: `<img src="media:${image?.id}">` });
ok((await publicImage()) === 200 && (await marketer("DELETE", `/content/media/${image?.id}`)).status === 409, "One in a campaign is public and can't be deleted");

// --- GDPR ---
r = await owner("GET", `/customers/${eve.id}/export`);
ok(r.json?.consent.length === 1 && r.json.consent[0].note === "Asked at the counter" && !("by" in r.json.consent[0]) && r.json.emails.length === 1 && r.json.customer.subscribedAt, "The data export has the consent and the campaigns", r.json);
ok((await owner("DELETE", `/customers/${eve.id}`)).status === 204, "A subscriber can be deleted");
const { rows: [erased] } = await db.query(`SELECT "toEmail", subject, html, text, "customerId", "unsubscribeToken" FROM email_message WHERE "campaignId" = $1 AND "customerId" IS NULL`, [later.id]);
ok(erased && erased.toEmail === null && erased.html === null && erased.text === null && erased.subject === "", "Their campaign emails are erased", erased);
ok((await visitor("POST", erased?.unsubscribeToken)).json?.subscribed === false, "An old link still answers");
ok((await get(later)).counts.sent === 2, "The numbers stay", (await get(later)).counts);

// --- Deleting and the audit log ---
ok((await marketer("DELETE", `${C}/${nobody.id}`)).status === 204 && (await marketer("GET", `${C}/${nobody.id}`)).status === 404, "A draft can be deleted");
const actions = new Set((await db.query(`SELECT action FROM audit_log`)).rows.map((a) => a.action));
for (const a of ["CAMPAIGN_CREATED", "CAMPAIGN_SENT", "CAMPAIGN_SCHEDULED", "CAMPAIGN_CANCELLED", "CAMPAIGN_STOPPED", "CAMPAIGN_DELETED", "CUSTOMER_SUBSCRIBED", "CUSTOMER_UNSUBSCRIBED"]) ok(actions.has(a), `${a} is in the audit log`);

await db.end();
console.log(failures ? `\n${failures} checks failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
