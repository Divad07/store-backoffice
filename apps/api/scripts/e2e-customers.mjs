// End-to-end check of customers: details, addresses, tags, notes, search, GDPR export and delete, permissions, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-customers.mjs
// Expects no customers, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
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
    // Text is sent as a CSV file, anything else as JSON.
    const csv = typeof body === "string";
    const headers = { Origin: ORIGIN, Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": csv ? "text/csv" : "application/json" }) };
    const r = await fetch(`${API}/api${path}`, { method, headers, body: body === undefined || csv ? body : JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text, headers: r.headers };
  };
}

const owner = await signIn(OWNER.email, OWNER.password);
const support = await signIn("support@example.com", STAFF_PASSWORD);
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
const editor = await signIn("catalog@example.com", STAFF_PASSWORD);
let r;

// --- Adding ---
const home = { line1: "120 Congress Ave", line2: "", city: "Austin", region: "TX", postalCode: "78701", country: "us" };
const work = { recipient: "Front desk", line1: "500 W 2nd St", city: "Round Rock", country: "US" };
r = await support("POST", "/customers", { name: " Ana Reyes ", email: "Ana.Reyes@Example.com", phone: "+1 (512) 555-0147", tags: ["VIP", "vip", "Wholesale"], addresses: [home, work] });
const ana = r.json;
ok(r.status === 201 && ana.name === "Ana Reyes" && ana.email === "ana.reyes@example.com" && ana.phone === "+15125550147", "A support agent can add a customer; email and phone are tidied", r);
ok(ana.tags.join() === "VIP,Wholesale", "The same tag twice becomes one", ana.tags);
ok(ana.addresses.length === 2 && ana.addresses[0].city === "Austin" && ana.addresses[0].country === "US" && ana.addresses[0].line2 === null, "Addresses keep their order, the first is the default", ana.addresses);
r = await owner("POST", "/customers", { name: "Ben Ortiz", phone: "(737) 555-0000", tags: ["vip"] });
const ben = r.json;
ok(r.status === 201 && ben.email === null && ben.tags.join() === "VIP", "A phone number alone is enough, and an existing tag keeps its spelling", r);
r = await owner("POST", "/customers", { name: "Cleo Tan", email: "cleo@example.com" });
const cleo = r.json;
ok(r.status === 201, "An email address alone is enough", r);

