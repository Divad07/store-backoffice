// End-to-end check of support tickets: adding, search, editing, closing, notes, the conversation and replies by email,
// canned replies, permissions, GDPR export and delete, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-support.mjs
// Expects no customers, orders, products or tickets, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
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
const support = await signIn("support@example.com", STAFF_PASSWORD);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
const editor = await signIn("catalog@example.com", STAFF_PASSWORD);
let r;

const T = "/support/tickets";

// --- Someone who asks, and what they ordered ---
const person = async (name, email) => (await owner("POST", "/customers", { name, email })).json;
const ana = await person("Ana Reyes", "ana@example.com");
const ben = await person("Ben Ortiz", "ben@example.com");
const mug = (await owner("POST", "/catalog/products", { title: "Mug", status: "live", options: [], variants: [{ sku: "MUG", optionValues: [], price: "5", stock: 50 }] })).json;
const orderFor = async (c, customerId) => (await owner("POST", "/orders", { customerId, name: c.name, email: c.email, phone: "", shippingAddress: null, items: [{ variantId: mug.variants[0].id, quantity: 1, unitPrice: "5.00" }], shippingCost: "0", discount: "0" })).json;
const anaOrder = await orderFor(ana, ana.id);
const benOrder = await orderFor(ben, ben.id);

// --- Adding ---
r = await support("POST", T, { customerId: ana.id, subject: " Wrong size ", message: "Got S, asked for M", orderId: anaOrder.id });
let ticket = r.json;
ok(r.status === 201 && ticket.number === 101 && ticket.subject === "Wrong size" && ticket.status === "open" && ticket.createdBy === "Sam Support", "A support agent can add a ticket, and the first is T-101", r);
ok(ticket.customer.email === "ana@example.com" && ticket.order.number === anaOrder.number, "It shows the customer and the order", ticket);
const second = (await owner("POST", T, { customerId: ben.id, subject: "Where is my parcel?", message: "Ordered last week", orderId: "" })).json;
ok(second.number === 102 && second.order === null, "The order can be left out", second);
const refused = async (body, status, label) => { const x = await owner("POST", T, { customerId: ana.id, subject: "S", message: "M", ...body }); ok(x.status === status, label, x); };
await refused({ subject: "  " }, 400, "A ticket needs a subject");
await refused({ message: "" }, 400, "A ticket needs what was asked");
await refused({ customerId: undefined }, 400, "A ticket needs a customer");
await refused({ customerId: "nope" }, 404, "The customer has to exist");
await refused({ orderId: benOrder.id }, 409, "Someone else's order is refused");

// --- List ---
const find = async (q) => (await support("GET", T + "?" + q)).json;
ok((await find("q=T-101")).items.map((t) => t.id).join() === ticket.id && (await find("q=102")).total === 1, "Tickets can be found by number");
ok((await find("q=parcel")).total === 1 && (await find("q=ANA")).total === 1 && (await find("q=ben@")).total === 1 && (await find("q=zzz")).total === 0, "Tickets can be found by subject, name and email");
ok((await find("")).items[0].id === second.id, "The newest open ticket comes first");

// --- Closing and editing ---
const first = ticket.updatedAt;
r = await support("POST", T + "/" + second.id + "/closed", { updatedAt: second.updatedAt });
const closed = r.json;
ok(r.status < 300 && closed.status === "closed" && closed.closedAt, "A ticket can be closed", r);
ok((await support("POST", T + "/" + second.id + "/closed", { updatedAt: closed.updatedAt })).json?.code === "NOT_POSSIBLE", "It can't be closed twice");
ok((await find("status=open")).total === 1 && (await find("status=closed")).total === 1 && (await find("")).items[1].id === second.id, "Closed tickets come last and can be filtered");
r = await support("GET", T + "/stats");
ok(r.json?.open === 1 && r.json.last7Days.opened === 2 && r.json.last7Days.closed === 1, "The numbers above the list add up", r);
r = await support("POST", T + "/" + second.id + "/reopened", { updatedAt: closed.updatedAt });
ok(r.json?.status === "open" && r.json.closedAt === null, "It can be reopened", r);
r = await support("PUT", T + "/" + ticket.id, { subject: "Wrong size and colour", message: ticket.message, orderId: null, updatedAt: first });
ok(r.status === 200 && r.json.subject === "Wrong size and colour" && r.json.order === null, "A ticket can be edited", r);
ticket = r.json;
ok((await owner("PUT", T + "/" + ticket.id, { subject: "X", message: "Y", updatedAt: first })).json?.code === "TICKET_CHANGED" && (await owner("POST", T + "/" + ticket.id + "/closed", { updatedAt: first })).json?.code === "TICKET_CHANGED", "A change on top of someone else's is refused");
ok((await owner("PUT", T + "/" + ticket.id, { subject: "X", message: "Y", orderId: benOrder.id, updatedAt: ticket.updatedAt })).json?.code === "ORDER_NOT_THEIRS", "An edit can't link someone else's order");

