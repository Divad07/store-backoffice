// End-to-end check of support tickets: adding, search, editing, closing, notes, permissions, GDPR export and delete, audit log.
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

// --- Permissions ---
const calls = [["GET", T], ["GET", T + "/stats"], ["GET", T + "/" + ticket.id], ["POST", T, {}], ["PUT", T + "/" + ticket.id, {}], ["POST", T + "/" + ticket.id + "/closed", {}], ["POST", T + "/" + ticket.id + "/reopened", {}], ["POST", T + "/" + ticket.id + "/notes", {}]];
for (const [who, name] of [[editor, "catalog editor"], [marketer, "marketer"]]) ok((await Promise.all(calls.map((c) => who(...c)))).every((x) => x.status === 403), "A " + name + " gets nothing");
ok((await fetch(API + "/api" + T)).status === 401, "Signed-out visitors see nothing");
ok(!("openTickets" in (await owner("GET", "/dashboard/summary")).json), "The dashboard has no made-up tickets");

// --- GDPR ---
r = (await owner("GET", "/customers/" + ana.id + "/export")).json;
ok(r.tickets?.length === 1 && r.tickets[0].number === "T-101" && r.tickets[0].notes[0].text === "Sent a new one" && !JSON.stringify(r.tickets).includes("Sam"), "The data export has the tickets, without who on the staff wrote what", r.tickets);
await owner("POST", "/orders/" + anaOrder.id + "/cancelled", { updatedAt: anaOrder.updatedAt });
ok((await owner("DELETE", "/customers/" + ana.id)).status === 204 && (await support("GET", T + "/" + ticket.id)).status === 404 && (await find("")).total === 1, "Deleting a customer deletes their tickets, and only theirs");

// --- Audit log ---
r = await owner("GET", "/audit-logs?pageSize=100");
const text = r.text;
for (const action of ["TICKET_CREATED", "TICKET_UPDATED", "TICKET_CLOSED", "TICKET_REOPENED", "TICKET_NOTE_ADDED", "TICKET_NOTE_DELETED"]) ok(text.includes('"' + action + '"'), "The audit log has " + action);
ok(!text.includes("Wrong size"), "The audit log doesn't repeat what was asked");

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
