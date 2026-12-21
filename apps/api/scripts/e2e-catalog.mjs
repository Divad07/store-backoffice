// End-to-end check of the catalog: products, variants, images, categories, CSV, permissions.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-catalog.mjs
// Expects an empty catalog, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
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
    const bytes = Buffer.from(await r.arrayBuffer());
    let json = null;
    try { json = JSON.parse(bytes.toString()); } catch { /* not JSON */ }
    return { status: r.status, json, bytes, headers: r.headers };
  };
}

const owner = await signIn(OWNER.email, OWNER.password);
const support = await signIn("support@example.com", STAFF_PASSWORD);
let r = await owner("GET", "/catalog/products");
if (r.json?.total !== 0) throw new Error("The catalog isn't empty. Run this against a throwaway database.");

// --- Categories and collections ---
r = await owner("POST", "/catalog/groups", { kind: "category", name: "Clothing" });
const clothing = r.json?.id;
r = await owner("POST", "/catalog/groups", { kind: "category", name: "Tees & Tops", parentId: clothing });
const tees = r.json?.id;
r = await owner("POST", "/catalog/groups", { kind: "collection", name: "Summer sale" });
const summer = r.json?.id;
r = await owner("GET", "/catalog/groups");
ok(r.json?.length === 3 && r.json.find((g) => g.id === tees)?.slug === "tees-tops", "Categories and collections are created with an address from the name", r.json);
r = await owner("PUT", `/catalog/groups/${clothing}`, { name: "Clothing", parentId: tees });
ok(r.status === 400 && r.json?.code === "PARENT_LOOP", "A category can't go inside its own sub-category", r.json);
r = await owner("POST", "/catalog/groups", { kind: "category", name: "clothing" });
ok(r.status === 409, "Two categories can't share an address", r.json);
r = await owner("DELETE", `/catalog/groups/${clothing}`);
ok(r.status === 409, "A category with sub-categories can't be deleted", r.json);

// --- Products ---
const tee = {
  title: "Classic Tée", description: "Soft cotton", status: "live", groupIds: [tees, summer],
  options: [{ name: "Size", values: ["S", "M"] }],
  variants: [
    { sku: "TEE-S", optionValues: ["S"], price: "12.5", compareAtPrice: "20", stock: 3, weightGrams: 180 },
    { sku: "TEE-M", optionValues: ["M"], price: "12.50", compareAtPrice: "", stock: 40, weightGrams: null },
  ],
};
r = await owner("POST", "/catalog/products", tee);
let product = r.json;
ok(r.status === 201 && product.slug === "classic-tee" && product.variants[0].price === "12.50" && product.variants[0].compareAtPrice === "20.00", "A product is created; prices keep exact decimals", r.json);
const cap = { title: "Classic tee", status: "draft", options: [], variants: [{ sku: "CAP", optionValues: [], price: "0.1", stock: 0 }] };
r = await owner("POST", "/catalog/products", cap);
ok(r.json?.slug === "classic-tee-2", "A second product with the same title gets its own address", r.json);
const capId = r.json?.id;

const bad = async (patch, label) => {
  const res = await owner("POST", "/catalog/products", { ...cap, ...patch });
  ok(res.status >= 400 && res.status < 500, label, res.json);
};
await bad({ title: "Dup", variants: [{ ...cap.variants[0], sku: "TEE-S" }] }, "A SKU used by another product is refused");
await bad({ variants: [{ ...cap.variants[0], sku: "X1", price: "-1" }] }, "A negative price is refused");
await bad({ variants: [{ ...cap.variants[0], sku: "X1", price: "1.005" }] }, "A price with too many decimals is refused");
await bad({ variants: [{ ...cap.variants[0], sku: "X1", stock: 1.5 }] }, "Fractional stock is refused");
await bad({ variants: [{ ...cap.variants[0], sku: "X1", price: "10", compareAtPrice: "9" }] }, "A compare-at price below the price is refused");
await bad({ ...tee, variants: [{ ...tee.variants[0], sku: "X1" }, { ...tee.variants[0], sku: "X2" }] }, "The same combination twice is refused");
await bad({ variants: [] }, "A product without variants is refused");

// --- Editing ---
const [s, m] = product.variants;
const firstVersion = product.updatedAt;
r = await owner("PUT", `/catalog/products/${product.id}`, { ...product, variants: [{ ...s, sku: "TEE-M", price: "15.00" }, { ...m, sku: "TEE-S" }] });
ok(r.status === 200 && r.json.variants[0].sku === "TEE-M" && r.json.variants[0].id === s.id, "Two variants can swap SKUs in one save", r.json);
product = r.json;
r = await owner("PUT", `/catalog/products/${product.id}`, { ...product, title: "Old tab", updatedAt: firstVersion });
ok(r.status === 409 && r.json?.code === "PRODUCT_CHANGED", "Saving over someone else's newer change is refused", r.json);
r = await owner("GET", "/audit-logs?action=PRICE_CHANGED");
ok(r.json?.total === 1 && r.json.items[0].metadata.prices.length === 1 && r.json.items[0].metadata.prices[0].from === "12.50 (was 20.00)", "The price change is in the audit log with old and new", r.json?.items?.[0]?.metadata);
r = await owner("PUT", `/catalog/products/${product.id}`, { ...product, variants: [{ ...product.variants[0], sku: "TEE-S", }, { ...product.variants[1], sku: "TEE-M" }] });
product = r.json;

