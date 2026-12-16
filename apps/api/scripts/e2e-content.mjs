// End-to-end check of content: pages, banners, media library, blog posts, website settings, permissions, audit log.
// Usage: API_URL=http://localhost:3000 node scripts/e2e-content.mjs
// Expects no pages or banners, REQUIRE_2FA=false and SEED_STAFF=true (see README). Use a throwaway database.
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
const marketer = await signIn("marketing@example.com", STAFF_PASSWORD);
let r = await owner("GET", "/content/pages");
if (r.json?.length !== 0 || (await owner("GET", "/content/banners")).json?.length !== 0) throw new Error("There is content already. Run this against a throwaway database.");

// --- Pages ---
const body = '<h2>Who we are</h2><p>First <strong>paragraph</strong>.<br />A &lt;tag&gt;</p><ul><li><p>One</p></li></ul><h3>Do you ship?</h3><p><a href="https://example.com">Yes</a></p><a class="button" href="/pages/contact">Contact</a>';
const about = { title: "About Üs", slug: "", body, status: "live", seoTitle: "", seoDescription: "Our story" };
r = await owner("POST", "/content/pages", about);
let page = r.json;
ok(r.status === 201 && page.slug === "about-us" && page.body === body && page.seoTitle === null, "A page is created, and its formatting kept", r.json);
r = await owner("POST", "/content/pages", { title: "About us", body: "", status: "draft" });
const draft = r.json;
ok(draft?.slug === "about-us-2", "A second page with the same title gets its own address", r.json);
r = await owner("PUT", `/content/pages/${draft.id}`, { ...draft, slug: "about-us" });
ok(r.status === 409 && r.json?.code === "SLUG_TAKEN", "Two pages can't share an address", r.json);

const badPage = async (patch, label) => {
  const res = await owner("POST", "/content/pages", { ...about, slug: "", ...patch });
  ok(res.status === 400, label, res.json);
};
await badPage({ title: " " }, "A page without a title is refused");
await badPage({ body: "" }, "An empty page can't go live");
await badPage({ body: "<p> </p><p>&nbsp;</p>" }, "A page with only empty lines can't go live");
await badPage({ body: undefined }, "A page without a body is refused, not emptied");
await badPage({ body: '<figure><img src="https://evil.example/x.png"></figure>' }, "An image from elsewhere is refused");
for (const link of ["javascript:alert(1)", "//evil.example", "/\\evil.example", "data:text/html,x", "shop"]) {
  await badPage({ body: `<p><a href="${link}">Go</a></p>` }, `The link ${link} is refused`);
}
r = await owner("POST", "/content/pages", { title: "Cleaned", status: "draft", body: '<p style="color:red" onclick="x()" class="x">Hi<script>alert(1)</script></p><iframe src="/x"></iframe><a class="button x" href="/a" target="_blank">Go</a><figure><figcaption></figcaption></figure>' });
ok(r.json?.body === '<p>Hi</p><a class="button" href="/a">Go</a><figure></figure>', "Scripts, styles and anything else the editor doesn't make are removed", r.json);

const first = page.updatedAt;
r = await owner("PUT", `/content/pages/${page.id}`, { ...page, title: "About the shop", status: "draft" });
ok(r.status === 200 && r.json.title === "About the shop" && r.json.slug === "about-us" && r.json.status === "draft", "A page can be changed and taken offline, keeping its address", r.json);
r = await owner("PUT", `/content/pages/${page.id}`, { ...page, title: "Old tab", updatedAt: first });
ok(r.status === 409 && r.json?.code === "CONTENT_CHANGED", "Saving over someone else's newer change is refused", r.json);

// --- Banners ---
const sale = { title: "Summer sale", text: "Up to 50% off", buttonLabel: "Shop", buttonLink: "https://example.com/sale", imageAlt: "Beach", status: "live" };
r = await owner("POST", "/content/banners", sale);
const banner = r.json;
ok(r.status === 201 && banner.imageId === null && banner.buttonLabel === "Shop", "A banner is created", r.json);
const second = (await owner("POST", "/content/banners", { title: "New in", buttonLabel: "", buttonLink: "", status: "draft" })).json;
const badBanner = async (patch, label) => ok((await owner("POST", "/content/banners", { ...sale, ...patch })).status === 400, label);
await badBanner({ buttonLink: "" }, "A button without a link is refused");
await badBanner({ buttonLink: "javascript:alert(1)" }, "A banner can't link to a script");