const refused = async (body, label) => {
  const x = await owner("POST", "/customers", { name: "X", email: "x@example.com", ...body });
  ok(x.status === 400 && x.json?.code === "VALIDATION_ERROR", label, x);
};
await refused({ name: "  " }, "A customer needs a name");
await refused({ email: "", phone: "" }, "A customer needs an email address or a phone number");
await refused({ email: "not-an-email" }, "A wrong email address is refused");
await refused({ phone: "call me" }, "A wrong phone number is refused");
await refused({ phone: "+()-" }, "A phone number without digits is refused");
await refused({ addresses: [{ ...home, city: "" }] }, "An address needs a city");
await refused({ addresses: [{ ...home, country: "ZZ" }] }, "An unknown country is refused");
await refused({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, "More than 20 tags is refused");
r = await owner("POST", "/customers", { name: "Other Ana", email: "ANA.reyes@example.com" });
ok(r.status === 409 && r.json?.code === "EMAIL_TAKEN" && r.json.message.includes("Ana Reyes"), "Two customers can't share an email address", r);
const race = await Promise.all([1, 2, 3].map((n) => owner("POST", "/customers", { name: `Race ${n}`, email: "race@example.com" })));
ok(race.filter((x) => x.status === 201).length === 1 && race.filter((x) => x.status === 409).length === 2, "Adding the same email at the same moment makes one customer", race.map((x) => x.status));
await owner("DELETE", `/customers/${race.find((x) => x.status === 201)?.json.id}`);

// --- Finding ---
const names = async (query) => (await marketer("GET", `/customers?${query}`)).json?.items.map((c) => c.name).join();
ok((await names("")) === "Cleo Tan,Ben Ortiz,Ana Reyes" && (await names("sort=name")) === "Ana Reyes,Ben Ortiz,Cleo Tan", "The list is newest first, or by name");
ok((await names("sort=name&dir=desc")) === "Cleo Tan,Ben Ortiz,Ana Reyes" && (await names("sort=newest&dir=asc")) === "Ana Reyes,Ben Ortiz,Cleo Tan", "The list can be sorted the other way round");
const lower = (await owner("POST", "/customers", { name: "bea lower", phone: "(214) 555-1111" })).json;
ok((await names("sort=name")) === "Ana Reyes,bea lower,Ben Ortiz,Cleo Tan", "Names sort the same in capitals and small letters", await names("sort=name"));
await owner("DELETE", `/customers/${lower.id}`);
ok((await names("q=reyes")) === "Ana Reyes" && (await names("q=CLEO@")) === "Cleo Tan", "Search finds names and email addresses");
for (const typed of ["+1 512 555", "512-555-0147", "(512) 5550147"]) ok((await names(`q=${encodeURIComponent(typed)}`)) === "Ana Reyes", `Search finds a phone number typed as ${typed}`);
ok((await names("tag=VIP&sort=name")) === "Ana Reyes,Ben Ortiz" && (await names("tag=VIP&q=ben")) === "Ben Ortiz" && (await names("tag=nobody")) === "", "The list can be filtered by tag");
r = await marketer("GET", "/customers?pageSize=2&page=2&sort=name");
ok(r.json?.total === 3 && r.json.pages === 2 && r.json.items.length === 1, "The list has pages", r.json);
r = await marketer("GET", "/customers?q=ana");
ok(r.json?.items[0].city === "Austin" && r.json.items[0].country === "US", "The list shows the default address's place", r.json);
r = await marketer("GET", "/customers/tags");
ok(JSON.stringify(r.json) === JSON.stringify([{ tag: "VIP", count: 2 }, { tag: "Wholesale", count: 1 }]), "Tags come with how many customers have them", r.json);

// --- Changing ---
r = await owner("PUT", `/customers/${ana.id}`, { ...ana, phone: "", addresses: [{ ...ana.addresses[1], city: "Dallas" }, { ...home, line1: "New St" }] });
const ana2 = r.json;
ok(r.status === 200 && ana2.phone === null && ana2.addresses.map((a) => a.city).join() === "Dallas,Austin" && ana2.addresses[0].id === ana.addresses[1].id && ana2.addresses[1].line1 === "New St", "Addresses can be changed, added, removed and made the default", r);
r = await owner("PUT", `/customers/${ana.id}`, ana);
ok(r.status === 409 && r.json?.code === "CUSTOMER_CHANGED", "Saving over someone else's newer changes is refused", r);
r = await owner("PUT", `/customers/${ben.id}`, { ...ben, email: "cleo@example.com" });
ok(r.status === 409 && r.json?.code === "EMAIL_TAKEN", "A customer can't take someone else's email address", r);
r = await owner("PUT", `/customers/${ben.id}`, { ...ben, addresses: [{ ...ana2.addresses[0] }] });
ok(r.status === 400 && r.json?.code === "ADDRESS_NOT_FOUND", "An address of another customer can't be taken over", r);
ok((await owner("GET", `/customers/${ana.id}`)).json?.addresses[0].city === "Dallas", "That address is still with its own customer");

// --- Notes ---
r = await support("POST", `/customers/${ana.id}/notes`, { text: "Prefers calls\nafter 5 pm" });
const note = r.json;
ok(r.status === 201 && note.author === "Sam Support" && note.text.includes("\n"), "A note shows who wrote it", r);
await owner("POST", `/customers/${ana.id}/notes`, { text: "Second" });
r = await marketer("GET", `/customers/${ana.id}`);
ok(r.json?.notes.map((n) => n.text.split("\n")[0]).join() === "Second,Prefers calls" && r.json.updatedAt === ana2.updatedAt, "Newest note first, and notes don't count as a change to the customer", r.json);
ok((await owner("POST", `/customers/${ana.id}/notes`, { text: "  " })).status === 400 && (await owner("POST", "/customers/nope/notes", { text: "Hi" })).status === 404, "Empty notes and unknown customers are refused");
ok((await owner("DELETE", `/customers/${ben.id}/notes/${note.id}`)).status === 404, "A note can't be deleted through another customer");

r = await support("PUT", `/customers/${ben.id}/note`, { note: " Prefers delivery after 5 pm ", updatedAt: ben.updatedAt });
ok(r.status === 200 && r.json.note === "Prefers delivery after 5 pm" && r.json.notes.length === 0, "The note beside the customer is separate from the comments", r);
ok((await owner("PUT", `/customers/${ben.id}/note`, { note: "Late", updatedAt: ben.updatedAt })).json?.code === "CUSTOMER_CHANGED", "A note can't overwrite someone else's change");
ok((await owner("GET", `/customers/${ben.id}/export`)).json?.customer.note === "Prefers delivery after 5 pm", "The note is in the data export");
r = await owner("PUT", `/customers/${ben.id}/note`, { note: "", updatedAt: r.json.updatedAt });
ok(r.status === 200 && r.json.note === null, "An empty note removes it", r);
r = await owner("GET", `/orders/by-customer/${ben.id}`);
ok(r.json?.rfm === "prospect" && r.json.lastItems.length === 0, "A customer without orders is a prospect", r);

// --- List figures, tags for several, CSV ---
r = await owner("GET", "/customers/stats");
ok(r.json?.customers === 3 && r.json.subscribed === 0 && r.json.returning?.returning === 0, "The figures above the list", r.json);
r = await owner("GET", "/customers?sort=spent");
ok(r.json?.items.length === 3 && r.json.items.every((c) => c.orders === 0 && Number(c.spent) === 0 && c.subscribedAt === null), "The list shows orders, amount spent and subscription, and sorts by them", r);
r = await marketer("GET", "/customers");
ok(r.json?.items.every((c) => c.orders === null && c.spent === null) && (await marketer("GET", "/customers?sort=spent")).status === 403, "A role without orders doesn't see what customers spent", r.json);
r = await owner("POST", "/customers/tags", { ids: [ben.id, cleo.id], tags: ["vip", "Import"] });
ok(r.status === 200 && r.json.updated === 2 && (await owner("GET", `/customers/${ben.id}`)).json.tags.join() === "VIP,Import" && (await owner("GET", `/customers/${cleo.id}`)).json.tags.join() === "VIP,Import", "Tags can be added to several customers, keeping their spelling", r);
r = await owner("GET", "/customers/export");
const exported = r.text;
ok(r.status === 200 && r.headers.get("content-type").startsWith("text/csv") && exported.trim().split("\n").length === 4 && exported.includes("amount_spent"), "Customers can be exported as CSV", r);
r = await owner("GET", `/customers/export?ids=${ben.id}`);
ok(r.text.trim().split("\n").length === 2 && r.text.includes("Ben Ortiz"), "Only the chosen customers can be exported", r.text);
r = await owner("POST", "/customers/import", exported);
ok(r.json?.errorCount === 0 && r.json.unchanged === 3 && r.json.created + r.json.updated === 0 && r.json.ignoredColumns.includes("email_subscription"), "Importing an export changes nothing", r.json);
const file = "name,email,phone,city,address_line1,country\nCleo Tan-Cruz,CLEO@example.com,,Houston,1 Main St,US\nDan Lim,dan@example.com,,,,\nBenjamin Ortiz,,737-555-0000,,,";
r = await owner("POST", "/customers/import", file);
ok(r.json?.applied === false && r.json.created === 1 && r.json.updated === 2 && (await names("q=dan@")) === "", "Checking a file says what would change and changes nothing", r.json);
r = await owner("POST", "/customers/import?apply=true", file);
const cleo2 = (await owner("GET", `/customers/${cleo.id}`)).json;
const dan = (await owner("GET", "/customers?q=dan@")).json?.items[0];
ok(r.json?.applied && cleo2.name === "Cleo Tan-Cruz" && cleo2.addresses[0]?.city === "Houston" && cleo2.tags.length === 2 && dan?.subscribedAt === null && (await names("q=benjamin")) === "Benjamin Ortiz", "An import adds and changes customers, matched by email or phone, and keeps what the file leaves out", r.json);
for (const [bad, label] of [
  ["name,email\nA,twice@example.com\nB,TWICE@example.com", "the same customer twice"],
  ["id,name\nnope,A", "an unknown id"],
  [`id,name,email\n${ben.id},Ben,cleo@example.com`, "an email address of someone else"],
  ["name,email\nNew,new@example.com\n,wrong", "a wrong row"],
  ["name\nA", "no email or phone column"],
]) {
  const check = await owner("POST", "/customers/import", bad);
  const apply = await owner("POST", "/customers/import?apply=true", bad);
  ok(check.json?.errorCount > 0 && apply.status === 400 && apply.json?.code === "IMPORT_HAS_ERRORS", `A file with ${label} is refused`, check.json);
}
ok((await names("q=new@")) === "", "A file with an error imports none of its rows");
await owner("DELETE", `/customers/${dan.id}`);
await owner("PUT", `/customers/${cleo.id}`, { ...cleo2, tags: [] });

// --- Permissions ---
const reads = [["GET", "/customers"], ["GET", "/customers/stats"], ["GET", "/customers/tags"], ["GET", `/customers/${ana.id}`]];
const writes = [["POST", "/customers", ana], ["PUT", `/customers/${ana.id}`, ana2], ["DELETE", `/customers/${ana.id}`], ["GET", `/customers/${ana.id}/export`], ["POST", `/customers/${ana.id}/notes`, { text: "No" }], ["DELETE", `/customers/${ana.id}/notes/${note.id}`], ["PUT", `/customers/${ana.id}/note`, { note: "No", updatedAt: ana2.updatedAt }],
  ["GET", "/customers/export"], ["GET", "/customers/import-template"], ["POST", "/customers/import", "name,email\nNo,no@example.com"], ["POST", "/customers/tags", { ids: [ana.id], tags: ["No"] }]];
const statuses = async (who, calls) => (await Promise.all(calls.map((c) => who(...c)))).map((x) => x.status);
ok((await statuses(editor, [...reads, ...writes])).every((s) => s === 403), "A role without access to customers gets nothing");
ok((await statuses(marketer, reads)).every((s) => s === 200) && (await statuses(marketer, writes)).every((s) => s === 403), "View access can look but not change or export");
ok((await fetch(`${API}/api/customers`)).status === 401 && (await fetch(`${API}/api/customers/${ana.id}/export`)).status === 401, "Signed-out visitors see nothing");

// --- GDPR ---
r = await support("GET", `/customers/${ana.id}/export`);
ok(r.status === 200 && /^attachment; filename="customer-\w+\.json"$/.test(r.headers.get("content-disposition") ?? ""), "Personal data can be downloaded as a file", [...r.headers]);
ok(r.json?.customer.email === "ana.reyes@example.com" && r.json.addresses.length === 2 && r.json.notes.length === 2 && r.json.customer.tags.length === 2, "The file has the details, addresses, tags and notes", r.json);
ok(!r.text.includes("Sam Support"), "The file doesn't name staff");
ok((await owner("DELETE", `/customers/${ana.id}/notes/${note.id}`)).status === 204 && (await owner("DELETE", `/customers/${ana.id}/notes/${note.id}`)).status === 404, "A note can be deleted once");
ok((await support("DELETE", `/customers/${ana.id}`)).status === 204 && (await owner("GET", `/customers/${ana.id}`)).status === 404 && (await owner("DELETE", `/customers/${ana.id}`)).status === 404, "A customer can be deleted");
ok((await names("q=reyes")) === "" && (await owner("GET", "/customers/tags")).json?.length === 2, "A deleted customer is gone from the list and the tags");
r = await owner("POST", "/customers", { name: "Ana again", email: "ana.reyes@example.com" });
ok(r.status === 201, "Their email address can be used again", r);

// --- Audit log ---
let log = "";
for (const action of ["CUSTOMER_CREATED", "CUSTOMER_UPDATED", "CUSTOMER_EXPORTED", "CUSTOMER_NOTE_ADDED", "CUSTOMER_NOTE_DELETED", "CUSTOMER_DELETED"]) {
  r = await owner("GET", `/audit-logs?pageSize=100&action=${action}`);
  ok(r.json?.items.some((e) => e.targetId === ana.id), `${action} is in the audit log`, r.json);
  log += r.text;
  if (action === "CUSTOMER_UPDATED") ok(r.json?.items.find((e) => e.targetId === ana.id)?.metadata.fields.join() === "phone,addresses", "The audit log says which details changed", r.json);
}
for (const action of ["CUSTOMERS_EXPORTED", "CUSTOMERS_IMPORTED", "CUSTOMERS_TAGGED"]) {
  r = await owner("GET", `/audit-logs?pageSize=100&action=${action}`);
  ok(r.json?.items.length > 0, `${action} is in the audit log`, r.json);
  log += r.text;
}
ok(!/reyes|917123|mabini|prefers/i.test(log), "The audit log holds no personal data of the deleted customer");

for (const id of [ben.id, cleo.id]) await owner("DELETE", `/customers/${id}`);
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
