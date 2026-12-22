// End-to-end check of orders: placing, stock, payment, shipping, refunds, returns, cancelling, search, permissions, dashboard, GDPR, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-orders.mjs
// Expects no orders or products, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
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

// --- Something to sell ---
const product = (title, status, variants, options = []) => owner("POST", "/catalog/products", { title, status, options, variants });
r = await product("Tee", "live", [{ sku: "TEE-S", optionValues: ["S"], price: "19.99", stock: 10 }, { sku: "TEE-M", optionValues: ["M"], price: "19.99", stock: 1 }], [{ name: "Size", values: ["S", "M"] }]);
const tee = r.json;
ok(r.status === 201, "A live product is ready", r);
const mug = (await product("Mug", "live", [{ sku: "MUG", optionValues: [], price: "0.10", stock: 100 }])).json;
const draft = (await product("Secret", "draft", [{ sku: "SECRET", optionValues: [], price: "5", stock: 5 }])).json;
const [teeS, teeM] = tee.variants;
const stock = async (p, i = 0) => (await owner("GET", `/catalog/products/${p.id}`)).json.variants[i].stock;

r = await support("GET", "/orders/products?q=tee");
ok(r.json?.length === 2 && r.json[0].price === "19.99" && r.json[0].stock === 10, "Products can be found by name", r);
ok((await support("GET", "/orders/products?q=secret")).json?.length === 0, "Drafts can't be ordered");

// --- Placing ---
const ana = (await owner("POST", "/customers", { name: "Ana Reyes", email: "ana@example.com", phone: "+1 512 555 0147" })).json;
const address = { line1: "120 Congress Ave", city: "Austin", country: "us" };
const base = { name: "Ana Reyes", email: "ANA@example.com", phone: "", shippingAddress: address };
const teeLine = { variantId: teeS.id, quantity: 2, unitPrice: "19.99" };
const mugLine = { variantId: mug.variants[0].id, quantity: 3, unitPrice: "0.10" };
r = await support("POST", "/orders", { ...base, items: [teeLine, mugLine], shippingCost: "5", discount: "1.28" });
let order = r.json;
ok(r.status === 201 && order.number === 1001, "A support agent can place an order, and the first is #1001", r);
ok(order.subtotal === "40.28" && order.total === "44.00", "The total adds up exactly", order);
ok(order.payment === "pending" && order.fulfilment === "unfulfilled" && order.shippingAddress.country === "US", "It starts as not paid and not sent", order);
ok(order.customerId === ana.id, "A known email address links the customer", order);
ok((await stock(tee)) === 8 && (await stock(mug)) === 97, "Stock goes down");

const refused = async (body, code, label) => {
  const x = await owner("POST", "/orders", { ...base, items: [teeLine], ...body });
  ok(x.status >= 400 && x.status < 500 && x.json?.code === code, label, x);
};
await refused({ items: [] }, "VALIDATION_ERROR", "An order needs a product");
await refused({ items: [teeLine, teeLine] }, "VALIDATION_ERROR", "The same product can't be listed twice");
await refused({ items: [{ ...teeLine, quantity: 1.5 }] }, "VALIDATION_ERROR", "Half a product is refused");
await refused({ items: [{ ...teeLine, quantity: -1 }] }, "VALIDATION_ERROR", "A negative quantity is refused");
await refused({ name: "" }, "VALIDATION_ERROR", "An order needs a name");
await refused({ email: "", phone: "" }, "VALIDATION_ERROR", "An order needs an email address or a phone number");
await refused({ shippingAddress: { ...address, city: "" } }, "VALIDATION_ERROR", "An address needs a city");
await refused({ shippingCost: "-5" }, "VALIDATION_ERROR", "A negative shipping cost is refused");
await refused({ discount: "1000" }, "DISCOUNT_TOO_HIGH", "A discount above the total is refused");
await refused({ items: [{ ...teeLine, unitPrice: "1.00" }] }, "PRICE_CHANGED", "A price other than the catalog's is refused");
await refused({ items: [{ variantId: draft.variants[0].id, quantity: 1, unitPrice: "5" }] }, "PRODUCT_UNAVAILABLE", "A draft product is refused");
await refused({ items: [{ ...mugLine, quantity: 1 }, { ...teeLine, quantity: 9 }] }, "OUT_OF_STOCK", "More than the stock is refused");
await refused({ customerId: "nope" }, "CUSTOMER_NOT_FOUND", "An unknown customer is refused");
ok((await stock(tee)) === 8 && (await stock(mug)) === 97, "A refused order takes no stock at all");