// --- Notes ---
r = await support("POST", T + "/" + ticket.id + "/notes", { text: "Sent a new one" });
ok(r.status === 201 && r.json.author === "Sam Support", "A note shows who wrote it", r);
ok((await support("GET", T + "/" + ticket.id)).json.updatedAt === ticket.updatedAt, "A note doesn't clash with someone editing the ticket");
ok((await support("DELETE", T + "/" + second.id + "/notes/" + r.json.id)).status === 404, "A note can't be deleted through another ticket");
const extra = (await support("POST", T + "/" + ticket.id + "/notes", { text: "Typo" })).json;
ok((await support("DELETE", T + "/" + ticket.id + "/notes/" + extra.id)).status === 204 && (await support("GET", T + "/" + ticket.id)).json.notes.length === 1, "A note can be deleted");

// --- Conversation ---
const M = T + "/" + ticket.id + "/messages";
let current = (await support("GET", T + "/" + ticket.id)).json;
ok(current.needsReply === true && current.messages.length === 0, "A new ticket waits for a reply");
r = await support("POST", M, { from: "staff", text: "Your order {{order_number}} is on its way" });
ok(r.status === 400 && r.json?.code === "UNFILLED_FIELD" && r.json.message.includes("{{order_number}}"), "A reply with a field still to fill in is refused", r);
ok((await support("POST", M, { from: "nobody", text: "Hi" })).status === 400 && (await support("POST", M, { from: "staff", text: "  " })).status === 400, "A message needs a sender and some text");
r = await support("POST", M, { from: "staff", text: "We are sending the right size today.\n\nTrack it at https://example.com/t/1." });
current = r.json;
ok(r.status === 201 && current.messages.length === 1 && current.messages[0].from === "staff" && current.messages[0].author === "Sam Support" && current.messages[0].email?.to === "ana@example.com", "A reply is emailed to the customer", r);
ok(current.needsReply === false && current.updatedAt === ticket.updatedAt, "The ticket stops waiting, without clashing with someone editing it", current);
ok((await support("POST", M, { from: "staff", text: "We are sending the right size today.\n\nTrack it at https://example.com/t/1." })).json?.code === "MESSAGE_JUST_ADDED", "Pressing send twice sends one reply");
r = await owner("GET", "/marketing/emails?kind=support_reply");
const replyEmail = r.json?.items[0];
ok(r.json?.total === 1 && replyEmail.ticketId === ticket.id && replyEmail.subject === "Re: Wrong size and colour [T-101]", "The reply is in the email log, with the ticket", r.json);
r = (await owner("GET", "/marketing/emails/" + replyEmail.id)).json;
ok(r.html?.includes("Hello Ana Reyes,") && r.html.includes("Sam Support") && r.html.includes('<a href="https://example.com/t/1"') && !r.html.includes("1.</a>"), "The email has the greeting, the reply with its link, and who wrote it", r.html);
ok((await marketer("GET", "/marketing/emails/" + replyEmail.id)).json?.contentHidden === true && (await marketer("GET", "/marketing/emails?kind=support_reply")).json?.items[0].ticketId === null, "A role without support sees that a reply went out, not what it said");