r = await owner("PUT", "/content/banners/order", { ids: [second.id, banner.id] });
r = await owner("GET", "/content/banners");
ok(r.json?.map((b) => b.id).join() === [second.id, banner.id].join(), "Banners can be reordered", r.json);

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
r = await owner("PUT", `/content/banners/${banner.id}/image`, png, "image/jpeg");
const image1 = r.json?.imageId;
r = await owner("GET", `/content/images/${image1}`);
ok(r.status === 200 && r.bytes.equals(png) && r.headers.get("content-type") === "image/png", "A banner image uploads and is served with its real type");
const image2 = (await owner("PUT", `/content/banners/${banner.id}/image`, png, "image/png")).json?.imageId;
ok(image2 && image2 !== image1 && (await owner("GET", `/content/images/${image1}`)).status === 404, "A new image replaces the old one");
ok((await owner("PUT", `/content/banners/${banner.id}/image`, Buffer.from("<svg onload=alert(1)>"), "image/png")).status === 400, "A file that isn't really an image is refused");
ok((await owner("GET", `/content/banners/${banner.id}`)).json?.imageId === image2, "A refused upload keeps the old image");
r = await owner("PUT", `/content/banners/${banner.id}`, { ...banner, title: "Winter sale" });
ok(r.status === 200 && r.json.title === "Winter sale" && r.json.imageId === image2, "Reordering or a new image doesn't block someone editing the text", r.json);
r = await owner("PUT", `/content/banners/${banner.id}`, { ...banner, title: "Old tab" });
ok(r.status === 409, "Saving over a newer banner is refused", r.json);

// --- Media library ---
r = await owner("POST", "/content/media?name=Linen%20shirt.png", png, "image/jpeg");
const media = r.json;
ok(r.status === 201 && media.name === "Linen shirt.png", "An image uploads to the library", r.json);
r = await owner("GET", `/content/media/${media.id}/file`);
ok(r.status === 200 && r.bytes.equals(png) && r.headers.get("content-type") === "image/png", "A library image is served with its real type");
ok((await owner("POST", "/content/media?name=x.png", Buffer.from("<svg>"), "image/png")).status === 400, "The library refuses a file that isn't an image");
r = await owner("PUT", `/content/media/${media.id}`, { name: "Shirt", alt: "A white linen shirt" });
ok(r.json?.alt === "A white linen shirt" && (await owner("GET", "/content/media?q=LINEN")).json?.total === 1 && (await owner("GET", "/content/media?q=zzz")).json?.total === 0, "Images can be described and searched", r.json);

r = await owner("GET", `/content/media/${media.id}/thumb`);
ok(r.status === 200 && r.headers.get("content-type") === "image/webp" && r.bytes.subarray(8, 12).toString() === "WEBP", "A small preview is made for lists");

// --- Blog posts ---
const image = `<figure><img src="media:${media.id}" /><figcaption>Our shirt</figcaption></figure>`;
const article = { title: "Linen care", summary: "Wash cool", author: "Sam", category: "Articles", coverId: null, body: body + image, status: "live", publishedAt: null };
r = await owner("POST", "/content/posts", article);
let post = r.json;
ok(r.status === 201 && post.slug === "linen-care" && Math.abs(Date.now() - new Date(post.publishedAt)) < 60_000, "A live post without a date is published now", r.json);
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
r = await owner("POST", "/content/posts", { ...article, title: "Coming soon", category: "articles", coverId: media.id, body, publishedAt: tomorrow });
const soon = r.json;
ok(soon?.publishedAt === tomorrow && soon.category === "Articles", "A post can be scheduled; a category ignores capitals", r.json);
r = await owner("POST", "/content/posts", { title: "Idea", category: "%", body: "", status: "draft" });
const idea = r.json;
ok(idea?.publishedAt === null && idea.category === "%", "A draft needs no content or date", r.json);
const posts = async (query) => (await owner("GET", `/content/posts?${query}`)).json?.items.map((x) => x.title).join();
ok((await posts("status=live")) === "Linen care" && (await posts("status=scheduled")) === "Coming soon" && (await posts("status=draft")) === "Idea", "Live, scheduled and draft posts are told apart");
ok((await posts("category=Articles")) === "Coming soon,Linen care" && (await posts("q=sam&category=Articles&status=live")) === "Linen care", "Posts can be filtered and searched");
r = await owner("GET", "/content/posts?sort=title&status=draft");
ok(JSON.stringify(r.json?.counts) === JSON.stringify({ all: 3, live: 1, scheduled: 1, draft: 1 }) && (await posts("sort=title")) === "Coming soon,Idea,Linen care", "Posts can be sorted, with counts for the whole blog", r.json?.counts);
const bulk = async (action, ...ids) => (await owner("POST", "/content/posts/bulk", { action, ids })).json;
r = await bulk("publish", post.id, soon.id, idea.id);
ok(r?.changed === 1 && r.skipped === 1 && (await posts("status=live")) === "Coming soon,Linen care", "Publishing in bulk brings a scheduled post forward and skips an empty one", r);
r = await bulk("draft", post.id, soon.id, idea.id);
ok(r?.changed === 2 && r.skipped === 0 && (await posts("status=live")) === "", "Posts can be moved to draft in bulk", r);
r = await bulk("publish", post.id);
ok(r?.changed === 1 && (await owner("GET", `/content/posts/${post.id}`)).json.publishedAt === post.publishedAt, "Publishing again keeps the first publish date", r);
post = (await owner("GET", `/content/posts/${post.id}`)).json;
const extra = (await owner("POST", "/content/posts", { title: "Extra", body: "", status: "draft" })).json;
r = await bulk("delete", extra.id, "gone");
ok(r?.changed === 1 && (await owner("GET", `/content/posts/${extra.id}`)).status === 404, "Posts can be deleted in bulk", r);
ok((await owner("GET", "/content/posts/categories")).json?.join() === "%,Articles", "Categories in use are listed");
const badPost = async (patch, label) => ok([400, 409].includes((await owner("POST", "/content/posts", { ...article, ...patch })).status), label);
await badPost({ body: "" }, "An empty post can't be published");
await badPost({ coverId: "nope" }, "A cover that isn't in the library is refused");
await badPost({ body: '<figure><img src="media:nope" /></figure>' }, "A text with an unknown image is refused");
await badPost({ publishedAt: "soon" }, "A date that isn't a date is refused");
await badPost({ slug: "coming-soon" }, "Two posts can't share an address");
const firstPost = post.updatedAt;
r = await owner("PUT", `/content/posts/${post.id}`, { ...post, title: "Linen care guide" });
ok(r.status === 200 && r.json.publishedAt === post.publishedAt, "Editing a post keeps its publish date", r.json);
r = await owner("PUT", `/content/posts/${post.id}`, { ...post, updatedAt: firstPost });
ok(r.status === 409 && r.json?.code === "CONTENT_CHANGED", "Saving over a newer post is refused", r.json);