const lastOne = { ...base, name: "Ben Ortiz", email: "", phone: "(737) 555-0000", shippingAddress: null, items: [{ variantId: teeM.id, quantity: 1, unitPrice: "19.99" }] };
const race = await Promise.all([1, 2, 3, 4].map(() => owner("POST", "/orders", lastOne)));
ok(race.filter((x) => x.status === 201).length === 1 && race.filter((x) => x.json?.code === "OUT_OF_STOCK").length === 3 && (await stock(tee, 1)) === 0, "Four people selling the last one at once makes one order", race.map((x) => [x.status, x.json?.code]));
const ben = race.find((x) => x.status === 201).json;
ok(ben.customerId === null && ben.shippingAddress === null, "An order can be for someone new who picks it up", ben);
const crossing = await Promise.all(Array.from({ length: 6 }, (_, i) => owner("POST", "/orders", { ...base, channel: ["instagram", "phone", "phone"][i] ?? "online_store", items: i % 2 ? [{ ...teeLine, quantity: 1 }, { ...mugLine, quantity: 1 }] : [{ ...mugLine, quantity: 1 }, { ...teeLine, quantity: 1 }] })));
ok(crossing.every((x) => x.status === 201) && (await stock(tee)) === 2, "Orders for the same products at once don't block each other", crossing.map((x) => x.status));

r = await owner("PUT", `/catalog/products/${tee.id}`, tee);
ok(r.status === 409 && r.json?.code === "PRODUCT_CHANGED", "A product screen opened before the sale can't put the old stock back", r);

// --- Steps ---
const step = (who, o, name, body = {}) => who("POST", `/orders/${o.id}/${name}`, { updatedAt: o.updatedAt, ...body });
ok((await step(owner, order, "refunds", { amount: "1" })).json?.code === "NOT_POSSIBLE", "An unpaid order can't be refunded");
ok((await step(owner, order, "delivered")).json?.code === "NOT_POSSIBLE", "An order with an address must ship before it is delivered");
const opened = order;
r = await step(support, order, "paid", { method: "Bank transfer" });
order = r.json;
ok(r.status === 201 && order.payment === "paid" && order.paymentMethod === "Bank transfer" && order.paidAt, "An order can be marked as paid", r);
ok((await step(owner, opened, "shipped")).json?.code === "ORDER_CHANGED", "Acting on an order someone else just changed is refused");
ok((await step(owner, order, "paid")).json?.code === "NOT_POSSIBLE", "An order can't be paid twice");
ok((await step(owner, order, "cancelled")).json?.code === "NOT_POSSIBLE", "A paid order must be refunded before it is cancelled");
order = (await step(owner, order, "shipped", { carrier: "UPS", trackingNumber: "T-1" })).json;
ok(order.fulfilment === "shipped" && order.carrier === "UPS" && order.trackingNumber === "T-1", "An order can be shipped with a tracking number", order);
ok((await step(owner, order, "refunds", { amount: "44.01" })).json?.code === "NOT_POSSIBLE" && (await step(owner, order, "refunds", { amount: "0" })).json?.code === "NOT_POSSIBLE", "A refund can't be more than was paid, or nothing");
const twice = await Promise.all([1, 2].map(() => step(owner, order, "refunds", { amount: "10", reason: "Late delivery" })));
ok(twice.filter((x) => x.status === 201).length === 1 && twice.filter((x) => x.status === 409).length === 1, "Pressing Refund twice refunds once", twice.map((x) => [x.status, x.json?.code]));
order = twice.find((x) => x.status === 201).json;
ok(order.payment === "partially_refunded" && order.refundedTotal === "10.00" && order.refundable === "34.00" && order.refunds.length === 1, "A part refund leaves the rest", order);
order = (await step(owner, order, "delivered")).json;
ok(order.fulfilment === "delivered" && order.deliveredAt, "A shipped order can be delivered", order);
const beforeReturn = await stock(tee);
order = (await step(owner, order, "returned", { restock: true })).json;
ok(order.fulfilment === "returned" && (await stock(tee)) === beforeReturn + 2, "Returned products go back in stock when asked", order);
order = (await step(owner, order, "refunds", { amount: "34" })).json;
ok(order.payment === "refunded" && order.refundable === "0.00", "Refunding the rest makes it refunded", order);

