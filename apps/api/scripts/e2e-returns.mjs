// End-to-end check of returns (RMA): starting one, what can come back, approving, rejecting, cancelling, receiving with
// stock, closing with a refund, exchange or store credit, the order following, emails, notes, tickets, permissions,
// GDPR export and delete, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-returns.mjs
// Expects no customers, orders, products, tickets or returns, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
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

const R = "/support/returns";
const step = (who, x, name, body = {}) => who("POST", `${R}/${x.id}/${name}`, { updatedAt: x.updatedAt, ...body });
const orderStep = (o, name, body = {}) => owner("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body });
const stockOf = async (product) => (await owner("GET", `/catalog/products/${product.id}`)).json.variants.map((v) => v.stock);
const getOrder = async (o) => (await owner("GET", `/orders/${o.id}`)).json;
const getReturn = async (x) => (await support("GET", `${R}/${x.id}`)).json;

// --- Who buys, and what ---
const person = async (name, email) => (await owner("POST", "/customers", { name, email })).json;
const ana = await person("Ana Reyes", "ana@example.com");
const ben = await person("Ben Ortiz", "ben@example.com");
const mug = (await owner("POST", "/catalog/products", { title: "Mug", status: "live", options: [], variants: [{ sku: "MUG", optionValues: [], price: "10", stock: 50 }] })).json;
const tee = (await owner("POST", "/catalog/products", { title: "Tee", status: "live", options: [{ name: "Size", values: ["M"] }], variants: [{ sku: "TEE-M", optionValues: ["M"], price: "20", stock: 30 }] })).json;
const address = { recipient: "", line1: "120 Congress Avenue", line2: "", city: "Austin", region: "TX", postalCode: "78701", country: "US" };
async function orderFor(c, items, { ship = true, pay = true } = {}) {
  let o = (await owner("POST", "/orders", { customerId: c.id, name: c.name, email: c.email, phone: "", shippingAddress: address, items, shippingCost: "5", discount: "0" })).json;
  if (pay) o = (await orderStep(o, "paid", { method: "Card" })).json;
  if (ship) o = (await orderStep(o, "shipped", { carrier: "UPS", trackingNumber: "1Z999" })).json;
  return o;
}
const mugs = (n) => ({ variantId: mug.variants[0].id, quantity: n, unitPrice: "10.00" });
const tees = (n) => ({ variantId: tee.variants[0].id, quantity: n, unitPrice: "20.00" });
let order = await orderFor(ana, [mugs(2), tees(1)]);
const [mugLine, teeLine] = order.items;
const waiting = await orderFor(ana, [mugs(1)], { ship: false, pay: false });
const benOrder = await orderFor(ben, [mugs(1)]);
const stockBefore = { mug: (await stockOf(mug))[0], tee: (await stockOf(tee))[0] };

// --- What can come back ---
r = await support("GET", `${R}/returnable/${order.id}`);
ok(r.status === 200 && r.json.closed === null && r.json.items.map((i) => i.returnable).join() === "2,1", "An order that left can come back in full", r.json);
r = await support("GET", `${R}/returnable/${waiting.id}`);
ok(r.json?.closed?.includes("hasn't left yet"), "An order that hasn't left can't come back", r.json);

// --- Starting one ---
const start = (who, body) => who("POST", R, { orderId: order.id, customerNote: "", ...body });
r = await start(support, { customerNote: "The mug was chipped, and the tee is too big", items: [{ orderItemId: mugLine.id, quantity: 1, reason: "damaged" }, { orderItemId: teeLine.id, quantity: 1, reason: "wrong_size" }] });
let ret = r.json;
ok(r.status === 201 && ret.number === 1001 && ret.status === "requested" && ret.createdBy === "Sam Support" && ret.customer.email === "ana@example.com", "A support agent can start a return, and the first is RMA-1001", r);
ok(ret.items.length === 2 && ret.items[0].reason === "damaged" && ret.items[0].received === null && ret.suggestedRefund === "30.00" && ret.order.number === order.number, "It lists what comes back, why, and what it is worth", ret);
const refused = async (body, code, label, status = 409) => { const x = await start(owner, body); ok(x.status === status && (!code || x.json?.code === code), label, x); };
await refused({ items: [] }, "VALIDATION_ERROR", "A return needs at least one product", 400);
await refused({ items: [{ orderItemId: mugLine.id, quantity: 2, reason: "damaged" }] }, "NOT_RETURNABLE", "Units already in a return can't come back twice");
await refused({ items: [{ orderItemId: benOrder.items[0].id, quantity: 1, reason: "damaged" }] }, "NOT_IN_ORDER", "A product from another order is refused", 400);
await refused({ items: [{ orderItemId: mugLine.id, quantity: 1, reason: "nope" }] }, "VALIDATION_ERROR", "A return needs a reason", 400);
await refused({ items: [{ orderItemId: mugLine.id, quantity: 1, reason: "damaged" }, { orderItemId: mugLine.id, quantity: 1, reason: "damaged" }] }, "VALIDATION_ERROR", "A product can't be listed twice", 400);
ok((await support("POST", R, { orderId: waiting.id, items: [{ orderItemId: waiting.items[0].id, quantity: 1, reason: "damaged" }] })).json?.code === "NOT_POSSIBLE", "Nothing comes back from an order that hasn't left");
const benTicket = (await support("POST", "/support/tickets", { customerId: ben.id, subject: "Broken", message: "Help" })).json;
await refused({ ticketId: benTicket.id, items: [{ orderItemId: mugLine.id, quantity: 1, reason: "damaged" }] }, "TICKET_NOT_THEIRS", "Someone else's ticket can't be linked");
ok((await support("GET", `${R}/returnable/${order.id}`)).json?.items.map((i) => i.returnable).join() === "1,0", "What is in a return can't come back again");

// --- On the order ---
order = await getOrder(order);
ok(order.returns?.length === 1 && order.returns[0].number === 1001 && order.returns[0].status === "requested", "The order shows its return", order.returns);
ok((await orderStep(order, "returned", { restock: true })).json?.message?.includes("RMA-1001"), "The whole order can't be marked as returned while it has a return");

// --- List ---
const find = async (q) => (await support("GET", `${R}?${q}`)).json;
ok((await find("q=RMA-1001")).total === 1 && (await find(`q=%23${order.number}`)).total === 1 && (await find("q=ana")).total === 1 && (await find("q=ben")).total === 0, "Returns can be found by number, order number and customer");
ok((await find("status=open")).total === 1 && (await find("status=requested")).total === 1 && (await find("status=closed")).total === 0 && (await support("GET", `${R}?status=nope`)).status === 400, "Returns can be filtered by status");
r = (await support("GET", `${R}/stats`)).json;
ok(r?.requested === 1 && r.approved === 0 && r.last30Days.opened === 1 && r.reasons90Days.length === 2 && r.reasons90Days.every((x) => x.units === 1), "The numbers above the list add up", r);

// --- Emails switched on ---
for (const key of ["return_approved", "return_rejected", "return_received", "return_closed"]) {
  r = await owner("PUT", `/marketing/templates/${key}/enabled`, { enabled: true });
  ok(r.json?.enabled === true, `${key} comes with the back office and can be switched on`, r);
}
r = await owner("GET", "/marketing/templates/return_approved");
ok(r.json?.fields?.some((f) => f.key === "return_number") && r.json.fields.some((f) => f.key === "order_number"), "Return emails have the return's fields and the order's", r.json?.fields);
const closedText = (await owner("GET", "/marketing/templates/return_closed")).json?.published;
r = await owner("POST", "/marketing/templates/return_closed/preview", closedText);
ok(r.status === 200 && r.json.subject === "Your return RMA-1001 is complete" && r.json.html.includes("Canvas tote") && r.json.html.includes("Refund") && r.json.problems.length === 0, "A return email can be previewed with a made-up return", r.json?.problems);
const emails = async (kind) => (await owner("GET", `/marketing/emails?kind=${kind}`)).json;

// --- Approving ---
const first = ret;
r = await step(support, ret, "approved", { note: "Use the prepaid USPS label we sent.", carrier: "USPS", trackingNumber: "9400 1000" });
ret = r.json;
ok(r.status < 300 && ret.status === "approved" && ret.approvedAt && ret.carrier === "USPS" && ret.decisionNote === "Use the prepaid USPS label we sent.", "A return can be approved with instructions and a return label", r);
ok((await step(support, ret, "approved")).json?.code === "NOT_POSSIBLE" && (await step(owner, first, "cancelled")).json?.code === "RETURN_CHANGED", "It can't be approved twice, nor changed on top of someone else's change");
let mail = (await emails("return_approved"))?.items[0];
ok(mail?.orderId === order.id && mail.subject === "Your return RMA-1001 is approved", "Approving emails the customer", mail);
const opened = (await owner("GET", `/marketing/emails/${mail?.id}`)).json;
ok(opened?.html?.includes("prepaid USPS label") && opened.html.includes("9400 1000") && opened.html.includes("Mug") && opened.html.includes("Hello Ana Reyes"), "The email has the instructions and the products", opened?.html?.slice(0, 300));

r = await support("PUT", `${R}/${ret.id}`, { updatedAt: ret.updatedAt, customerNote: ret.customerNote, carrier: "USPS", trackingNumber: "9400 2000" });
ok(r.status === 200 && r.json.trackingNumber === "9400 2000", "The tracking number can be changed", r);
ret = r.json;

// --- Notes ---
r = await support("POST", `${R}/${ret.id}/notes`, { text: "Label emailed" });
ok(r.status === 201 && r.json.author === "Sam Support" && (await getReturn(ret)).updatedAt === ret.updatedAt, "A note shows who wrote it, and doesn't clash with someone changing the return", r);
const typo = (await support("POST", `${R}/${ret.id}/notes`, { text: "Typo" })).json;
ok((await support("DELETE", `${R}/${ret.id}/notes/${typo.id}`)).status === 204 && (await getReturn(ret)).notes.length === 1 && (await support("DELETE", `${R}/${ret.id}/notes/${typo.id}`)).status === 404, "A note can be deleted");

// --- Receiving ---
const counts = (mugCounts, teeCounts) => ({ items: [{ id: ret.items[0].id, ...mugCounts }, { id: ret.items[1].id, ...teeCounts }] });
ok((await step(support, ret, "received", counts({ received: 2, restocked: 0 }, { received: 1, restocked: 1 }))).status === 400, "More can't arrive than was to come back");
ok((await step(support, ret, "received", counts({ received: 1, restocked: 1 }, { received: 0, restocked: 1 }))).status === 400, "Only what arrived can go back in stock");
ok((await step(support, ret, "received", counts({ received: 0, restocked: 0 }, { received: 0, restocked: 0 }))).json?.message?.includes("Cancel the return"), "Nothing arriving is refused");
ok((await step(support, ret, "received", { items: [{ id: ret.items[0].id, received: 1, restocked: 0 }] })).json?.code === "RETURN_CHANGED", "Every line has to be counted");
r = await step(support, ret, "received", counts({ received: 1, restocked: 0 }, { received: 1, restocked: 1 }));
ret = r.json;
ok(r.status < 300 && ret.status === "received" && ret.receivedAt && ret.items[0].received === 1 && ret.items[0].restocked === 0 && ret.items[1].restocked === 1, "A return can be received, with what goes back in stock", r);
const stockNow = { mug: (await stockOf(mug))[0], tee: (await stockOf(tee))[0] };
ok(stockNow.mug === stockBefore.mug && stockNow.tee === stockBefore.tee + 1, "Only what can be sold again is back in stock", { stockBefore, stockNow });
r = await owner("GET", `/catalog/inventory/${tee.variants[0].id}/history`);
ok(r.status === 200 && JSON.stringify(r.json).includes("RMA-1001"), "The stock history says which return it was", r.json && JSON.stringify(r.json).slice(0, 300));
ok((await getOrder(order)).fulfilment === "shipped", "The order stays shipped while part of it is still out");
ok((await emails("return_received"))?.total === 1, "Receiving emails the customer");

// --- Closing with a refund ---
ok((await step(support, ret, "closed", { resolution: "refund" })).status === 400, "A refund needs an amount");
ok((await step(support, ret, "closed", { resolution: "exchange", refundAmount: "5" })).status === 400, "Only a refund has an amount");
ok((await step(support, ret, "closed", { resolution: "refund", refundAmount: "999" })).json?.message?.includes("You can refund up to"), "No more than the order's refundable amount");
ok((await getReturn(ret)).status === "received", "A refused refund closes nothing");
r = await step(support, ret, "closed", { resolution: "refund", refundAmount: ret.suggestedRefund });
ret = r.json;
ok(r.status < 300 && ret.status === "closed" && ret.resolution === "refund" && ret.refund?.amount === "30.00" && ret.order.refundable === "15.00", "A return can be closed with a refund", r);
order = await getOrder(order);
ok(order.payment === "partially_refunded" && order.refundedTotal === "30.00" && order.refunds[0].reason === "Return RMA-1001", "The refund is recorded on the order", order);
mail = (await emails("return_closed"))?.items[0];
const closedMail = (await owner("GET", `/marketing/emails/${mail?.id}`)).json;
ok(closedMail?.html?.includes("$30.00") && closedMail.html.includes("Refund"), "Closing emails the customer what was refunded", closedMail?.html?.slice(0, 300));
ok((await step(support, ret, "closed", { resolution: "none" })).json?.code === "NOT_POSSIBLE" && (await support("PUT", `${R}/${ret.id}`, { updatedAt: ret.updatedAt, customerNote: "x" })).json?.code === "NOT_POSSIBLE", "A closed return stays as it is");

// --- The rest comes back: the order is returned ---
r = await start(support, { items: [{ orderItemId: mugLine.id, quantity: 1, reason: "changed_mind" }] });
let second = r.json;
ok(r.status === 201 && second.number === 1002, "What is left can come back in a second return", r);
second = (await step(support, second, "received", { items: [{ id: second.items[0].id, received: 1, restocked: 1 }] })).json;
order = await getOrder(order);
ok(second.status === "received" && order.fulfilment === "returned" && order.returnedAt, "Once every unit came back, the order is returned", order);
ok((await stockOf(mug))[0] === stockBefore.mug + 1, "And the mug that can be sold again is back in stock");
second = (await step(support, second, "closed", { resolution: "exchange", note: "Replacement sent as order #2001" })).json;
ok(second.status === "closed" && second.resolution === "exchange" && second.refund === null && second.resolutionNote === "Replacement sent as order #2001", "A return can be closed with an exchange");
ok((await support("GET", `${R}/returnable/${order.id}`)).json?.closed?.includes("returned in full") && (await start(owner, { items: [{ orderItemId: teeLine.id, quantity: 1, reason: "other" }] })).json?.code === "NOT_POSSIBLE", "Nothing more comes back from a returned order");

// --- Rejecting, cancelling, settling without the products ---
const other = await orderFor(ana, [mugs(3)]);
const ticket = (await support("POST", "/support/tickets", { customerId: ana.id, subject: "Mugs", message: "Can I send them back?", orderId: other.id })).json;
const startOther = async (n, reason = "changed_mind") => (await support("POST", R, { orderId: other.id, ticketId: ticket.id, items: [{ orderItemId: other.items[0].id, quantity: n, reason }] })).json;
let rejected = await startOther(3);
ok(rejected.ticket?.id === ticket.id, "A return can come from a ticket about the order", rejected);
ok((await support("GET", `/support/tickets/${ticket.id}`)).json?.returns?.[0]?.number === rejected.number, "The ticket shows its returns");
rejected = (await step(support, rejected, "rejected", { note: "This was bought more than 30 days ago." })).json;
ok(rejected.status === "rejected" && rejected.rejectedAt && (await emails("return_rejected"))?.total === 1, "A return can be rejected, and the customer is told", rejected);
ok((await step(support, rejected, "received", { items: [{ id: rejected.items[0].id, received: 1, restocked: 1 }] })).json?.code === "NOT_POSSIBLE", "A rejected return can't be received");
let cancelled = await startOther(3);
ok(cancelled.number && cancelled.items[0].quantity === 3, "Products of a rejected return can come back in another one");
cancelled = (await step(support, cancelled, "cancelled")).json;
ok(cancelled.status === "cancelled" && cancelled.cancelledAt, "A return can be cancelled");
let kept = await startOther(1, "damaged");
const beforeKept = (await stockOf(mug))[0];
kept = (await step(support, kept, "closed", { resolution: "store_credit", note: "Use code SORRY10 for $10 off" })).json;
ok(kept.status === "closed" && kept.resolution === "store_credit" && kept.receivedAt === null && (await stockOf(mug))[0] === beforeKept, "A return can be settled without the products coming back", kept);
ok((await support("GET", `${R}/returnable/${other.id}`)).json?.items[0].returnable === 2, "What the customer kept counts as returned");

// --- Permissions ---
const calls = [["GET", R], ["GET", `${R}/stats`], ["GET", `${R}/${ret.id}`], ["GET", `${R}/returnable/${order.id}`], ["POST", R, {}], ["PUT", `${R}/${ret.id}`, {}], ["POST", `${R}/${ret.id}/approved`, {}], ["POST", `${R}/${ret.id}/received`, {}], ["POST", `${R}/${ret.id}/closed`, {}], ["POST", `${R}/${ret.id}/notes`, { text: "x" }]];
for (const [who, name] of [[editor, "catalog editor"], [marketer, "marketer"]]) ok((await Promise.all(calls.map((c) => who(...c)))).every((x) => x.status === 403), "A " + name + " gets nothing");
ok((await fetch(API + "/api" + R)).status === 401, "Signed-out visitors see nothing");

// --- GDPR ---
let open = await startOther(1);
await orderStep(await getOrder(waiting), "cancelled");
await orderStep(await getOrder(other), "delivered");
ok((await owner("DELETE", `/customers/${ana.id}`)).json?.code === "CUSTOMER_HAS_OPEN_RETURNS", "A customer with an open return can't be deleted, even once their orders are settled");
r = (await owner("GET", `/customers/${ana.id}/export`)).json;
ok(r.returns?.length === 6 && r.returns[0].number === "RMA-1001" && r.returns[0].customerNote.includes("chipped") && r.returns[0].notes[0].text === "Label emailed" && !JSON.stringify(r.returns).includes("Sam"), "The data export has the returns, without who on the staff did what", r.returns);
ok(!JSON.stringify(r.orders).includes('"returns"'), "Orders in the export don't repeat them");
open = (await step(support, open, "cancelled")).json;
r = await owner("DELETE", `/customers/${ana.id}`);
ok(r.status === 204, "Once nothing is open, the customer can be deleted", r);
const erased = (await owner("GET", `${R}/${ret.id}`)).json;
ok(erased?.customerNote === null && erased.decisionNote === null && erased.trackingNumber === null && erased.notes.length === 0 && erased.customer.name === "Deleted customer" && erased.refund?.amount === "30.00", "Their returns stay for the accounts, without anything about them", erased);

// --- Audit log ---
r = await owner("GET", "/audit-logs?pageSize=100");
const text = r.text;
for (const action of ["RETURN_CREATED", "RETURN_UPDATED", "RETURN_APPROVED", "RETURN_REJECTED", "RETURN_RECEIVED", "RETURN_CLOSED", "RETURN_CANCELLED", "RETURN_NOTE_ADDED", "RETURN_NOTE_DELETED"]) ok(text.includes('"' + action + '"'), "The audit log has " + action);
ok(!text.includes("chipped") && !text.includes("30 days ago"), "The audit log doesn't repeat what the customer or staff wrote");

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
