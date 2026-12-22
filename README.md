# Store back office

The back office from the *Back office plan for store CRM and CMS*: one TypeScript app with
staff login and logout built first, so every later screen is protected from day one.

| Layer | Choice (from the plan) |
|---|---|
| Screens | Next.js 16 (React 19) + Tailwind CSS 4, shadcn-style components |
| Server / API | NestJS 11 |
| Database | PostgreSQL 16 + Prisma 6 (versioned migrations) |
| Login and sessions | Better Auth (sessions in PostgreSQL, 2FA by emailed code or authenticator app, password reset) |
| Passwords | Argon2id |
| Hosting | Docker Compose (db, api, web) |

## Quick start (Docker)

```bash
cp .env.example .env        # change POSTGRES_PASSWORD, BETTER_AUTH_SECRET and the owner password
docker compose up --build
```

Open **http://localhost:3000** and sign in with `SEED_OWNER_EMAIL` / `SEED_OWNER_PASSWORD`.
On first sign-in you'll be asked to set up two-step sign-in. Each person chooses where their 6-digit
code comes from: email, text message (SMS), or an authenticator app (Google Authenticator, Microsoft
Authenticator, 1Password…) plus backup codes. They can change it later under **Profile → Two-step
sign-in**; the new method only takes effect once a code from it is entered.

No SMS provider is connected yet: with `SMS_DRIVER=console`, texts are printed in the api logs, like
emails with `MAIL_DRIVER=console`. Add a provider in `apps/api/src/sms/sms.ts`.

Invite and password-reset emails are printed in the API logs while `MAIL_DRIVER=console`:

```bash
docker compose logs -f api
```

On start the `api` container applies migrations (`prisma migrate deploy`) and creates the
first Owner if none exists. Only the web app is published on the host; the API is reachable
only inside the Docker network, through the web app's `/api` proxy.

### Demo staff for every role

For development and testing, set `SEED_STAFF=true` in `.env` and the API creates one active account
per role on start (the Owner comes from `SEED_OWNER_*`):

| Role | Email | What they can open |
|---|---|---|
| Owner / Admin | `SEED_OWNER_EMAIL` | Everything, including Settings |
| Store manager | `manager@example.com` | Everything except Settings |
| Catalog editor | `catalog@example.com` | Dashboard, Catalog, Content |
| Support agent | `support@example.com` | Orders, Customers, Support; Catalog view only |
| Marketer | `marketing@example.com` | Marketing, Content; Catalog, Customers, Reports view only |

They all use `SEED_STAFF_PASSWORD` and set up two-step sign-in on first sign-in. Change the email domain
with `SEED_STAFF_DOMAIN`. Existing accounts are never changed, and nothing is created when `PUBLIC_URL`
is `https://` (production). Without Docker: `npm run build && npm run seed:staff` in `apps/api`.

## What's built: login and logout

Everything in the plan's *Login and logout* table for staff:

| Plan requirement | Where it lives |
|---|---|
| Email + password, then a 6-digit code (2FA required) | Better Auth `twoFactor` plugin plus `/api/me/two-factor`: a code by email or SMS (OTP) or an authenticator app (TOTP), chosen per person in their profile; authenticator users are never sent codes; the API blocks every route except `/api/me` until 2FA is on (`REQUIRE_2FA`) |
| Log out button on every screen, ending the session **on the server** | Account menu in the top bar, `Log out` → `POST /api/auth/sign-out` deletes the session row |
| Log out everywhere; admins can end any staff member's sessions | Profile page and user menu; *Settings → Users and permissions → End all sessions* |
| Ends after 30 minutes idle or 12 hours total | API guard checks `session.lastActiveAt` (idle) and the session expiry (absolute, never extended). The browser warns 2 minutes before and signs out too |
| Locked for 15 minutes after 5 failed tries; owner alerted | `login_throttle` table + Better Auth hooks; Owners get an email |
| Forgot password: reset link valid 30 minutes | `/forgot-password` → `/reset-password`; resetting signs out every device |
| New staff invited by the Owner with a role; set own password on first sign-in | *Settings → Users and permissions → Invite staff* (link valid 72 hours) |
| Leaving staff: Owner disables the account, all sessions end at once | *Settings → Users and permissions → Disable account* |
| Every sign-in, sign-out and failed attempt, with time and device | `audit_log` table, *Settings → Audit log* |
| Argon2 hashes, secure cookies, HTTPS | Argon2id via `@node-rs/argon2`; HttpOnly SameSite=Lax cookies, `Secure` automatically when `PUBLIC_URL` is `https://` |
| Customer accounts can never open the back office | Staff live in their own `user` table and auth instance; customer login will be separate |

Also included: per-IP rate limiting on sign-in and code entry.

### Role-based access control (RBAC)

Each role's access to each of the nine modules (`none` / `view` / `edit`) is stored in the
`role_permission` table, seeded with the plan's permission table. The Owner changes it in
*Settings → Roles and permissions*; changes apply to everyone with that role on their next
request and are written to the audit log (`ROLE_PERMISSIONS_CHANGED`).

- The API enforces it on every route with `@RequirePermission("<module>", "view" | "edit")`
  ([auth.guard.ts](apps/api/src/auth/auth.guard.ts) → [rbac.ts](apps/api/src/common/rbac.ts)).
- The screens read the signed-in person's permissions from `GET /api/me` (sidebar, pages).
- Rules ([permissions.ts](apps/api/src/common/permissions.ts), `allowedAccess`): the Owner always
  keeps full access; Settings is Owner only; Dashboard and Reports are `none` or `view`.
- `GET /api/roles` and `PUT /api/roles/:role` need Settings: edit (Owner).