// --- Vendor, tags and cost ---
r = await owner("PUT", `/catalog/products/${product.id}`, { ...product, vendor: " Acme ", tags: ["Summer", "summer", "New"], variants: product.variants.map((v, i) => ({ ...v, costPerItem: i ? "" : "4.5" })) });
ok(r.status === 200 && r.json.vendor === "Acme" && r.json.tags.join() === "Summer,New" && r.json.variants[0].costPerItem === "4.50" && r.json.variants[1].costPerItem === null, "Vendor, tags and cost per item are saved", r.json);
product = r.json;
ok(product.variants[0].low === true && product.variants[1].low === false, "Variants say whether their stock is low", product.variants);
r = await owner("GET", "/catalog/products/labels");
ok(r.json?.vendors.join() === "Acme" && r.json.tags.map((t) => t.tag).join() === "New,Summer", "Vendors and tags in use are listed", r.json);
await bad({ variants: [{ ...cap.variants[0], sku: "X1", costPerItem: "-1" }] }, "A negative cost is refused");
await bad({ tags: ["a|b"] }, "A tag with the CSV separator in it is refused");

// --- List ---
const total = async (query) => (await owner("GET", `/catalog/products?${query}`)).json?.total;
ok((await total("q=tee-m")) === 1, "Search finds a SKU, ignoring case");
ok((await total(`group=${clothing}`)) === 1, "A category also finds products in its sub-categories");
ok((await total("status=draft")) === 1 && (await total("stock=low")) === 2 && (await total("stock=out")) === 1, "Status and stock filters work");
const skus = async (query) => (await owner("GET", `/catalog/products?${query}`)).json?.items.map((p) => p.sku ?? "TEE").join();
ok((await skus("sort=price")) === "CAP,TEE" && (await skus("sort=price&dir=desc")) === "TEE,CAP" && (await skus("sort=stock")) === "CAP,TEE" && (await skus("sort=stock&dir=desc")) === "TEE,CAP", "Products sort by lowest price and total stock");
ok((await skus("sort=status")) === "CAP,TEE" && (await skus("sort=status&dir=desc")) === "TEE,CAP" && (await skus("sort=stock&q=tee-m")) === "TEE" && (await skus("sort=price&pageSize=1&page=2")) === "TEE", "Sorting works together with search and pages");
r = await owner("GET", "/dashboard/summary");
ok(r.json?.lowStockCount === 1 && r.json.lowStock[0].sku === "TEE-S", "The dashboard shows real low stock, without drafts", r.json?.lowStock);

// --- Images ---
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
r = await owner("POST", `/catalog/products/${product.id}/images`, png, "image/png");
r = await owner("POST", `/catalog/products/${product.id}/images`, png, "image/jpeg");
ok(r.json?.length === 2, "Images upload", r.json);
const [a, b] = r.json ?? [];
r = await owner("GET", `/catalog/images/${b.id}`);
ok(r.status === 200 && r.bytes.equals(png) && r.headers.get("content-type") === "image/png", "An image is served with its real type, whatever the upload said");
r = await owner("PUT", `/catalog/products/${product.id}/images`, { images: [{ id: b.id, alt: "Front" }, { id: a.id, alt: "" }] });
ok(r.json?.[0]?.id === b.id && r.json[0].alt === "Front", "Images can be reordered and described", r.json);
r = await owner("POST", `/catalog/products/${product.id}/images`, Buffer.from("<svg onload=alert(1)>"), "image/png");
ok(r.status === 400, "A file that isn't really an image is refused", r.json);
r = await fetch(`${API}/api/catalog/images/${b.id}`);
ok(r.status === 401, "Images need a signed-in staff member");
r = await owner("DELETE", `/catalog/images/${a.id}`);
ok(r.json?.length === 1 && (await owner("GET", `/catalog/images/${a.id}`)).status === 404, "An image can be deleted", r.json);