r = await step(owner, ben, "cancelled");
ok(r.json?.fulfilment === "cancelled" && (await stock(tee, 1)) === 1, "Cancelling puts the stock back", r);
ok((await step(owner, r.json, "cancelled")).json?.code === "NOT_POSSIBLE" && (await stock(tee, 1)) === 1, "Cancelling twice doesn't add stock twice");
ok((await step(owner, r.json, "paid")).json?.code === "NOT_POSSIBLE", "A cancelled order can't be paid");

let pickup = (await owner("POST", "/orders", lastOne)).json;
ok((await step(owner, pickup, "shipped")).json?.code === "NOT_POSSIBLE", "A picked-up order isn't shipped");
pickup = (await step(owner, pickup, "delivered")).json;
pickup = (await step(owner, pickup, "returned", { restock: false })).json;
ok(pickup.fulfilment === "returned" && (await stock(tee, 1)) === 0, "Damaged returns can stay out of stock", pickup);

// --- Printing ---
const printIds = [order.id, ben.id, pickup.id].join(",");
r = await support("GET", `/orders/invoices?ids=${printIds}`);
const [invoice, benInvoice, pickupInvoice] = r.json?.orders ?? [];
ok(r.status === 200 && r.json.orders.length === 3 && invoice.number === 1001 && benInvoice.number === ben.number, "Invoices come back in the order asked for", r);
ok(invoice.subtotal === "40.28" && invoice.shippingCost === "5.00" && invoice.discount === "1.28" && invoice.total === "44.00" && invoice.items.length === 2, "An invoice carries the order's totals", invoice);
ok(invoice.items[0].unitPrice === "19.99" && invoice.items[0].quantity === 2 && invoice.items[0].lineTotal === "39.98", "Each invoice line has its price and amount", invoice?.items);
ok(invoice.billingAddress?.city === "Austin" && invoice.paymentMethod === "Bank transfer" && invoice.paidAt, "Without a billing address, the invoice bills the shipping address", invoice);
ok(invoice.payment === "refunded" && invoice.refunds.map((x) => x.amount).join() === "10.00,34.00" && invoice.refundedTotal === "44.00", "Refunds are on the invoice, oldest first", invoice?.refunds);
ok(benInvoice.cancelled === true && benInvoice.billingAddress === null && pickupInvoice.cancelled === false, "A cancelled order's invoice says so", benInvoice);
ok(!("note" in invoice) && !("notes" in invoice), "Staff notes stay off invoices", Object.keys(invoice ?? {}));