**Custom roles.** Roles live in the `role` table. The five plan roles are built in (fixed ids
`OWNER`, `STORE_MANAGER`, `CATALOG_EDITOR`, `SUPPORT_AGENT`, `MARKETER`; can't be renamed or
deleted). The Owner can add roles with *New role*, starting from another role's access or from
dashboard only (`POST /api/roles`), rename them (`PATCH /api/roles/:role`) and delete them once
nobody, including invited or disabled staff, has the role (`DELETE /api/roles/:role`). Custom
roles follow the same rules and can never get Settings. Up to 25 roles. Every create, rename
and delete is in the audit log. In code, check access by module (`@RequirePermission`), never by
role id, so new modules work with custom roles automatically.

### Store details

*Settings → General* (Owner only) holds the store name, contact email, phone, business
address, country, currency and time zone in a single `store_settings` row. It is created on first
start from `STORE_NAME`; after that the screen is the source of truth. The name is used in the
sidebar, on the sign-in page (`GET /api/store-settings/public`, name only) and in staff emails;
the currency formats money on the dashboard. Country, currency and time zone must be real ISO /
IANA codes. Every change is in the audit log (`STORE_SETTINGS_CHANGED`). The authenticator-app
label stays on `STORE_NAME`, so existing 2FA entries on staff phones keep their name.

### How the store works: Payments, Checkout, Policies, Domains, Languages, Billing

All Owner only (Settings: edit). Except Payments and Billing they are more columns of the same `store_settings` row, saved together by
`PUT /api/store-settings`, so every change is one `STORE_SETTINGS_CHANGED` entry listing the fields. The rules are in
[store-settings.ts](apps/api/src/store/store-settings.ts), which also reads the policy pages and payment methods with the row; whatever
changes those calls `forgetStoreSettings()`, so the next email has them.

- **Payments** ([payments.controller.ts](apps/api/src/store/payments.controller.ts), `GET/PUT /api/payments`): the ways customers pay, each
  with optional instructions such as a bank account, in a `payment_method` table (up to 20; the migration starts it with Cash, Cash on
  delivery, Bank transfer and Card). They are suggested in *Mark as paid*, where staff can still type another; orders keep the name as
  text. Unpaid invoices and the `{{payment_instructions}}` email field show the instructions; once an order is paid the field is empty.
  No money moves through the back office. Saving replaces the list, refuses a save over a newer one and logs `PAYMENT_SETTINGS_CHANGED`.