// --- Sales channels ---
ok(product.channels.join() === "online_store,instagram", "A new product is in both sales channels", product.channels);
r = await owner("PUT", `/catalog/products/${product.id}`, { ...product, updatedAt: (await owner("GET", `/catalog/products/${product.id}`)).json.updatedAt, channels: ["instagram"] });
product = r.json;
ok(r.status === 200 && product.channels.join() === "instagram" && (await total("channel=online_store")) === 1 && (await total("channel=instagram")) === 2, "A product leaves a channel, and the list filters by channel", r.json);
r = await owner("POST", "/catalog/products/channels", { ids: [product.id, capId], channel: "online_store", listed: false });
ok(r.json?.updated === 1 && (await total("channel=online_store")) === 0, "Several products leave a channel at once; those already out are untouched", r.json);
r = await owner("POST", "/catalog/products/channels", { ids: [product.id, capId], channel: "online_store", listed: true });
ok(r.json?.updated === 2 && (await total("channel=online_store")) === 2, "Several products join a channel at once", r.json);
ok((await owner("PUT", `/catalog/products/${product.id}`, product)).status === 409, "A product screen opened before that has to be reloaded");
ok((await owner("POST", "/catalog/products/channels", { ids: [capId], channel: "phone", listed: true })).status === 400, "Phone isn't a channel that shows products");
ok((await support("POST", "/catalog/products/channels", { ids: [capId], channel: "instagram", listed: false })).status === 403, "View access can't change channels");
r = await owner("PUT", `/catalog/products/${product.id}`, { ...(await owner("GET", `/catalog/products/${product.id}`)).json, channels: ["instagram"] });
product = r.json;

// --- Duplicate ---
r = await owner("POST", `/catalog/products/${product.id}/duplicate`);
const copy = r.json;
ok(r.status === 201 && copy.title === "Copy of Classic Tée" && copy.status === "draft" && copy.id !== product.id && copy.vendor === "Acme" && copy.channels.join() === "instagram" && copy.groupIds.length === 2 && copy.variants.map((v) => `${v.sku}:${v.stock}:${v.price}`).join() === "TEE-S-COPY:0:15.00,TEE-M-COPY:0:12.50", "A copy is a draft with its own SKUs and no stock", copy);
ok(copy.images.length === 1 && copy.images[0].id !== b.id && copy.images[0].alt === "Front" && (await owner("GET", `/catalog/images/${copy.images[0].id}`)).bytes.equals(png), "A copy has its own copies of the images", copy.images);
const second = (await owner("POST", `/catalog/products/${product.id}/duplicate`)).json;
ok(second?.variants[0].sku === "TEE-S-COPY-2" && second.slug !== copy.slug, "A second copy gets other SKUs and another address", second);
ok((await support("POST", `/catalog/products/${product.id}/duplicate`)).status === 403, "View access can't copy a product");
for (const { id } of [copy, second]) await owner("DELETE", `/catalog/products/${id}`);
ok((await owner("GET", `/catalog/images/${b.id}`)).status === 200, "Deleting a copy leaves the original's images");

// --- CSV ---
const csv = (text, apply = false) => owner("POST", `/catalog/import${apply ? "?apply=true" : ""}`, text, "text/csv");
r = await owner("PUT", `/catalog/products/${product.id}`, { ...product, description: '=SUM(A1) "quoted", line one\nline two; é' });
product = r.json;
const exported = (await owner("GET", "/catalog/export")).bytes.toString();
ok(exported.includes("\"'=SUM(A1)"), "Export defuses cells that Excel would run as formulas");
r = await csv(exported);
ok(r.json?.unchanged === 2 && r.json.created === 0 && r.json.updated === 0 && r.json.errorCount === 0, "Importing an untouched export changes nothing", r.json);

r = await csv("sku;title;price;stock\r\nTEE-S;Classic Tée;13,00;9\r\n");
ok(r.json?.errorCount === 1 && r.json.errors[0].row === 2, "Semicolon files are read; a comma price is reported with its row", r.json);
const file = [
  "slug,title,status,categories,option1_name,option1_value,sku,price,stock",
  "classic-tee,,live,tees-tops,Size,L,TEE-L,14.00,7",
  "mug,Mug,draft,,,,MUG,8.00,12",
].join("\n");
r = await csv(file);
ok(r.json?.errorCount === 1, "An empty title on an existing product is an error, not a wipe", r.json);
const good = file.replace("classic-tee,,", "classic-tee,Classic Tée,");
r = await csv(good);
ok(r.json?.created === 1 && r.json.updated === 1 && !r.json.applied && (await total("q=mug")) === 0, "Checking a file saves nothing", r.json);
r = await csv(good, true);
ok(r.json?.applied && (await total("q=mug")) === 1, "Importing creates new products", r.json);
r = await owner("GET", `/catalog/products/${product.id}`);
ok(r.json?.variants.length === 3 && r.json.options[0].values.join() === "S,M,L" && r.json.description === product.description && r.json.vendor === "Acme" && r.json.tags.length === 2 && r.json.channels.join() === "instagram" && r.json.variants[0].costPerItem === "4.50" && r.json.groupIds.includes(summer),
  "Importing adds a variant and leaves everything not in the file alone", r.json);