r = await support("GET", `/orders/shipping-labels?ids=${printIds}`);
ok(r.status === 200 && r.json.orders.length === 1 && r.json.orders[0].number === 1001, "Only orders that ship get a label", r);
ok(r.json?.skipped.join() === [ben.number, pickup.number].join(), "Picked-up and cancelled orders are listed as skipped", r.json?.skipped);
const label = r.json?.orders[0];
ok(label?.carrier === "UPS" && label.trackingNumber === "T-1" && label.units === 5 && label.shippingAddress.line1 === "120 Congress Ave", "A label has the address, carrier, tracking number and parcel size", label);
ok(typeof r.json?.store.name === "string" && Array.isArray(r.json.store.address), "Labels carry the store's return address", r.json?.store);

ok((await support("GET", "/orders/invoices")).status === 400 && (await support("GET", "/orders/shipping-labels?ids=")).status === 400, "Printing needs at least one order");
ok((await support("GET", "/orders/invoices?ids=nope")).json?.orders.length === 0, "Unknown orders print nothing");

// --- Finding ---
const find = async (query) => (await support("GET", `/orders?${query}`)).json;
ok((await find("q=%231001")).items[0].number === 1001 && (await find("q=1001")).total === 1, "Orders are found by number");
ok((await find("q=ortiz")).total === 2 && (await find(`q=${encodeURIComponent("+1 737")}`)).total === 0 && (await find("q=737-555")).total === 2, "Orders are found by name and phone number");
ok((await find("payment=refunded")).total === 1 && (await find("fulfilment=cancelled")).total === 1 && (await find("fulfilment=unfulfilled")).total === 6, "Orders can be filtered");
ok((await find("q=99999999999")).total === 0 && (await support("GET", "/orders?payment=nope")).status === 400, "Odd searches don't break the list");
const sorted = async (query, pick, compare) => {
  const up = (await find(`pageSize=100&sort=${query}&dir=asc`)).items.map(pick);
  const down = (await find(`pageSize=100&sort=${query}&dir=desc`)).items.map(pick);
  const inOrder = (list, sign) => list.every((v, i) => !i || sign * compare(list[i - 1], v) <= 0);
  return up.length > 2 && new Set(up).size > 1 && inOrder(up, 1) && inOrder(down, -1);
};
const PAYMENT_STEPS = ["pending", "paid", "partially_refunded", "refunded"];
const DELIVERY_STEPS = ["unfulfilled", "shipped", "delivered", "returned", "cancelled"];
ok(
  (await sorted("number", (o) => o.number, (a, b) => a - b)) &&
    (await sorted("placed", (o) => o.createdAt, (a, b) => a.localeCompare(b))) &&
    (await sorted("customer", (o) => o.customerName, (a, b) => a.localeCompare(b))) &&
    (await sorted("total", (o) => Number(o.total), (a, b) => a - b)) &&
    (await sorted("payment", (o) => PAYMENT_STEPS.indexOf(o.payment), (a, b) => a - b)) &&
    (await sorted("fulfilment", (o) => DELIVERY_STEPS.indexOf(o.fulfilment), (a, b) => a - b)),
  "Orders can be sorted by every column, both ways",
);
ok((await support("GET", "/orders?sort=nope")).status === 400 && (await support("GET", "/orders?sort=total&dir=up")).status === 400, "An unknown sort is refused");

// --- Notes ---
r = await support("POST", `/orders/${order.id}/notes`, { text: "Gift wrap" });
ok(r.status === 201 && r.json.author === "Sam Support", "A note shows who wrote it", r);
ok((await support("DELETE", `/orders/${pickup.id}/notes/${r.json.id}`)).status === 404, "A note can't be deleted through another order");