// --- Images in use ---
const withImage = (await owner("POST", "/content/pages", { title: "Gallery", body: image, status: "live" })).json;
r = await owner("GET", `/content/media/${media.id}`);
ok(r.json?.uses.map((u) => u.title).sort().join() === "Coming soon,Gallery,Linen care guide", "An image lists the pages and posts using it, as cover or in the text", r.json?.uses);
r = await owner("DELETE", `/content/media/${media.id}`);
ok(r.status === 409 && r.json?.code === "MEDIA_IN_USE", "An image in use can't be deleted", r.json);

const spare = [];
for (const name of ["B.png", "A.png"]) spare.push((await owner("POST", `/content/media?name=${name}`, png, "image/png")).json);
const names = async (query) => (await owner("GET", `/content/media?${query}`)).json?.items.map((m) => m.name).join();
ok((await names("sort=name")) === "A.png,B.png,Shirt" && (await names("sort=oldest")) === "Shirt,B.png,A.png", "Images can be sorted");
r = await owner("GET", "/content/media?show=unused&sort=name");
ok(r.json?.items.map((m) => m.name).join() === "A.png,B.png" && r.json.library.count === 3 && r.json.library.unused === 2 && r.json.library.undescribed === 2, "Unused images can be found, with counts for the whole library", r.json);
ok((await support("POST", "/content/media/delete", { ids: [spare[0].id] })).status === 403, "Deleting in bulk needs edit access");
r = await owner("POST", "/content/media/delete", { ids: [media.id, ...spare.map((m) => m.id), "gone"] });
ok(r.json?.deleted === 2 && r.json.kept === 1 && (await names("")) === "Shirt", "Deleting in bulk keeps images that are still used", r.json);
ok((await owner("GET", `/content/media/${spare[0].id}/thumb`)).status === 404, "A deleted image has no preview either");