r = await support("POST", M, { from: "customer", text: "Thanks! What about the colour?" });
current = r.json;
ok(r.status === 201 && current.messages[1].from === "customer" && current.messages[1].email === null && current.messages[1].author === "Sam Support" && current.needsReply === true, "What the customer said is written down, and the ticket waits again", r);
r = await support("GET", T + "?status=open&reply=needed&sort=activity");
ok(r.json?.items.some((t) => t.id === ticket.id && t.needsReply && t.last.from === "customer" && t.last.text === "Thanks! What about the colour?"), "The inbox lists it with what was said last", r.json);
ok((await support("GET", T + "/stats")).json?.needsReply === 2, "The numbers count tickets that need a reply");
ok((await support("DELETE", M + "/" + current.messages[0].id)).json?.code === "MESSAGE_EMAILED", "A reply the customer got can't be deleted");
r = await support("DELETE", M + "/" + current.messages[1].id);
ok(r.status === 200 && r.json.messages.length === 1 && r.json.needsReply === false, "A message written down by mistake can be deleted, and the ticket follows", r);
r = await support("POST", M, { from: "staff", text: "Called her about the colour", send: false });
ok(r.status === 201 && r.json.messages.at(-1).email === null && (await owner("GET", "/marketing/emails?kind=support_reply")).json?.total === 1, "A reply given another way is saved without an email", r);

const stale = (await support("GET", T + "/" + ticket.id)).json;
await support("PUT", T + "/" + ticket.id, { subject: stale.subject, message: "Got S, asked for M in blue", orderId: null, updatedAt: stale.updatedAt });
r = await support("POST", M, { from: "staff", text: "All sorted, closing this.", close: true, updatedAt: stale.updatedAt });
ok(r.json?.code === "TICKET_CHANGED" && (await support("GET", T + "/" + ticket.id)).json.messages.length === stale.messages.length && (await owner("GET", "/marketing/emails?kind=support_reply")).json?.total === 1, "Send and close on top of someone else's change sends nothing", r);
ok((await support("POST", M, { from: "staff", text: "All sorted.", close: true })).status === 400, "Closing needs the version on screen");
current = (await support("GET", T + "/" + ticket.id)).json;
r = await support("POST", M, { from: "staff", text: "All sorted, closing this.", close: true, updatedAt: current.updatedAt });
ok(r.status === 201 && r.json.status === "closed" && r.json.closedAt && (await owner("GET", "/marketing/emails?kind=support_reply")).json?.total === 2, "A reply can be sent and the ticket closed in one step", r);
r = await support("POST", M, { from: "customer", text: "One more thing" });
ok(r.json?.status === "open" && r.json.closedAt === null && r.json.needsReply, "A customer who writes again reopens the ticket", r);
ticket = r.json;

const cleo = (await owner("POST", "/customers", { name: "Cleo Diaz", phone: "+63 917 555 0100" })).json;
const phoneOnly = (await support("POST", T, { customerId: cleo.id, subject: "Gift wrap?", message: "Called to ask" })).json;
r = await support("POST", T + "/" + phoneOnly.id + "/messages", { from: "staff", text: "Yes, for free" });
ok(r.json?.code === "NO_ADDRESS", "A reply can't be emailed to a customer without an address", r);
ok((await support("POST", T + "/" + phoneOnly.id + "/messages", { from: "staff", text: "Yes, for free", send: false })).status === 201, "But it can be saved");

r = await owner("GET", "/marketing/templates");
const replyTemplate = r.json?.find((x) => x.key === "support_reply");
ok(replyTemplate?.builtIn && replyTemplate.enabled, "The Support reply email comes with the back office, switched on", replyTemplate);
ok((await owner("PUT", "/marketing/templates/support_reply/enabled", { enabled: false })).json?.code === "NOT_POSSIBLE" && (await owner("POST", "/marketing/templates", { name: "Second reply", trigger: "support_reply" })).status === 400, "It can't be switched off or added twice");