// --- Customer page and dashboard ---
const paid = (await step(owner, crossing[0].json, "paid")).json;
r = await support("GET", `/orders/by-customer/${ana.id}`);
ok(r.json?.count === 7 && r.json.lifetimeValue === paid.total && paid.total === "20.09", "Lifetime value is what was paid after refunds", r);
ok(["loyal", "champion"].includes(r.json?.rfm) && r.json.lastItems.length > 0 && r.json.lastItems.every((i) => i.title), "The customer page gets the RFM group and the products of the last order", r.json);
r = await support("GET", "/dashboard/summary");
const today = r.json?.salesByDay?.at(-1);
ok(r.json?.salesByDay?.length === 14 && today.orders === 8 && today.paidOrders === 2 && Math.abs(today.revenue - 64.09) < 0.001, "The dashboard counts today's orders and revenue", today);
ok(r.json?.recentOrders.length === 5 && r.json.recentOrders[0].id === pickup.id, "The dashboard shows the latest orders");
const byChannel = await Promise.all(["online_store", "instagram", "phone", "in_person"].map(async (c) => (await support("GET", `/dashboard/summary?channel=${c}`)).json));
const totalOf = (key) => byChannel.reduce((n, s) => n + s.salesByDay.at(-1)[key], 0);
ok(byChannel.every((s) => s.salesByDay.length === 14) && totalOf("orders") === today.orders && totalOf("paidOrders") === today.paidOrders && Math.abs(totalOf("revenue") - today.revenue) < 0.001, "The channels add up to all sales", byChannel.map((s) => s.salesByDay.at(-1)));
const [onlineToday, instagramToday, phoneToday, inPersonToday] = byChannel.map((s) => s.salesByDay.at(-1));
ok(onlineToday.orders === 5 && phoneToday.orders === 2 && phoneToday.revenue === 0 && inPersonToday.orders === 0 && instagramToday.orders === 1 && instagramToday.paidOrders === 1 && Math.abs(instagramToday.revenue - 20.09) < 0.001, "Each channel counts only its own orders", byChannel.map((s) => s.salesByDay.at(-1)));
ok(byChannel.every((s) => s.recentOrders[0].id === pickup.id), "A channel leaves the latest orders alone");
ok((await support("GET", "/dashboard/summary?channel=fax")).status === 400, "An unknown channel is refused");
r = await editor("GET", "/dashboard/summary");
ok(r.status === 200 && r.json.salesByDay === null && r.json.recentOrders.length === 0, "The dashboard hides sales from roles without orders or reports", r);
r = await marketer("GET", "/dashboard/summary");
ok(r.json?.salesByDay?.length === 14 && r.json.recentOrders.length === 0, "A role with reports sees revenue but not who bought", r);

// --- Permissions ---
const version = { updatedAt: order.updatedAt };
const calls = [["GET", "/orders"], ["GET", "/orders/products"], ["GET", `/orders/${order.id}`], ["GET", `/orders/by-customer/${ana.id}`], ["POST", "/orders", base],
  ...["packing-slips", "invoices", "shipping-labels"].map((p) => ["GET", `/orders/${p}?ids=${order.id}`]), ["POST", `/orders/${order.id}/notes`, { text: "No" }],
  ...["paid", "shipped", "delivered", "returned", "refunds", "cancelled"].map((s) => ["POST", `/orders/${order.id}/${s}`, version])];
const statuses = async (who) => (await Promise.all(calls.map((c) => who(...c)))).map((x) => x.status);
ok((await statuses(editor)).every((s) => s === 403) && (await statuses(marketer)).every((s) => s === 403), "Roles without access to orders get nothing");
ok((await fetch(`${API}/api/orders`)).status === 401, "Signed-out visitors see nothing");