// --- Permissions ---
ok((await marketer("POST", "/content/pages", { title: "Promo", body: "", status: "draft" })).status === 201, "A marketer can add content");
const roleUpdate = (content) => owner("GET", "/roles").then(() => owner("PUT", "/roles/SUPPORT_AGENT", { permissions: { dashboard: "view", catalog: "view", content, orders: "edit", customers: "edit", marketing: "none", support: "edit", reports: "none", settings: "none" } }));
// --- Website settings ---
let site = (await owner("GET", "/content/website")).json;
ok(site?.googleAnalyticsId === null && (await owner("GET", "/content/website")).json.updatedAt === site.updatedAt, "Google Analytics starts off, and looking changes nothing", site);
const oldSite = site.updatedAt;
r = await marketer("PUT", "/content/website", { ...site, googleAnalyticsId: " g-ab12cd34ef " });
ok(r.status === 200 && r.json.googleAnalyticsId === "G-AB12CD34EF", "A Measurement ID is saved, tidied up", r.json);
site = r.json;
for (const id of ["UA-12345-1", "GTM-ABC123", "G-", "G-AB12');alert(1)//", 5, undefined]) {
  r = await owner("PUT", "/content/website", { ...site, googleAnalyticsId: id });
  ok(r.status === 400, `The Measurement ID ${id} is refused`, r.json);
}
r = await owner("PUT", "/content/website", { googleAnalyticsId: null, updatedAt: oldSite });
ok(r.status === 409 && r.json?.code === "CONTENT_CHANGED", "Saving over someone else's newer website settings is refused", r.json);
r = await owner("PUT", "/content/website", { ...site, googleAnalyticsId: "" });
ok(r.status === 200 && r.json.googleAnalyticsId === null, "An empty Measurement ID turns it off", r.json);
site = r.json;
await owner("PUT", "/content/website", site);
r = await owner("GET", "/audit-logs?action=WEBSITE_SETTINGS_CHANGED");
ok(r.json?.total === 2 && r.json.items[0].metadata.changed.googleAnalyticsId[0] === "G-AB12CD34EF", "Only real changes to the website settings are in the audit log", r.json);

const reads = () => Promise.all(["/content/website", "/content/pages", `/content/pages/${page.id}`, "/content/banners", `/content/images/${image2}`, "/content/posts", "/content/posts/categories", `/content/posts/${post.id}`, "/content/media", `/content/media/${media.id}`, `/content/media/${media.id}/file`, `/content/media/${media.id}/thumb`].map((p) => support("GET", p)));
const writes = () => Promise.all([
  support("PUT", "/content/website", site),
  support("POST", "/content/pages", about), support("PUT", `/content/pages/${page.id}`, page), support("DELETE", `/content/pages/${page.id}`),
  support("POST", "/content/banners", sale), support("PUT", `/content/banners/${banner.id}`, banner), support("DELETE", `/content/banners/${banner.id}`),
  support("PUT", "/content/banners/order", { ids: [banner.id] }), support("PUT", `/content/banners/${banner.id}/image`, png, "image/png"), support("DELETE", `/content/banners/${banner.id}/image`),
  support("POST", "/content/posts", article), support("PUT", `/content/posts/${post.id}`, post), support("DELETE", `/content/posts/${post.id}`), support("POST", "/content/posts/bulk", { action: "delete", ids: [post.id] }),
  support("POST", "/content/media", png, "image/png"), support("PUT", `/content/media/${media.id}`, media), support("DELETE", `/content/media/${media.id}`),
]);
const all = (list, status) => list.every((x) => x.status === status);
ok(all(await reads(), 403) && all(await writes(), 403), "A role without content access gets nothing");
r = await roleUpdate("view");
ok(r.status < 300, "The owner gives support view access", r.json);
ok(all(await reads(), 200) && all(await writes(), 403), "View access can look but not change");
await roleUpdate("none");
ok((await fetch(`${API}/api/content/pages`)).status === 401 && (await fetch(`${API}/api/content/images/${image2}`)).status === 401, "Signed-out visitors see nothing");

// --- Deleting and audit log ---
ok((await owner("DELETE", `/content/banners/${banner.id}/image`)).status === 204 && (await owner("GET", `/content/images/${image2}`)).status === 404, "An image can be deleted");
const image3 = (await owner("PUT", `/content/banners/${banner.id}/image`, png, "image/png")).json?.imageId;
ok((await owner("DELETE", `/content/banners/${banner.id}`)).status === 204 && (await owner("GET", `/content/images/${image3}`)).status === 404, "Deleting a banner deletes its image");
ok((await owner("DELETE", `/content/pages/${page.id}`)).status === 204 && (await owner("GET", `/content/pages/${page.id}`)).status === 404, "A page can be deleted");
for (const path of [`pages/${withImage.id}`, `posts/${post.id}`, `posts/${soon.id}`, `posts/${idea.id}`]) await owner("DELETE", `/content/${path}`);
ok((await owner("DELETE", `/content/media/${media.id}`)).status === 204 && (await owner("GET", `/content/media/${media.id}/file`)).status === 404, "An image nothing uses any more can be deleted");
for (const action of ["BLOG_POST_CREATED", "BLOG_POST_UPDATED", "BLOG_POST_DELETED", "MEDIA_UPLOADED", "MEDIA_UPDATED", "MEDIA_DELETED", "PAGE_CREATED", "PAGE_UPDATED", "PAGE_DELETED", "BANNER_CREATED", "BANNER_UPDATED", "BANNER_DELETED"]) {
  r = await owner("GET", `/audit-logs?action=${action}`);
  ok(r.json?.total >= 1 && r.json.items[0].metadata.name, `${action} is in the audit log`, r.json);
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