// --- Canned replies ---
const R = "/support/replies";
r = await support("POST", R, { title: " Where is my parcel? ", text: "Hi {{first_name}}, your order {{order_number}} left today." });
const canned = r.json;
ok(r.status === 201 && canned.title === "Where is my parcel?" && canned.createdBy === "Sam Support", "A canned reply can be added", r);
ok((await owner("POST", R, { title: "WHERE IS MY PARCEL?", text: "x" })).json?.code === "TITLE_TAKEN" && (await owner("POST", R, { title: "", text: "x" })).status === 400, "Titles are needed and can't be used twice");
await owner("POST", R, { title: "Returns", text: "You have 30 days." });
ok((await support("GET", R)).json?.map((x) => x.title).join() === "Returns,Where is my parcel?", "They are listed by title");
r = await owner("PUT", R + "/" + canned.id, { title: "Parcel", text: canned.text, updatedAt: canned.updatedAt });
ok(r.status === 200 && r.json.title === "Parcel", "A canned reply can be changed", r);
ok((await support("PUT", R + "/" + canned.id, { title: "Old", text: "x", updatedAt: canned.updatedAt })).json?.code === "REPLY_CHANGED", "A change on top of someone else's is refused");
ok((await support("DELETE", R + "/" + canned.id)).status === 204 && (await support("GET", R)).json?.length === 1 && (await support("DELETE", R + "/" + canned.id)).status === 404, "A canned reply can be deleted");

// --- Permissions ---
const calls = [["GET", T], ["GET", T + "/stats"], ["GET", T + "/" + ticket.id], ["POST", T, {}], ["PUT", T + "/" + ticket.id, {}], ["POST", T + "/" + ticket.id + "/closed", {}], ["POST", T + "/" + ticket.id + "/reopened", {}], ["POST", T + "/" + ticket.id + "/notes", {}], ["POST", T + "/" + ticket.id + "/messages", { from: "customer", text: "x" }], ["GET", "/support/replies"], ["POST", "/support/replies", { title: "x", text: "x" }]];
for (const [who, name] of [[editor, "catalog editor"], [marketer, "marketer"]]) ok((await Promise.all(calls.map((c) => who(...c)))).every((x) => x.status === 403), "A " + name + " gets nothing");
ok((await fetch(API + "/api" + T)).status === 401, "Signed-out visitors see nothing");
ok(!("openTickets" in (await owner("GET", "/dashboard/summary")).json), "The dashboard has no made-up tickets");

// --- GDPR ---
r = (await owner("GET", "/customers/" + ana.id + "/export")).json;
ok(r.tickets?.[0]?.conversation.length === ticket.messages.length && r.tickets[0].conversation[0].from === "store" && r.emails.some((e) => e.subject === "Re: Wrong size and colour [T-101]"), "The data export has the conversation and the replies emailed", r.tickets);
ok(r.tickets?.length === 1 && r.tickets[0].number === "T-101" && r.tickets[0].notes[0].text === "Sent a new one" && !JSON.stringify(r.tickets).includes("Sam"), "The data export has the tickets, without who on the staff wrote what", r.tickets);
await owner("POST", "/orders/" + anaOrder.id + "/cancelled", { updatedAt: anaOrder.updatedAt });
ok((await owner("DELETE", "/customers/" + ana.id)).status === 204 && (await support("GET", T + "/" + ticket.id)).status === 404 && (await find("")).total === 2, "Deleting a customer deletes their tickets, and only theirs");
r = await owner("GET", "/marketing/emails/" + replyEmail.id);
// Sent ones keep their dates without who got them or what they said; one still waiting is never sent.
ok(r.status === 404 || (r.json.toEmail === null && r.json.html === null && r.json.ticketId === null), "And the replies emailed to them", r);

// --- Audit log ---
r = await owner("GET", "/audit-logs?pageSize=100");
const text = r.text;
for (const action of ["TICKET_CREATED", "TICKET_UPDATED", "TICKET_CLOSED", "TICKET_REOPENED", "TICKET_NOTE_ADDED", "TICKET_NOTE_DELETED", "TICKET_REPLIED", "TICKET_CUSTOMER_MESSAGE_ADDED", "TICKET_MESSAGE_DELETED", "CANNED_REPLY_CREATED", "CANNED_REPLY_UPDATED", "CANNED_REPLY_DELETED"]) ok(text.includes('"' + action + '"'), "The audit log has " + action);
ok(!text.includes("Wrong size") && !text.includes("right size"), "The audit log doesn't repeat what was asked or answered");

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