// --- The catalog and customers change; orders don't ---
await owner("DELETE", `/catalog/products/${mug.id}`);
r = await owner("GET", `/orders/${order.id}`);
ok(r.json?.items.length === 2 && r.json.items[1].title === "Mug" && r.json.items[1].productId === null, "Deleting a product keeps it on old orders", r);
r = await support("GET", `/customers/${ana.id}/export`);
ok(r.json?.orders.length === 7 && r.json.orders[0].notes[0].text === "Gift wrap" && !r.text.includes("Sam Support") && !r.text.includes("Store Owner"), "The data export has the orders, without staff names", r.json?.orders?.[0]);
r = await owner("DELETE", `/customers/${ana.id}`);
ok(r.status === 409 && r.json?.code === "CUSTOMER_HAS_OPEN_ORDERS" && (await owner("GET", `/customers/${ana.id}`)).status === 200, "A customer with open orders can't be deleted", r);
for (const { json: o } of crossing) {
  const current = (await owner("GET", `/orders/${o.id}`)).json;
  const refunded = current.payment === "paid" ? (await step(owner, current, "refunds", { amount: current.refundable })).json : current;
  await step(owner, refunded, "cancelled");
}
ok((await owner("DELETE", `/customers/${ana.id}`)).status === 204, "Once they are closed, the customer can be deleted");
r = await owner("GET", `/orders/${order.id}`);
ok(r.json?.customerName === "Deleted customer" && r.json.total === "44.00" && !/ana|reyes|mabini|gift|late delivery|T-1"/i.test(r.text), "Their orders keep the amounts but nothing personal", r);

// --- Audit log ---
let log = "";
for (const action of ["ORDER_CREATED", "ORDER_PAID", "ORDER_SHIPPED", "ORDER_DELIVERED", "ORDER_RETURNED", "ORDER_REFUNDED", "ORDER_NOTE_ADDED"]) {
  r = await owner("GET", `/audit-logs?pageSize=100&action=${action}`);
  ok(r.json?.items.some((e) => e.targetId === order.id && e.metadata.number === 1001), `${action} is in the audit log`, r.json);
  log += r.text;
}
ok(!/reyes|mabini|ana@/i.test(log), "The audit log doesn't say who bought");

// --- The note beside the order, and its contact details ---
{
  const ben = (await owner("POST", "/customers", { name: "Ben Cruz", email: "ben@example.com" })).json;
  const cup = (await product("Cup", "live", [{ sku: "CUP", optionValues: [], price: "4", stock: 5 }])).json;
  const placed = (await support("POST", "/orders", { name: "Ben Cruz", email: "ben@example.com", shippingAddress: address, items: [{ variantId: cup.variants[0].id, quantity: 1, unitPrice: "4.00" }] })).json;
  const put = (o, what, body) => support("PUT", `/orders/${o.id}/${what}`, { updatedAt: o.updatedAt, ...body });
  let x = await put(placed, "note", { note: " Wrap the mug " });
  ok(x.status === 200 && x.json.note === "Wrap the mug", "An order keeps one note", x);
  const noted = x.json;
  ok((await put(placed, "note", { note: "Old" })).json?.code === "ORDER_CHANGED", "A note can't overwrite someone else's newer change");
  x = await put(noted, "contact", { name: "Ben C.", email: "ben@example.com", phone: "", shippingAddress: { ...address, line1: "140 Congress Ave" } });
  ok(x.status === 200 && x.json.customerName === "Ben C." && x.json.shippingAddress.line1 === "140 Congress Ave" && x.json.customerId === ben.id, "Contact details and address can be corrected", x);
  ok((await owner("GET", `/customers/${ben.id}`)).json.name === "Ben Cruz", "The customer's own record stays as it was");
  ok((await put(x.json, "contact", { name: "Ben", email: "", phone: "" })).json?.code === "VALIDATION_ERROR", "An order can't lose its last contact detail");
  const sent = (await support("POST", `/orders/${placed.id}/shipped`, { updatedAt: x.json.updatedAt })).json;
  ok((await put(sent, "contact", { name: "Ben", email: "ben@example.com", phone: "", shippingAddress: address })).json?.code === "NOT_POSSIBLE", "The address is fixed once the order has left");
  x = await put(sent, "contact", { name: "Ben Cruz", email: "ben@example.com", phone: "" });
  ok(x.status === 200 && x.json.shippingAddress.line1 === "140 Congress Ave", "Contact details can still change, and the address stays", x);
  ok((await editor("PUT", `/orders/${placed.id}/note`, { updatedAt: x.json.updatedAt, note: "No" })).status === 403, "Without the permission the note can't change");
  const delivered = await support("POST", `/orders/${placed.id}/delivered`, { updatedAt: x.json.updatedAt });
  ok(delivered.status === 201 && (await owner("DELETE", `/customers/${ben.id}`)).status < 300, "The customer can be deleted once the order is delivered", delivered);
  ok((await owner("GET", `/orders/${placed.id}`)).json.note === null, "Deleting the customer erases the note");
}

// --- Tax, editing, holding, billing address ---
{
  const { updatedAt: _u, ...settings } = (await owner("GET", "/store-settings")).json;
  ok((await owner("PUT", "/store-settings", { ...settings, taxRate: "101" })).status === 400, "A tax rate above 100% is refused");
  let x = await owner("PUT", "/store-settings", { ...settings, taxName: "VAT", taxRate: "17.00", shipsFrom: "Main warehouse" });
  ok(x.json?.settings.taxRate === "17" && (await support("GET", "/me")).json.shipsFrom === "Main warehouse", "The store has a tax rate and a place orders ship from", x);
  ok((await owner("PUT", "/store-settings", { ...settings, taxName: "VAT", taxRate: "17", shipsFrom: "Main warehouse" })).json?.changed.length === 0, "Saving the same settings changes nothing");
  const taxed = { ...settings, taxName: "VAT", taxRate: "17", shipsFrom: "Main warehouse" };
  ok((await owner("PUT", "/store-settings", { ...taxed, taxId: "123<456>" })).status === 400 && (await owner("PUT", "/store-settings", { ...taxed, taxId: "1".repeat(41) })).status === 400, "An odd or overlong tax ID is refused");
  x = await owner("PUT", "/store-settings", { ...taxed, taxId: "  VAT-123 456/789  " });
  ok(x.json?.settings.taxId === "VAT-123 456/789" && x.json.changed.join() === "taxId", "The store can have a tax ID", x);
  ok((await support("GET", `/orders/invoices?ids=${order.id}`)).json?.store.taxId === "VAT-123 456/789", "Invoices carry the store's tax ID");
  x = await owner("PUT", "/store-settings", { ...taxed, taxId: "" });
  ok(x.json?.settings.taxId === null, "An emptied tax ID is removed", x);

  const pen = (await product("Pen", "live", [{ sku: "PEN", optionValues: [], price: "10", stock: 5 }])).json;
  const ink = (await product("Ink", "live", [{ sku: "INK", optionValues: [], price: "4", stock: 5 }])).json;
  const penId = pen.variants[0].id, inkId = ink.variants[0].id;
  const aff = await owner("POST", "/marketing/affiliates", { name: "Partner", email: "partner@example.com", code: "PARTNER", commissionRate: "10", discountRate: "0" });
  const place = (extra) => support("POST", "/orders", { name: "Cy Tan", email: "cy@example.com", shippingAddress: address, billingAddress: { ...address, line1: "1 Bill St" }, shippingMethod: "Courier", items: [{ variantId: penId, quantity: 2, unitPrice: "10.00" }], shippingCost: "3.40", ...extra });
  x = await place(aff.status === 201 ? { affiliate: { code: "PARTNER", discountRate: "0" } } : {});
  let o = x.json;
  ok(x.status === 201 && o.total === "23.40" && o.tax?.amount === "3.40" && o.tax.rate === "17", "The tax inside the total is worked out", x);
  ok(o.billingAddress?.line1 === "1 Bill St" && o.shippingMethod === "Courier", "The billing address and shipping method are kept", o);

  const act = async (method, what, body = {}) => { const res = await support(method, `/orders/${o.id}/${what}`, { updatedAt: o.updatedAt, ...body }); if (res.status < 300) o = res.json; return res; };
  const line = o.items[0].id;
  const contents = (items, extra = {}) => ({ shippingMethod: "Express", contents: { items, shippingCost: "3.40", discount: "0", ...extra } });
  x = await act("PUT", "contents", contents([{ id: line, quantity: 3 }, { variantId: inkId, quantity: 2, unitPrice: "4.00" }], { discount: "1" }));
  ok(x.status === 200 && o.subtotal === "38.00" && o.total === "40.40" && o.tax.amount === "5.87" && o.items.length === 2 && o.shippingMethod === "Express", "An unpaid order can be edited, and its amounts follow", x);
  ok((await stock(pen)) === 2 && (await stock(ink)) === 3, "Stock follows an edit");
  if (aff.status === 201) {
    const sales = JSON.stringify((await owner("GET", `/marketing/affiliates/${aff.json.id}`)).json.sales);
    ok(sales.includes('"commission":"3.70"'), "The affiliate's commission follows an edit", sales);
  } else ok(false, "An affiliate is ready", aff);
  const no = async (body, code, label) => { const res = await act("PUT", "contents", body); ok(res.status >= 400 && res.status < 500 && res.json?.code === code, label, res); };
  await no(contents([{ id: line, quantity: 6 }]), "OUT_OF_STOCK", "An edit can't take more than the stock");
  await no(contents([]), "VALIDATION_ERROR", "An edit can't leave an order empty");
  await no(contents([{ id: line, quantity: 1 }, { variantId: penId, quantity: 1, unitPrice: "10.00" }]), "VALIDATION_ERROR", "An edit can't list a product twice");
  await no(contents([{ id: line, quantity: 1 }], { discount: "999" }), "DISCOUNT_TOO_HIGH", "An edit can't push the total below 0");
  await no(contents([{ id: "nope", quantity: 1 }]), "ORDER_CHANGED", "A line of another order is refused");
  ok((await stock(pen)) === 2 && (await stock(ink)) === 3, "A refused edit moves no stock");
  await act("PUT", "contents", contents([{ id: line, quantity: 1 }]));
  ok(o.items.length === 1 && o.total === "13.40" && (await stock(pen)) === 4 && (await stock(ink)) === 5, "Removed products go back in stock", o);

  x = await act("POST", "hold", { reason: "Address looks wrong" });
  ok(x.status < 300 && o.heldAt && o.holdReason === "Address looks wrong", "An order can be put on hold", x);
  ok((await act("POST", "shipped")).json?.code === "NOT_POSSIBLE" && (await act("POST", "hold")).json?.code === "NOT_POSSIBLE", "An order on hold can't be shipped, or held twice");
  ok((await support("GET", "/orders?q=cy")).json.items[0].heldAt, "The list shows which orders are on hold");
  await act("POST", "release");
  ok(o.heldAt === null && o.holdReason === null && (await act("POST", "release")).json?.code === "NOT_POSSIBLE", "A hold can be released once");

  await act("POST", "paid");
  await no(contents([{ id: line, quantity: 2 }]), "NOT_POSSIBLE", "A paid order's products can't change");
  ok((await act("PUT", "contents", { shippingMethod: "Bike" })).status === 200 && o.shippingMethod === "Bike" && o.total === "13.40", "A paid order's shipping method can change");
  ok((await act("PUT", "contact", { name: "Cy Tan", email: "cy@example.com", phone: "" })).json.billingAddress?.line1 === "1 Bill St", "Leaving out the billing address keeps it");
  ok((await act("PUT", "contact", { name: "Cy Tan", email: "cy@example.com", phone: "", billingAddress: null })).json.billingAddress === null, "The billing address can go back to the shipping address");
  await act("POST", "shipped");
  await no({ shippingMethod: "Van" }, "NOT_POSSIBLE", "A shipped order can't be edited");
  ok((await editor("PUT", `/orders/${o.id}/contents`, { updatedAt: o.updatedAt })).status === 403 && (await editor("POST", `/orders/${o.id}/hold`, { updatedAt: o.updatedAt })).status === 403, "Editing and holding need the permission");
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
