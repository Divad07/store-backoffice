// End-to-end check of inventory: history of every stock change, adjustments, counts, low-stock levels, permissions, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-inventory.mjs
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
  return async (method, path, body, type) => {
    const headers = { Origin: ORIGIN, Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": type ?? "application/json" }) };
    const r = await fetch(`${API}/api${path}`, { method, headers, body: body === undefined ? undefined : type ? body : JSON.stringify(body) });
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

// --- Something in stock ---
const product = async (title, status, variants, options = []) => (await owner("POST", "/catalog/products", { title, status, options, variants })).json;
const tee = await product("Tee", "live", [{ sku: "TEE-S", optionValues: ["S"], price: "20", stock: 10 }, { sku: "TEE-M", optionValues: ["M"], price: "20", stock: 0 }], [{ name: "Size", values: ["S", "M"] }]);
const mug = await product("Mug", "live", [{ sku: "MUG", optionValues: [], price: "5", stock: 100 }]);
await product("Secret", "draft", [{ sku: "SECRET", optionValues: [], price: "5", stock: 3 }]);
const [teeS, teeM] = tee.variants;
const list = async (query = "") => (await owner("GET", `/catalog/inventory?${query}`)).json;
const skus = async (query) => (await list(query)).items.map((v) => v.sku).join();
const get = async (v) => (await owner("GET", `/catalog/inventory/${v.id}`)).json;
const history = async (v) => (await owner("GET", `/catalog/inventory/${v.id}/history`)).json.items;
const adjust = (v, body, who = owner) => who("POST", `/catalog/inventory/${v.id}/adjust`, body);
/** The history must lead to the stock without a gap. */
const addsUp = async (v) => {
  const [rows, { available }] = await Promise.all([history(v), get(v)]);
  return rows.every((m, i) => m.before === (rows[i + 1]?.after ?? 0)) && (rows[0]?.after ?? 0) === available;
};

// --- The list ---
ok((await skus("")) === "MUG,SECRET,TEE-S,TEE-M", "Every variant has a row, by product", await skus(""));
ok((await skus("sort=available&dir=desc")) === "MUG,TEE-S,SECRET,TEE-M" && (await skus("sort=available&pageSize=1&page=2")) === "SECRET", "It sorts by stock, page by page");
ok((await skus("stock=low")) === "SECRET,TEE-M" && (await skus("stock=out")) === "TEE-M" && (await skus("stock=low&status=live")) === "TEE-M" && (await skus("q=tee-s")) === "TEE-S" && (await skus("q=TEE&stock=low")) === "TEE-M", "Filters and search work together");
r = await history(teeS);
ok(r.length === 1 && r[0].reason === "opening" && r[0].change === 10 && r[0].by === "Store Owner", "A new variant starts its history with its first stock", r);
ok((await history(teeM)).length === 0 && (await get(teeM)).lastChange === null, "Without stock there is nothing to record");

// --- Adjusting ---
r = await adjust(teeS, { type: "add", quantity: 5, reason: "received", note: " Box 12 " }, editor);
ok(r.status === 200 && r.json.available === 15 && r.json.lastChange.reason === "received" && r.json.lastChange.change === 5, "Stock can be added", r);
r = await adjust(teeS, { type: "remove", quantity: 2, reason: "damaged" });
ok(r.json?.available === 13, "Stock can be removed", r);
r = await history(teeS);
ok(r.length === 3 && r[0].before === 15 && r[0].after === 13 && r[0].change === -2 && r[1].note === "Box 12" && r[1].by !== "Store Owner", "The history says what changed, why and by whom", r);
r = await adjust(teeS, { type: "remove", quantity: 14, reason: "lost" });
ok(r.status === 409 && r.json?.code === "NOT_ENOUGH_STOCK" && (await get(teeS)).available === 13, "More than there is can't be removed", r);
r = await adjust(teeS, { type: "add", quantity: 1_000_000, reason: "received" });
ok(r.status === 409 && r.json?.code === "TOO_MUCH_STOCK", "Stock has an upper limit", r);
for (const [body, label] of [
  [{ type: "add", quantity: 0, reason: "received" }, "adding nothing"], [{ type: "add", quantity: -3, reason: "received" }, "a negative number"], [{ type: "add", quantity: 1.5, reason: "received" }, "half a unit"],
  [{ type: "add", quantity: 1 }, "no reason"], [{ type: "add", quantity: 1, reason: "damaged" }, "a reason that doesn't fit"], [{ type: "add", quantity: 1, reason: "order_placed" }, "posing as an order"], [{ type: "count", quantity: 1 }, "a count without the number seen"],
]) ok((await adjust(teeS, body)).status === 400, `Refused: ${label}`);
const rush = await Promise.all(Array.from({ length: 8 }, () => adjust(teeS, { type: "add", quantity: 1, reason: "received" })));
ok(rush.every((x) => x.status === 200) && (await get(teeS)).available === 21 && (await addsUp(teeS)), "Eight people adding at once all count", rush.map((x) => x.status));

// --- Orders ---
const order = async (items) => (await owner("POST", "/orders", { name: "Ana", email: "ana@example.com", shippingAddress: { recipient: "", line1: "120 Congress Ave", line2: "", city: "Round Rock", region: "", postalCode: "", country: "US" }, items, shippingCost: "", discount: "" }));
const step = async (id, action, body = {}) => owner("POST", `/orders/${id}/${action}`, { updatedAt: (await owner("GET", `/orders/${id}`)).json.updatedAt, ...body });
const line = (v, quantity, unitPrice = "20") => ({ variantId: v.id, quantity, unitPrice });
const seen = await get(teeS);
r = await order([line(teeS, 4), line(mug.variants[0], 1, "5")]);
const first = r.json;
ok(r.status === 201, "An order is placed", r);
r = await get(teeS);
ok(r.available === 17 && r.toShip === 4 && r.onShelf === 21, "Ordered units are no longer available, but still on the shelf", r);
r = (await history(teeS))[0];
ok(r.reason === "order_placed" && r.change === -4 && r.order.number === first.number && r.order.id === first.id, "The history points to the order", r);

// --- Counting ---
r = await adjust(teeS, { type: "count", quantity: 20, onShelf: seen.onShelf });
ok(r.status === 200 && r.json.onShelf === 20 && r.json.available === 16 && r.json.toShip === 4, "A count still holds when an order came in meanwhile, and leaves out what waits to ship", r);
r = await adjust(teeS, { type: "count", quantity: 20, onShelf: 21 });
ok(r.status === 409 && r.json?.code === "STOCK_CHANGED", "A count started before another change is refused", r);
r = await adjust(teeS, { type: "count", quantity: 3, onShelf: 20 });
ok(r.status === 409 && r.json?.code === "COUNT_BELOW_ORDERS" && (await get(teeS)).available === 16, "A count can't be below what orders need", r);
r = await adjust(teeS, { type: "count", quantity: 20, onShelf: 20 });
ok(r.status === 200 && (await history(teeS))[0].change === 0, "A count that matches is kept as a check", r);

await step(first.id, "shipped");
r = await get(teeS);
ok(r.toShip === 0 && r.onShelf === 16 && r.available === 16, "Shipping takes units off the shelf", r);
await step(first.id, "returned", { restock: true });
ok((await history(teeS))[0].reason === "order_returned" && (await get(teeS)).available === 20, "A return is in the history");
const second = (await order([line(teeS, 2)])).json;
await step(second.id, "cancelled");
ok((await history(teeS))[0].reason === "order_cancelled" && (await get(teeS)).available === 20 && (await addsUp(teeS)), "So is a cancelled order");

const before = await get(mug.variants[0]);
const mixed = await Promise.all([...Array.from({ length: 4 }, () => order([line(mug.variants[0], 1, "5")])), ...Array.from({ length: 4 }, () => adjust(mug.variants[0], { type: "remove", quantity: 1, reason: "lost" }))]);
ok(mixed.every((x) => x.status < 300) && (await get(mug.variants[0])).available === before.available - 8 && (await addsUp(mug.variants[0])), "Orders and adjustments at once leave no gap", mixed.map((x) => x.status));

// --- The product screen and imports ---
let full = (await owner("GET", `/catalog/products/${tee.id}`)).json;
r = await owner("PUT", `/catalog/products/${tee.id}`, { ...full, variants: full.variants.map((v) => ({ ...v, stock: 99 })) });
ok(r.status === 400 && r.json?.code === "STOCK_IN_INVENTORY" && (await get(teeS)).available === 20, "The product screen can't change stock without a reason", r);
r = await owner("PUT", `/catalog/products/${tee.id}`, { ...full, options: [{ name: "Size", values: ["S", "M", "L"] }], variants: [...full.variants, { sku: "TEE-L", optionValues: ["L"], price: "20", stock: 7 }] });
const teeL = r.json?.variants?.[2];
ok(r.status === 200 && (await history(teeL))[0].reason === "opening" && (await addsUp(teeL)), "A variant added later starts its own history", r);
r = await owner("POST", "/catalog/import?apply=true", Buffer.from("slug,title,status,option1_name,option1_value,sku,price,stock\ntee,Tee,live,Size,L,TEE-L,20,9\n"), "text/csv");
ok(r.json?.applied && (await history(teeL))[0].reason === "imported" && (await history(teeL))[0].change === 2 && (await addsUp(teeL)), "An import can change stock, and says so", r);

// --- Low-stock levels ---
const level = (v, value, who = owner) => who("PUT", `/catalog/inventory/${v.id}/low-stock-level`, { level: value });
r = await level(teeS, 20);
ok(r.json?.low === true && r.json.lowStockAt === 20 && (await skus("stock=low&status=live")) === "TEE-S,TEE-M", "A variant can have its own low-stock level", r);
r = (await owner("GET", "/dashboard/summary")).json;
ok(r.lowStockCount === 2 && r.lowStock.some((v) => v.sku === "TEE-S"), "The dashboard follows it", r.lowStock);
r = (await owner("GET", "/catalog/products?stock=low&status=live")).json;
ok(r.total === 1 && r.items[0].lowStock === 1 && r.items[0].outOfStock === 1, "So does the product list", r.items);
await level(teeL, 0);
await adjust(teeL, { type: "remove", quantity: 8, reason: "lost" });
ok((await get(teeL)).low === false, "Level 0 only warns when it is sold out");
ok((await level(teeS, null)).json?.low === false && (await level(teeS, -1)).status === 400, "An empty level goes back to the usual one");

// --- Permissions ---
ok((await support("GET", "/catalog/inventory")).status === 200 && (await support("GET", `/catalog/inventory/${teeS.id}/history`)).status === 200, "View access can look");
ok((await adjust(teeS, { type: "add", quantity: 1, reason: "received" }, support)).status === 403 && (await adjust(teeS, { type: "add", quantity: 1, reason: "received" }, marketer)).status === 403 && (await level(teeS, 1, support)).status === 403, "View access can't change anything");
ok((await fetch(`${API}/api/catalog/inventory`)).status === 401, "Signed-out visitors see nothing");

// --- Deleting and the audit log ---
ok((await owner("DELETE", `/catalog/products/${tee.id}`)).status === 204 && (await owner("GET", `/catalog/inventory/${teeS.id}`)).status === 404, "A product with a history can be deleted");
r = await owner("GET", "/audit-logs?pageSize=100&action=STOCK_ADJUSTED");
ok(r.json?.items.some((e) => e.metadata.sku === "TEE-S" && e.metadata.from === 15 && e.metadata.to === 13 && e.metadata.reason === "damaged"), "Adjustments are in the audit log", r.json?.items?.[0]);

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