r = await csv("slug,sku,price\nclassic-tee,TEE-S,99\nclassic-tee,TEE-M,oops\nnew-one,NEW,5", true);
ok(r.status === 400 && (await total("q=TEE-S")) === 1 && (await owner("GET", `/catalog/products/${product.id}`)).json.variants[0].price === "15.00", "A file with any error imports nothing at all", r.json);
r = await csv("slug,sku,price,stock\nthief,MUG,1.00,1");
ok(r.json?.errorCount >= 1 && /already used by Mug/.test(r.json.errors.map((e) => e.message).join()), "A file can't take a SKU from another product", r.json);

const big = ["slug,title,option1_name,option1_value,sku,price,stock"];
for (let i = 0; i < 2000; i++) for (const size of ["S", "M", "L"]) big.push(`bulk-${i},Bulk ${i},Size,${size},BULK-${i}-${size},9.99,${i % 20}`);
let started = Date.now();
r = await csv(big.join("\n"), true);
ok(r.json?.applied && r.json.created === 2000, `2,000 products with 6,000 variants import in one go (${((Date.now() - started) / 1000).toFixed(1)} s)`, r.json);
started = Date.now();
ok((await total("q=bulk-1999-l")) === 1, `Searching that catalog works (${Date.now() - started} ms)`);

// --- Write with AI (run without GEMINI_API_KEY, so nothing is sent) ---
const ask = { title: "Classic tee", facts: "100% cotton", tone: "friendly" };
r = await owner("POST", "/catalog/product-text", ask);
ok(r.status === 200 && r.json.sample === true && r.json.description.startsWith("[Example text]") && r.json.seoTitle && r.json.seoDescription, "Without an AI key the button gets a marked example", r.json);
for (const patch of [{ title: " " }, { tone: "angry" }, { facts: "x".repeat(2001) }, { price: "1" }]) {
  r = await owner("POST", "/catalog/product-text", { ...ask, ...patch });
  ok(r.status === 400, `An AI request with ${Object.keys(patch)[0]} ${JSON.stringify(Object.values(patch)[0]).slice(0, 12)} is refused`, r.json);
}

r = await owner("POST", `/catalog/products/${product.id}/image-text`);
ok(r.status === 400 && r.json?.code === "NOTHING_TO_DESCRIBE", "Images that already have a description are left alone", r.json);
const blank = (await owner("POST", `/catalog/products/${product.id}/images`, png, "image/png")).json?.at(-1);
r = await owner("POST", `/catalog/products/${product.id}/image-text`);
ok(r.status === 200 && r.json.sample === true && r.json.images.length === 1 && r.json.images[0].id === blank?.id && r.json.images[0].alt.startsWith("[Example]"), "Only images without a description get a suggestion", r.json);
r = await owner("GET", `/catalog/products/${product.id}`);
ok(r.json?.images.find((i) => i.id === blank?.id)?.alt === "", "A suggestion is not saved by itself", r.json?.images);
ok((await owner("POST", "/catalog/products/nope/image-text")).status === 404, "A product that doesn't exist has no images to describe");

// --- Permissions ---
ok((await support("GET", "/catalog/products")).status === 200 && (await support("GET", "/catalog/export")).status === 200, "View access can list and export");
const refused = await Promise.all([
  support("POST", "/catalog/products", cap), support("PUT", `/catalog/products/${product.id}`, product), support("DELETE", `/catalog/products/${product.id}`),
  support("POST", `/catalog/products/${product.id}/images`, png, "image/png"), support("DELETE", `/catalog/images/${b.id}`),
  support("POST", "/catalog/groups", { kind: "category", name: "No" }), support("DELETE", `/catalog/groups/${summer}`), support("POST", "/catalog/import?apply=true", good, "text/csv"), support("POST", "/catalog/product-text", ask), support("POST", `/catalog/products/${product.id}/image-text`),
]);
ok(refused.every((x) => x.status === 403), "View access can't change anything", refused.map((x) => x.status));
ok((await fetch(`${API}/api/catalog/products`)).status === 401, "Signed-out visitors see nothing");

// --- Deleting ---
r = await owner("DELETE", `/catalog/groups/${summer}`);
ok(r.status === 204 && (await owner("GET", `/catalog/products/${product.id}`)).json.groupIds.join() === tees, "Deleting a collection keeps its products", r.json);
r = await owner("DELETE", `/catalog/products/${product.id}`);
ok(r.status === 204 && (await owner("GET", `/catalog/products/${product.id}`)).status === 404 && (await owner("GET", `/catalog/images/${b.id}`)).status === 404, "Deleting a product deletes its images too");
r = await owner("DELETE", `/catalog/products/${capId}`);
ok(r.status === 204, "A draft can be deleted");

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