- **Checkout**: staff enter every order, so this is what a new order must have, besides a name and an email or a phone: *Ask for an email
  address* and *Ask for a phone number* (also enforced when an order's details are changed), the channel a new order starts on, and a
  plain-text note printed at the bottom of invoices and packing slips. `GET /api/store-settings/order-options` (anyone who sees orders)
  gives the order screens the rules and the payment method names.
- **Policies**: which Content pages are the refund, privacy, shipping and terms policies (`GET /api/store-settings/policies` lists the
  pages). A policy is linked only once its page is live and the store has a website: emails get `{{policy_links}}` (a line with every
  linked policy, in the original layout's footer) and one address each (`{{refund_policy_url}}`, `{{privacy_policy_url}}`,
  `{{shipping_policy_url}}`, `{{terms_url}}`); invoices list them. Deleting a page stops it being a policy.
- **Domains**: the store's website (`websiteUrl`), tidied to `https://host/path` without a slash at the end. Emails get `{{store_url}}`;
  pages are expected at `<website>/pages/<address>`. The back office's own address stays in the server's `.env`.
- **Languages**: the format of dates, numbers and money in what customers get (emails, invoices, packing slips, shipping labels), one of
  the `LOCALES` in store-settings.ts, `en-US` at first. It doesn't translate anything: templates are the store's own words, and printed
  papers and the back office stay in English.
- **Billing** ([services.controller.ts](apps/api/src/store/services.controller.ts), `GET /api/services`): whether emails (Resend), writing
  with AI (Gemini) and text messages are set up, the emails waiting or failed, the AI texts used in the last 24 hours, and a test for
  each (`POST /api/services/email/test` sends to the person asking, outside the queue; `POST /api/services/ai/test`), at most once in 30
  seconds per person. Keys only show as set or not; they are changed in the server's `.env`.

The original layout and order confirmation use the new fields. A store that published its own layout or confirmation keeps it: add
`{{policy_links}}` or `{{payment_instructions}}` to it, or go back to the original.

### Staff notifications

Under *Settings → Notifications* (also on General) the Owner chooses their own emails: each new order, products that run
low (each product's own low-stock level, told once until it is restocked) and a daily summary from 8:00 in the store's
time zone. All are off at first. Stock and the summary are checked every minute by
[staff-notifications.ts](apps/api/src/store/staff-notifications.ts).

### The dashboard

The dashboard shell has all nine modules in the sidebar (filtered by role). The home screen
compares revenue, orders and the average order with the 7 days before, and shows a revenue chart,
latest orders and low stock. A channel menu narrows the sales figures and the chart to orders from one channel; the rest stays store-wide. Days follow the store's time zone, and revenue counts on the day an order was marked as paid.
Roles without access to Orders or Reports don't see sales. Each unbuilt module has a page saying what it will do and
which phase it belongs to. The numbers beside Orders and Support in the sidebar are the orders waiting to be fulfilled and the
open tickets; they are counted again on each screen change and after a change to one of them.

### Look and feel

The screens follow the *AST admin redesign* (brand board plus components and specs): a dark 56 px top bar,
a light grey 240 px sidebar, and content in white cards on a light grey page. Unlike the design, which stops at 1000 px, every page is up to 1800 px wide,
so it fills a large screen. The spec's colour,
type, radius and shadow values are CSS variables at the top of [globals.css](apps/web/src/app/globals.css), and the Tailwind
names the screens use (`bg-canvas`, `text-muted`, `card`, `list-card`, `record-grid`…) point at them; components never use raw hex values.
Order badges follow the spec: payment and fulfilment are separate badges, and settled states (Paid, Delivered, Refunded) are grey.
The logo is [store-mark.tsx](apps/web/src/components/store-mark.tsx) and [favicon.svg](apps/web/public/favicon.svg).

### The menu

The sidebar is one list, `NAV_GROUPS` in [permissions.ts](apps/web/src/lib/permissions.ts); the page headers (back arrow and module icon) and the search use it too.
The groups below only order the list: the sidebar shows no group headings, and Settings sits at its foot as a single link (`ownMenu`); its screens are listed on the Settings page.
The sales channels are a second list, `CHANNEL_NAV`, with a heading of their own.
Screens listed under a module need the same access as that module. Screens marked *planned* are in the menu but **not built
yet**: they open a page that says what they will do, and have no API or data.

| Group | Module | Working screens | Planned screens |
|---|---|---|---|
| Overview | Home | Home | |
| E-commerce | Orders | Orders | |
| E-commerce | Products | All products, Categories, Inventory | |
| Sales channels | Own menu items | Online store, Instagram (need Catalog access) | |
| CRM | Customers | Customers | |
| CRM | Support | Inbox, All tickets, Returns, Canned replies | |
| Marketing | Marketing | Overview, Discounts, Campaigns, Affiliates, Emails (tabs: Email templates, Email log) | |
| CMS | Content | Pages and banners, Blog posts, Media library | Navigation menus, Website settings (hidden, see content) |
| System | Reports | Sales reports, Business analytics, Customer cohorts, Sales channels, Google Analytics (sample numbers only) | |
| System | Settings | General, Users and permissions, Roles, Billing, Payments, Checkout, Shipping and delivery, Taxes and duties, Locations, Notifications, Domains, Languages, Policies, Audit log; Plan only explains how things work | |

*Reports → Sales reports* shows sales by day and by product for up to 366 days, for all channels or one, and exports either as CSV.
The rules are at the top of [sales.ts](apps/api/src/reports/sales.ts): days follow the store's time zone, a sale counts on the day the
order was marked as paid (as on Home) and a refund on the day it was recorded. *Total sales* is products plus shipping less discounts,
tax included; *net sales* is that less refunds. Sales by product are price times quantity, because discounts, shipping and refunds belong to
a whole order. Orders in a currency other than the store's are left out, and the screen says how many.

*Reports → Business analytics* shows trends month by month over the last 12 or 24 months, this year or last year, for all channels or one,
each month next to the same month a year earlier: net sales, paid orders, average order value, customers and the returning customer rate,
the 10 best-selling products (all variants together, with their units per month), and a table of the months that exports as CSV.
The rules are at the top of [analytics.ts](apps/api/src/reports/analytics.ts). Money follows the sales reports: a sale counts in the month the
order was paid, a refund in the month it was recorded. Customers follow Home: orders placed, without guests and cancelled orders. A customer is
*new* in the month of their first order ever and *returning* in a month where they placed an order that wasn't their first, so someone can be both.

*Reports → Customer cohorts* groups the customers of the last 6, 12 or 24 months by the month of their first order ever, and shows for each
month after it the percent of the cohort that placed an order, the number of customers, or what a customer spent so far, with the average
of all cohorts at the bottom. A channel menu keeps the customers whose first order came from that channel. The table exports as CSV.
The rules are at the top of [cohorts.ts](apps/api/src/reports/cohorts.ts). Customers follow business analytics (orders placed, without
guests and cancelled orders). Money is paid orders less their refunds, in the month the order was *placed*, so a cohort's money stays with
its people.

*Reports → Sales channels* puts Online store, Instagram, Phone and In person side by side for the same periods as the sales reports,
each next to as many days just before: paid orders, units, total and net sales, refunds, average order, customers and new customers, and
each channel's share of total sales. A channel's name opens its sales report for the same days. It exports as CSV. The rules are at the
top of [channels.ts](apps/api/src/reports/channels.ts): money follows the sales reports, a refund belongs to the channel of its order, and
someone who bought through two channels counts in both and once in the total.

*Reports → Google Analytics* shows **made-up numbers** from [sample-data.ts](apps/web/src/app/(app)/reports/google-analytics/sample-data.ts), and says so.
Nothing comes from Google until the store has a website and the API reads Google's Data API.

To build a planned screen, replace its `page.tsx` and remove `planned` from its line in `NAV_GROUPS`.

## What's built: catalog

Products, variants, prices, stock, categories, collections, images, SEO fields and CSV import and
export, under *Catalog*. Catalog *view* can look and export; *edit* can change things.

- **Products and variants.** Up to 3 options (Size, Colour…) and 100 variants per product; each
  variant has its own SKU (unique in the store), price, compare-at price, cost per item, stock and weight. Prices
  are exact decimals in the store currency. Products are draft or live, and can have a vendor and tags, which search finds too.
- **Pricing and shipping for all variants.** The *Pricing* and *Shipping* cards show the first variant and change every variant that has the
  same value; variants with a value of their own keep it. Click a variant to change just that one. Weight is typed in kg and stored in
  grams. Cost, vendor and tags are for staff only.
- **Sales channels.** A product is listed on the Online store, Instagram, both or neither; new products start on both. Set it on the
  product, for several at once in the product list, or with the CSV column `channels` (`online_store|instagram`). Each channel has a screen
  under *Sales channels* in the sidebar with its products and a link to its orders. **It is only recorded here**: no website or Instagram
  account is connected, so nothing is published. It doesn't limit orders that staff enter.
- **Duplicate** makes a draft from the last saved version, with copies of the images, new SKUs (`-COPY`) and no stock.
- **Preview** shows the content with unsaved changes. It isn't the online store's own design.
- **Two people editing.** A save is refused if someone else changed the product in the meantime.
- **Audit log.** Every price change is written with the old and new price, in the same transaction
  (`PRICE_CHANGED`); so are products created, changed, deleted and imported.
- **Images** are JPG, PNG or WebP up to 5 MB, kept in the `media-data` volume (`MEDIA_DIR`). No S3
  provider is connected yet; add one in [media.ts](apps/api/src/catalog/media.ts).
- **Write with AI** suggests a description, SEO title and SEO description from the title and a few facts, in
  English. Staff tick what to use and still save the product themselves. Only the title, facts and tone are sent
  to Google Gemini (`gemini-3.5-flash-lite`, change it with `AI_MODEL`). Set `GEMINI_API_KEY` in `.env` to connect it; without a key
  the button shows a marked example. **On Google's free tier, Google may use the texts to improve its products and people may
  read them**, so keep confidential products out of it, or use a paid account.
  `AI_DAILY_LIMIT` (100) caps requests for the whole store in 24 hours, counted in the audit log (`PRODUCT_TEXT_REQUESTED`).
  The *Search engines* panel has the same button for just the SEO texts; it starts from the description in the form.
- **Describe images** suggests a description for every image without one, in one AI request that counts towards the
  same limit. Staff can change the texts before saving them. Small copies of the images and the product title are sent to
  Google under the same terms, so don't use it for photos that show customers or anything confidential.
  The prompts and model call for both are in [product-text.ts](apps/api/src/catalog/product-text.ts).
- **CSV.** One row per variant; products match by `slug`, variants by `sku`. The screen shows what
  will change first, and a file with any error imports nothing. Nothing is ever deleted by an
  import. Images aren't part of the CSV. Up to 10,000 rows per file. The rules are at the top of
  [import-export.ts](apps/api/src/catalog/import-export.ts).

The screen and the import share one set of rules, in [products.ts](apps/api/src/catalog/products.ts).

### Inventory

*Catalog → Inventory* lists the stock of every variant. Catalog *view* can look; *edit* can change it.

- **Three numbers.** *Available* is the variant's `stock`: what can still be sold. *To ship* is in orders that haven't left yet.
  *On shelf* is both together, so it is what someone counting should find.
- **Changing stock.** Each variant has its own page, where one Save covers the stock and its low-stock level. Add (received, other), remove (damaged, lost, other) or enter a count, with an optional note. A count is of
  everything on the shelf; what waits to ship is taken off. It is refused if the number on the shelf changed in the meantime.
- **History.** Every change is a row in `stock_movement`, written in the same transaction as the stock: orders placed, cancelled and
  returned, imports, adjustments, and the stock a variant started with. Rows stay in the database when a product is deleted, but no
  screen shows those yet. Code that changes stock must use [stock.ts](apps/api/src/catalog/stock.ts), or the history has gaps.
- **The product screen** sets the stock of new variants only. After that it is changed in Inventory, so there is always a reason.
- **Low stock** is 5 or fewer (`LOW_STOCK`), or the variant's own level. The dashboard and the product list use it too.
- One location only. Suppliers, purchase orders and barcode scanning aren't built.

## What's built: content

Pages, homepage banners, blog posts and a media library, under *Content*. Content *view* can look; *edit* can change things.

- **Pages** (About, FAQ, policies) have a title, a web address (`/pages/<slug>`), SEO fields and a body
  written in a text editor ([text-editor.tsx](apps/web/src/app/(app)/content/text-editor.tsx), made with Tiptap): headings, bold
  and so on, lists, quotes, links, buttons, lines and library images with a caption. It is saved as HTML with structure
  but no styles, so the store decides how it looks; on save [content.ts](apps/api/src/content/content.ts) removes everything else.
  Images are `<img src="media:<id>">`: whatever shows a body to customers has to fill in the address and the alt text. An empty page can't go live.
  The `blocks` columns hold the text from before the text editor, as a copy that nothing reads.
- **Banners** have a title, text, an optional button and one image (same rules as product images).
  Staff set the order they show in.
- **Blog posts** have the same text editor and SEO fields as pages, plus a summary, author, category (such as
  Articles or News), cover image and publish date. Their address is `/blog/<slug>`. A live post with a
  publish date in the future is *scheduled*: nothing runs at that moment, so whatever shows posts to
  customers must check `status = LIVE` **and** `publishedAt <= now`. Several posts can be published, moved
  to draft or deleted at once.
- **Media library:** images shared by pages, posts and emails, with a name and a description (alt text). An
  image that is still used can't be deleted, alone or in bulk. Lists and grids use small WebP copies
  (`/api/content/media/<id>/thumb`), made by `sharp` on first use and kept next to the original. Banners and products keep their own images.
- **Website settings** are hidden until the store has a website. To show them, render `WebsiteSettings` from
  [website-settings.tsx](apps/web/src/app/(app)/content/website-settings.tsx) in `content/website/page.tsx` and remove `planned` from the menu line. They hold the Google Analytics Measurement ID (`G-…`) in a single `website_settings` row
  (`GET` and `PUT /api/content/website`). **Nothing is tracked yet:** the store's website, once it exists, has to read the ID and load
  Google's tag, after the visitor agrees to cookies where the law asks for that. Never load the tag in the back office: its
  addresses and titles are private. The logo, default SEO texts and social links can be added to the same row and screen later.
- Pages, banners and posts are draft or live. Like products, a save is refused if someone else changed it in the
  meantime, and creating, changing and deleting are in the audit log.
- Links and buttons must start with `/`, `https://`, `http://`, `mailto:` or `tel:`.

There is no customer-facing store yet, so *live* content isn't public anywhere: the routes under
`/api/content` are for signed-in staff only.

## What's built: customers

Contact details, addresses, tags, internal notes, and GDPR export and delete, under *Customers*. Customers
*view* can look; *edit* can change, import, export and delete.

- **Details.** A name plus an email address, a phone number or both. An email address belongs to one
  customer. Phone numbers are stored as digits, so `512-555` also finds `+1 (512) 555…`.
- **Addresses.** Up to 20; the first is the default.
- **Tags** are free text, up to 20 per customer; the list can be filtered by tag.
- **Note and comments.** One note sits beside the customer. Comments on the timeline show who wrote them and when, and are saved on
  their own, apart from the customer.
- **The list** shows each customer's subscription, orders and amount spent (paid, after refunds); the last two only to roles that
  can see Orders. *Returning* is the share of customers with an order who ordered more than once, without cancelled orders.
- **CSV.** *Export* downloads the customers the list shows, up to 10,000. *Import* adds and changes them: rows are matched by id, then
  email, then phone. Nothing is deleted, a file with any error imports nothing, and subscriptions can't be imported because each
  customer has to agree. The rules are at the top of [import-export.ts](apps/api/src/customers/import-export.ts).
- **Export data** downloads everything held about one person as JSON, notes included, without staff names.
  Their orders, emails and marketing consent are included. Add tickets to `toPersonalData` in [customers.ts](apps/api/src/customers/customers.ts) when they exist.
- **Delete** erases the customer, addresses and notes for good. Their orders stay for the accounts, without name, contact details,
  address or notes. It is refused while an order is still open. The audit log records customers by id only,
  never by name or contact details, so nothing personal stays behind there. Database backups are not changed.
- Like products, a save is refused if someone else changed the customer in the meantime.

The customer page shows the last order, the amount spent (paid, after refunds) and the RFM group to roles that can see Orders. The group
goes by how recent, how many and how large the orders are; the rules are at `rfmGroup` in [orders.ts](apps/api/src/orders/orders.ts).
Changes of the email subscription are on the timeline, and *More actions* records them. There is no SMS marketing, so SMS always shows as
not subscribed. *Send email* opens the staff member's own email app. Customers are added by staff: there is no store sign-up yet.

### Support

What customers ask, under *Support*. Staff add a ticket by hand after a call, an email or a message: a subject, what was asked, the
customer (who has to be in Customers) and, if it is about one, an order of theirs. A ticket is open until someone closes it, and can be reopened.

Each ticket has a **conversation**. A staff reply is emailed to the customer through the same queue as order emails, wrapped in the
*Support reply* template (Marketing → Emails; always on, its text can be changed), and shows whether it was delivered. Replies go out
with the store's contact email as reply-to, so set one under Settings → General. What the customer says back, by email, phone or chat,
is **written down by staff** as a customer message: customer emails don't reach the back office by themselves. A reply to a customer
without an email address is saved, not sent. A ticket **needs a reply** while the customer spoke last; *Support → Inbox* lists those
first, longest waiting at the top, with the conversation and a reply box beside them. *Send and close* replies and closes in one step,
and a customer message on a closed ticket reopens it. Only messages that were never emailed can be deleted.

**Canned replies** (*Support → Canned replies*) are answers staff give often. Fields such as `{{first_name}}` and `{{order_number}}`
are filled in from the ticket when one is put in the reply box, so staff see the finished text before sending; a reply with a field
left to fill in is refused.

Notes stay staff only. Tickets, their conversations and the replies emailed are part of a customer's data export and are deleted with
the customer. Numbers start at T-101.

#### Returns (RMA)

*Support → Returns* follows a customer sending back some or all of an order that was shipped or delivered. Staff start a return from
the order (*More actions → Start a return*, or the Returns card), from a ticket about the order, or from the list: which products,
how many and why (arrived damaged, doesn't work, wrong item, wrong size, not as described, changed their mind, other). Units already in
a return that wasn't rejected or cancelled can't be returned twice. Numbers start at RMA-1001.

| Step | What happens |
|---|---|
| Requested | Nobody decided yet. It can be approved, rejected, cancelled, or received straight away. |
| Approved | With a message for the customer on how to send it back, and the return carrier and tracking number. |
| Received | Staff say how many of each product arrived, and how many can be sold again: those go back in stock at once, with the return number in the stock history. Once every unit of the order has come back, over one return or several, the order is returned. |
| Closed | Refund, exchange, store credit or nothing more to do. A refund is recorded on the order through its own rules (paid, no more than what is left), so the order's totals and affiliate commission follow; the money is sent back by staff. A return can also be closed before anything arrives, when the customer keeps the products. |
| Rejected or cancelled | Ends it. Its products can be in another return. |

Receiving puts products in stock and a refund changes the order, so those two steps also need *edit* access to Orders. While an order
has a return, *Mark as returned* on the order is refused, so nothing goes back in stock twice. Four emails come with the back office,
switched off like the order emails: *Return approved*, *Return rejected*, *Return received* and *Return completed*
(Marketing → Emails). They have the order's fields plus the return number, a table of the products and what staff wrote.
What the customer said, staff messages, notes and tracking are part of the data export; deleting the customer erases them and keeps
the return for the accounts. A customer with an open return can't be deleted.

## What's built: orders

Orders taken by staff (phone, message, in person), under *Orders*. Orders *view* can look; *edit* can do the rest.
The rules are in [orders.ts](apps/api/src/orders/orders.ts).

- **Placing.** Live products only, at the catalog price, plus a shipping cost, a discount amount and a [discount code](#whats-built-discounts). Names, address and
  prices are copied into the order, so later changes to the customer or product don't alter it. Numbers start at #1001.
- **Shipping rates and carriers** are set in *Settings → Shipping and delivery* (owner only). On a new order, choosing a rate fills in
  the shipping method and cost, free when the products cost at least the rate's *free from* amount (before discounts); staff can still
  change both. The carriers are suggested when an order is marked as fulfilled. Changing a rate never changes an order already placed.
- **Stock** goes down when the order is placed and can't go below 0, even if two people sell the last one at once. It
  comes back when the order is cancelled, or returned if staff choose so. A product screen opened before
  a sale must be reloaded before saving, so it can't put the old stock back.
- **Money and goods are separate.** Payment: not paid, paid, partly refunded, refunded. Delivery: to fulfil, shipped,
  delivered, returned, cancelled. An order can ship before it is paid (cash on delivery). A paid order must be refunded before
  it is cancelled.
- **Nothing is charged.** *Mark as paid* and *Refund* only record what staff did; no payment provider is connected. The customer
  gets an email about each step if that [email is switched on](#whats-built-marketing-emails).
- An action is refused if someone else changed the order in the meantime, so pressing Refund twice refunds once.
- **Notes** are for staff. The audit log records each step by order number and amount, never who bought.

- **Editing.** Until an order leaves, *Edit* changes its products, shipping and discount, as long as nothing is paid; stock follows.
  Lines already in the order keep their price. Once it is paid, only the shipping method can change. Contact details and the
  billing address can always change, the shipping address until the order leaves. The customer isn't emailed about edits.
- **Hold.** An order on hold can't be shipped or picked up until someone releases it. Its products stay reserved.
- **Checkout rules** under *Settings → Checkout* can ask for an email address or a phone number on every order, and choose the channel
  a new order starts on. *Mark as paid* suggests the methods from *Settings → Payments*.
- **Tax** is a name and a rate under *Settings → Taxes and duties*. It is already in the prices, so it never changes a total. Each
  order keeps the rate it was placed with; orders from before a rate was set show none.

Not built yet: card payments, shipping labels, invoices, tax on top of prices, and changing the products of a paid order.

## What's built: marketing emails

Emails to customers about their orders, an HTML template editor, tracking and statistics, under *Marketing → Emails*. Marketing
*view* can look; *edit* can change templates and switch emails on or off.

- **Six emails to start with:** order placed, payment received, shipped, delivered, refunded and cancelled. **All start switched
  off**; switch them on under *Email templates*. Orders without an email address, and orders that are picked up (for *delivered*),
  send nothing.
- **Your own emails.** *New template* adds one, blank or copied from another. It is sent at an order step you choose (the six above,
  or *returned*), or by staff with Orders *edit* from the order page. It can be switched on once it is published. If several
  emails use the same step, the customer gets each one that is switched on. Your own can be renamed and deleted; the six can be
  renamed and switched off. What was sent stays in the log.
- **Queue.** An email is saved in the same transaction as the order change, sent in the background, and tried again after 1, 5,
  30, 120 and 480 minutes if Resend can't be reached. An order never fails because of its email.
- **Template editor.** Subject and text beside a live preview (desktop, mobile, plain text), fields to click in, a test email to
  yourself, drafts, and a history to go back to. One shared layout holds the header, footer and colours of every email.
  - The text is written in a visual editor ([visual-editor.tsx](apps/web/src/app/(app)/marketing/templates/visual-editor.tsx)), or as HTML. Campaigns use the
    same one. The layout can only be edited as HTML.
  - `{{customer_name}}` is replaced; `{{#carrier}}…{{/carrier}}` is left out when the field is empty. The fields depend on what sends the email
    and are in [templates.ts](apps/api/src/marketing/templates.ts), the original texts in [defaults.ts](apps/api/src/marketing/defaults.ts).
  - A misspelled or unfinished field can't be published. Values are escaped, and scripts, forms and frames are always removed.
  - A library image is `<img src="media:<id>">`, which *Insert image* writes. Once a saved template uses an image, that image is
    public at `/api/email-images/<id>`, and it can't be deleted. The rest of the library stays private.
- **Log and statistics.** Every email with its status, on its own page and on the order, where staff with Orders *edit* can send it
  again. Roles without access to Orders see how emails went, but not the address or the content.
- **Privacy.** Sign-in codes, password resets and invites are never stored or editable. Customer emails are part of the data
  export; deleting a customer erases the address and content and keeps only the dates.

### Sending real emails

With `MAIL_DRIVER=console` emails are only printed in the api logs, and the Marketing screen says so. To send them:

1. Add your domain in Resend and verify it. For opens and clicks, also turn on open and click tracking for the domain there.
2. In `.env`, set `MAIL_DRIVER=resend`, `RESEND_API_KEY` and `MAIL_FROM` (an address on that domain). Customers see the store's name
   as the sender, and replies go to the contact email in *Settings → General*.
3. Set `PUBLIC_URL` to the public `https://` address, or images in emails won't load.
4. In Resend, add a webhook to `https://<your address>/api/webhooks/resend` with the `email.*` events, and put its signing secret in
   `RESEND_WEBHOOK_SECRET`. Without it emails are sent, but not tracked.

Open rates are approximate, because some email apps open messages automatically.

## What's built: campaigns

News and offers by email to groups of customers who agreed to receive them, under *Marketing → Campaigns*. Marketing *view* can look;
*edit* can write and send. The rules are in [campaigns.ts](apps/api/src/marketing/campaigns.ts) and [consent.ts](apps/api/src/customers/consent.ts).

- **Consent first.** Nobody is subscribed until staff with Customers *edit* record on the customer's page that they agreed, and how. Existing
  customers start as not subscribed. Every change is kept with its date and reason, as proof, and is part of the data export.
- **The subscription ends** when the customer unsubscribes, their email address changes, an email to them bounces for good, or they mark one
  as spam. The last two need the Resend webhook. Emails about their own orders still go out.
- **Unsubscribing** works without signing in: with the link under every campaign, which staff can't remove, or the button in the customer's
  email app. The link opens a page with a button, because mail scanners open every link.
- **Audience.** By tag (any of the chosen ones) and by orders: ever, never, in the last so many days, or not any more. It is decided when the
  campaign starts, not when it is scheduled.
- **Sending.** Now, or at a chosen time up to a year ahead. A scheduled campaign can be cancelled, and one on its way can be stopped, but emails that
  were sent can't be called back. A sent campaign can't be changed or deleted, only copied.
- **Speed.** About 3 emails per second at most, so 1,000 customers take at least 5 minutes. Order emails go first. Check the daily and monthly
  limits of your Resend plan before a large campaign: emails over the limit are tried again for about 10 hours, and then fail.
- **Numbers.** Sent, delivered, opened, clicked, unsubscribed, problems, and the orders placed within 7 days after a click. Clicks on the
  unsubscribe link don't count as clicks.

Before the first real campaign, besides [sending real emails](#sending-real-emails): fill in the address in *Settings → General*, which
many countries require in marketing emails, and set `CAMPAIGN_MAIL_FROM` to an address on its own subdomain (such as
`news@news.example.com`, verified in Resend with click tracking on), so spam complaints are less likely to affect order emails.

Not built: signing up by customers themselves (it needs the store website), and recording consent for many customers at once.

## What's built: discounts

Codes for a percentage or a fixed amount off, under *Marketing → Discounts*. Marketing *view* can look; *edit* can add, change, pause and
delete them. The rules are in [discounts.ts](apps/api/src/marketing/discounts.ts).

- **A code** can have a minimum order, a limit on how many orders use it, and a start and end. It can't be the same as an affiliate's code.
- **On an order.** Staff enter it when they take the order; it can't be added afterwards. It comes off the products, never the shipping,
  together with any discount staff give and an affiliate's code. An affiliate's code comes off first, and a discount code never takes
  more than what is left of the products. Later changes to a code don't alter earlier orders.
- **The limit** counts every order with the code, except cancelled ones.
- **Currency.** Amounts are in the store's currency. After that changes, a code with amounts must be saved again before it can be used.
- **Deleting** a code leaves the orders that used it as they are.

Not built: customers entering codes at checkout (it needs a store website), offers that apply by themselves, codes for certain products or
customers, and a limit per customer.

## What's built: affiliates

Outside partners who earn commission on the orders placed with their code, under *Marketing → Affiliates*. Marketing *view* can look;
*edit* can add and change them and record payouts. The rules are in [commission.ts](apps/api/src/marketing/commission.ts).

- **An affiliate** has a name, email, unique code, commission (10% to start with) and an optional customer discount, both in percent.
  A paused affiliate's code can't be used on new orders. Affiliates have no login.
- **On an order.** Staff enter the code when they take the order. The customer discount comes on top of any discount staff give. A
  code can't be added to an order that was already placed.
- **Commission** is a percentage of the products after discount, without shipping. Each order keeps the rate it was placed with.
- **Pending, then to pay.** It can be paid once the order is paid and was delivered 14 days ago (`RETURN_DAYS`). A refund lowers it
  by the same share of the order's total, also when only the shipping was refunded. A cancelled or returned order earns nothing.
- **Payouts** always cover everything that is due, and only record what staff paid; no money is moved. If an order is refunded after its
  commission was paid, the difference comes off the next payout.
- **Emails.** Welcome, new sale and payout, **switched off** until you switch them on under *Email templates*. Someone added while the
  welcome email is off doesn't get it later. They never say who bought.
- **Privacy.** Deleting an affiliate erases their name, email address, code, and the content of their emails. It is refused while
  commission is pending or due. Orders and payouts stay for the accounts. There is no data export for affiliates yet.

Not built: `/r/<code>` links that count clicks. They need a store website to lead to.

## Lists

Orders, customers and products share one table, [data-table.tsx](apps/web/src/components/ui/data-table.tsx): click a column
to sort, click again to reverse. Searching, sorting and paging happen in the database over every row, and the browser gets
one page (25, 50 or 100 rows), so lists stay quick with thousands of rows. Use it with
[useList](apps/web/src/lib/use-list.ts) for new lists.

## Development mode: see changes as you save

```bash
npm run dev
```

Run it in the project folder and leave it running (Ctrl+C stops it). Open http://localhost:3000 as
usual: it uses the same database and `.env`. Saved screens refresh in the browser by themselves; a
saved API file restarts the API in a few seconds. Changes to `package.json` or the database schema
rebuild that container. Development mode is slower, so use `docker compose up -d --build` for
everyday use and production. Settings are in `docker-compose.dev.yml`.

## Project layout

```
docker-compose.yml
.env.example
apps/
  api/                         NestJS API
    prisma/schema.prisma       Database schema
    prisma/migrations/         Versioned SQL migrations
    src/auth/auth.ts           Better Auth config: 2FA, lockout, audit hooks
    src/auth/auth.guard.ts     Session, idle timeout, 2FA and permission checks
    src/common/permissions.ts  Role → module permission matrix
    src/staff/                 Invite, role change, disable, end sessions
    src/audit/                 Audit log writer and listing
    src/catalog/               Products, variants, images, categories, inventory, CSV import and export
    src/content/               Pages, banners, blog posts and the media library
    src/customers/             Customers, addresses, tags, notes, marketing consent, GDPR export and delete
    src/support/               Support tickets, notes, the conversation, canned replies and returns (RMA)
    src/orders/                Orders, stock, payment, refunds, fulfilment, notes
    src/marketing/             Emails: templates, queue, log, Resend webhook; campaigns; discount codes; affiliates and their commission
    src/reports/               Sales reports, business analytics, cohorts, channels and their CSV exports
    src/dashboard/             Dashboard summary (sales and low stock)
    src/seed.ts                Creates the first Owner
    scripts/e2e-auth.mjs       End-to-end test of the whole login/logout flow
  web/                         Next.js dashboard
    src/proxy.ts               Redirects signed-out visitors to /login
    src/app/api/[...path]/     Same-origin proxy to the API (keeps cookies first-party)
    src/app/(auth)/            Login, forgot and reset password
    src/app/setup-2fa/         First-time two-step sign-in setup
    src/app/unsubscribe/       For customers: the link in campaigns, works without signing in
    src/app/(app)/             Signed-in screens: dashboard, modules, profile, settings
    src/components/            App shell, session provider (idle timer), UI parts
```

## Developing without Docker

Needs Node 22.12+ and a PostgreSQL 16 database.

```bash
# API
cd apps/api
npm install
export DATABASE_URL=postgresql://user:pass@localhost:5432/backoffice
export BETTER_AUTH_SECRET=$(openssl rand -base64 32)
export SEED_OWNER_EMAIL=owner@example.com SEED_OWNER_PASSWORD='ChangeMe-123!'
npx prisma migrate deploy
npm run build && npm run seed
npm run dev                       # http://localhost:4000

# Web (second terminal)
cd apps/web
npm install
API_INTERNAL_URL=http://localhost:4000 npm run dev   # http://localhost:3000
```

### Running the end-to-end auth test

Against a **fresh** database seeded with the default owner, with the API logging to a file:

```bash
cd apps/api
AUTH_RATE_LIMIT_PER_MINUTE=200 npm start > /tmp/api.log 2>&1 &
API_URL=http://localhost:3000 API_LOG=/tmp/api.log npm run test:e2e
```

It signs in, sets up 2FA (authenticator app and emailed code), logs out and checks the old cookie is dead, invites and activates a
staff member, checks role permissions, the idle timeout, admin-ended sessions, disabling, the
5-try lockout and owner alert, log out everywhere, and the audit log entries. The test uses
`psql` to backdate a session for the idle check.

### Running the end-to-end catalog test

Against a **throwaway** stack with an empty catalog, started with `REQUIRE_2FA=false` and
`SEED_STAFF=true` (it adds and deletes products, and leaves 2,000 behind):

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:catalog
```

### Running the end-to-end content test

Like the catalog test, against a **throwaway** stack with no content:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:content
```

### Running the end-to-end customers test

Like the catalog test, against a **throwaway** stack with no customers:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:customers
```

### Running the end-to-end orders test

Like the catalog test, against a **throwaway** stack with no orders or products. Run it on the day it was started, since it
checks today's numbers on the dashboard:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:orders
```

### Running the end-to-end support test

Like the catalog test, against a **throwaway** stack with no customers, orders, products or tickets:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:support
```

### Running the end-to-end returns test

Like the catalog test, against a **throwaway** stack with no customers, orders, products, tickets or returns:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:returns
```

### Running the end-to-end settings test

Against a **throwaway** database straight after its migrations (no pages or orders, payment methods untouched), with `REQUIRE_2FA=false`,
`SEED_STAFF=true`, `MAIL_DRIVER=console`, no `GEMINI_API_KEY`, and the API's `DATABASE_URL`, to read the emails it queued:

```bash
cd apps/api
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:settings
```

### Running the end-to-end shipping test

Like the catalog test, against a **throwaway** stack where no shipping settings were saved yet (it sets the currency to USD):

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:shipping
```

### Running the end-to-end reports test

Against a **throwaway** database with no orders or products, with `REQUIRE_2FA=false` and `SEED_STAFF=true`. It also needs the API's
`DATABASE_URL`, to move payment dates back:

```bash
cd apps/api
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:reports
```

### Running the end-to-end business analytics test

Like the reports test: against a **throwaway** database with no orders, products or customers, with `REQUIRE_2FA=false` and `SEED_STAFF=true`,
and the API's `DATABASE_URL`, to move order dates back:

```bash
cd apps/api
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:analytics
```

### Running the end-to-end customer cohorts and sales channels tests

Like the business analytics test, each against its own **throwaway** database with no orders, products or customers:

```bash
cd apps/api
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:cohorts
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:channels
```

### Running the end-to-end inventory test

Like the catalog test, against a **throwaway** stack with no orders or products:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:inventory
```

### Running the end-to-end discounts test

Like the catalog test, against a **throwaway** stack with no orders, products, affiliates or discounts:

```bash
cd apps/api
API_URL=http://localhost:3000 npm run test:e2e:discounts
```

### Running the end-to-end affiliates test

Like the emails test below, with the same settings, against a **throwaway** database with no orders, products or affiliates. It also
needs the API's `DATABASE_URL`, to move delivery dates back:

```bash
cd apps/api
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:affiliates
```

### Running the end-to-end campaigns test

Like the affiliates test, with one more setting for the API, `CAMPAIGN_MAIL_FROM=news@news.example.com`, against a **throwaway** database
with no orders, products, customers or campaigns:

```bash
cd apps/api
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:campaigns
```

### Running the end-to-end emails test

Against a **throwaway** database with no orders. The test plays the part of Resend on port 4599, so the API has to run outside Docker,
with these settings besides the usual ones:

```bash
cd apps/api
REQUIRE_2FA=false SEED_STAFF=true MAIL_DRIVER=resend RESEND_API_KEY=test RESEND_API_URL=http://localhost:4599 \
  RESEND_WEBHOOK_SECRET=whsec_dGVzdC1zZWNyZXQtdGVzdC1zZWNyZXQ= npm start &
API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 npm run test:e2e:emails
```

## Configuration

See `.env.example`. The sign-in rules default to the plan (`SESSION_IDLE_MINUTES=30`,
`SESSION_MAX_HOURS=12`, `LOGIN_MAX_ATTEMPTS=5`, `LOGIN_LOCK_MINUTES=15`).
Set `MAIL_DRIVER=resend` and `RESEND_API_KEY` to send real email.

For production: put HTTPS in front of the `web` container, set `PUBLIC_URL=https://…`,
use strong secrets, and back up the `db-data` and `media-data` volumes daily.

## Next steps (from the roadmap)

1. Stripe payments, shipping labels and invoices for orders.
2. More content: navigation menus, scheduled publishing for pages and banners.

The other planned screens in [the menu](#the-menu) have no place in this order yet.

Add each module as a NestJS controller with `@RequirePermission("<module>", "view" | "edit")`,
a Prisma migration (`npx prisma migrate dev --name <change>`), and a page under
`apps/web/src/app/(app)/<module>/` replacing the placeholder.
