/**
 * Emails to customers: what can send one, the {{fields}} it can use, and how a template becomes a finished email.
 *
 * A template is HTML with fields: {{customer_name}} is replaced, and {{#carrier}}…{{/carrier}} is left out when
 * the field is empty. Values are escaped, and the finished email is cleaned of anything unsafe, whatever the template says.
 */
import { Prisma } from "@prisma/client";
import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";
import type { StoreContext } from "../store/store-settings.js";
import { originalOf, ORIGINALS } from "./defaults.js";

/** The order steps that can send an email. Several templates can use the same one. */
export const ORDER_STEPS = ["order_placed", "order_paid", "order_shipped", "order_delivered", "order_returned", "order_refunded", "order_cancelled"] as const;
export type OrderStep = (typeof ORDER_STEPS)[number];
/** The steps of a return (RMA) that can send an email. They have the order fields too. */
export const RETURN_STEPS = ["return_approved", "return_rejected", "return_received", "return_closed"] as const;
export type ReturnStep = (typeof RETURN_STEPS)[number];
export const isReturnStep = (kind: string): kind is ReturnStep => (RETURN_STEPS as readonly string[]).includes(kind);
/** Sent by staff, from the order page. */
export const MANUAL = "manual";
/** Emails to affiliates, not customers. */
export const AFFILIATE_STEPS = ["affiliate_welcome", "affiliate_sale", "affiliate_payout"] as const;
export type AffiliateStep = (typeof AFFILIATE_STEPS)[number];
export const isAffiliateStep = (kind: string): kind is AffiliateStep => (AFFILIATE_STEPS as readonly string[]).includes(kind);
export const TRIGGERS = [...ORDER_STEPS, ...RETURN_STEPS, MANUAL, ...AFFILIATE_STEPS] as const;
export type Trigger = (typeof TRIGGERS)[number];
/** The frame around every email: both its key and its trigger. */
export const LAYOUT = "layout";
/** What campaign emails count as in the log and the statistics. Not a template: each campaign has its own text, see campaigns.ts. */
export const CAMPAIGN = "campaign";
/** Takes a staff reply on a support ticket to the customer. Both its key and its trigger: there is only one, and it is always on. */
export const SUPPORT_REPLY = "support_reply";
export type Kind = Trigger | typeof SUPPORT_REPLY | typeof LAYOUT | typeof CAMPAIGN;
/** Kinds that can be turned into an email with render(). */
export type Renderable = Trigger | typeof SUPPORT_REPLY | typeof CAMPAIGN;
/** Where a kind goes in lists: the steps that send them, support replies, campaigns, the layout. */
export function placeOf(kind: string): number {
  const step = (TRIGGERS as readonly string[]).indexOf(kind);
  return step >= 0 ? step : TRIGGERS.length + [SUPPORT_REPLY, CAMPAIGN, LAYOUT].indexOf(kind) + 1;
}

export interface TemplateText { subject: string; html: string }
export type Values = Record<string, string>;

// ---------- Fields ----------

/** `html` fields already are HTML, so they can't be used in a subject. */
interface Field { key: string; label: string; html?: true }

const STORE_FIELDS: Field[] = [
  { key: "store_name", label: "Store name" },
  { key: "store_email", label: "Store email" },
  { key: "store_phone", label: "Store phone" },
  { key: "store_address", label: "Store address" },
  { key: "store_url", label: "Store website" },
  { key: "policy_links", label: "Links to the policies", html: true },
  { key: "refund_policy_url", label: "Refund policy address" },
  { key: "privacy_policy_url", label: "Privacy policy address" },
  { key: "shipping_policy_url", label: "Shipping policy address" },
  { key: "terms_url", label: "Terms of service address" },
];
const ORDER_FIELDS: Field[] = [
  { key: "customer_name", label: "Customer name" },
  { key: "order_number", label: "Order number" },
  { key: "order_date", label: "Order date" },
  { key: "order_items", label: "Products table", html: true },
  { key: "subtotal", label: "Products total" },
  { key: "shipping_cost", label: "Shipping cost" },
  { key: "discount", label: "Discount" },
  { key: "total", label: "Order total" },
  { key: "shipping_address", label: "Delivery address", html: true },
  { key: "payment_method", label: "Payment method" },
  { key: "payment_instructions", label: "How to pay (unpaid orders)", html: true },
];
const AFFILIATE_FIELDS: Field[] = [
  { key: "affiliate_name", label: "Affiliate name" },
  { key: "affiliate_code", label: "Code" },
  { key: "commission_rate", label: "Commission %" },
  { key: "customer_discount", label: "Customer discount %" },
];
const SHIPPING_FIELDS: Field[] = [{ key: "carrier", label: "Carrier" }, { key: "tracking_number", label: "Tracking number" }];
const REFUNDED: Field = { key: "refunded_total", label: "Refunded in all" };
const RETURN_FIELDS: Field[] = [
  { key: "return_number", label: "Return number" },
  { key: "return_items", label: "Returned products table", html: true },
];
/** What staff wrote to the customer when they decided. */
const RETURN_NOTE: Field = { key: "return_note", label: "Message from staff" };
const EXTRA_FIELDS: Partial<Record<Kind, Field[]>> = {
  order_shipped: SHIPPING_FIELDS,
  order_delivered: SHIPPING_FIELDS,
  order_returned: SHIPPING_FIELDS,
  order_refunded: [{ key: "refund_amount", label: "Refunded now" }, REFUNDED],
  return_approved: [...RETURN_FIELDS, RETURN_NOTE, { key: "return_carrier", label: "Return carrier" }, { key: "return_tracking", label: "Return tracking number" }],
  return_rejected: [...RETURN_FIELDS, RETURN_NOTE],
  return_received: RETURN_FIELDS,
  return_closed: [...RETURN_FIELDS, { key: "resolution", label: "What we did" }, { key: "resolution_note", label: "Details of what we did" }, { key: "refund_amount", label: "Refunded now" }, REFUNDED],
  // Staff choose the moment, so some can still be empty.
  manual: [...SHIPPING_FIELDS, REFUNDED],
  affiliate_sale: [{ key: "order_number", label: "Order number" }, { key: "commission", label: "Commission" }],
  affiliate_payout: [{ key: "payout_amount", label: "Amount paid" }, { key: "payout_method", label: "How it was paid" }],
};

/** What a template can use, by what sends it. */
export function fieldsOf(kind: Kind): Field[] {
  if (kind === LAYOUT) return [{ key: "content", label: "The email itself", html: true }, { key: "subject", label: "Subject" }, ...STORE_FIELDS];
  if (kind === CAMPAIGN) return [{ key: "customer_name", label: "Customer name" }, ...STORE_FIELDS];
  if (kind === SUPPORT_REPLY) {
    return [
      { key: "reply", label: "The reply staff wrote", html: true },
      { key: "customer_name", label: "Customer name" },
      { key: "ticket_number", label: "Ticket number" },
      { key: "ticket_subject", label: "Ticket subject" },
      { key: "staff_name", label: "Who replied" },
      ...STORE_FIELDS,
    ];
  }
  return [...(isAffiliateStep(kind) ? AFFILIATE_FIELDS : ORDER_FIELDS), ...(EXTRA_FIELDS[kind] ?? []), ...STORE_FIELDS];
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Values for the fields about the store. A policy has an address once its page is live and the store has a website (Settings → Policies,
 * Settings → Domains); until then its field is empty, so {{#refund_policy_url}}…{{/refund_policy_url}} leaves it out.
 */
export const storeValues = (store: StoreContext): Values => {
  const url = (kind: string) => store.policies.find((p) => p.kind === kind)?.url ?? "";
  const linked = store.policies.filter((p) => p.url);
  return {
    store_name: store.name,
    store_email: store.contactEmail ?? "",
    store_phone: store.phone ?? "",
    store_address: [store.addressLine1, store.addressLine2, [store.postalCode, store.city].filter(Boolean).join(" "), store.region].filter(Boolean).join(", "),
    store_url: store.websiteUrl ?? "",
    policy_links: linked.map((p) => `<a href="${escapeHtml(p.url!)}" style="color:inherit;">${escapeHtml(p.label)}</a>`).join(" &middot; "),
    refund_policy_url: url("refund"),
    privacy_policy_url: url("privacy"),
    shipping_policy_url: url("shipping"),
    terms_url: url("terms"),
  };
};

/** Plain text as HTML: escaped, with its line breaks kept. */
export const textToHtml = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");

// ---------- Checking ----------

const SECTION = /\{\{#\s*(\w+)\s*\}\}([\s\S]*?)\{\{\/\s*\1\s*\}\}/g;
const FIELD = /\{\{\s*(\w+)\s*\}\}/g;

export const textSchema = z.object({
  subject: z.string("Enter a subject").trim().max(200, "Use 200 characters or fewer for the subject").transform((v) => v.replace(/\s+/g, " ")),
  html: z
    .string("Enter the email's HTML")
    .max(100_000, "Use 100,000 characters or fewer for the HTML")
    .refine((v) => v.split("{{#").length <= 200, "Use fewer {{#…}} sections"),
});

/** What has to be fixed before this can be sent to customers. */
export function findProblems(kind: Kind, { subject, html }: TemplateText): string[] {
  const fields = new Map(fieldsOf(kind).map((f) => [f.key, f]));
  const problems = new Set<string>();

  function check(text: string, where: "the subject" | "the HTML") {
    const use = (name: string) => {
      const field = fields.get(name);
      if (!field) problems.add(`{{${name}}} in ${where} isn't a field of this email. Check the spelling, or choose one from the list.`);
      else if (field.html && where === "the subject") problems.add(`{{${name}}} can't be used in the subject.`);
    };
    // A section can hold other sections, so peel them off until none are left.
    let rest = text;
    for (let before = ""; before !== rest; ) {
      before = rest;
      rest = rest.replace(SECTION, (_, name: string, inner: string) => (use(name), inner));
    }
    rest = rest.replace(FIELD, (_, name: string) => (use(name), ""));
    const broken = /\{\{[^{}]{0,40}(\}\})?|\}\}/.exec(rest);
    if (broken) problems.add(`"${broken[0].trim()}" in ${where} isn't finished. A field looks like {{store_name}}, and {{#store_name}} needs a {{/store_name}} after it.`);
  }

  if (kind === LAYOUT) {
    if ([...html.matchAll(FIELD)].filter((m) => m[1] === "content").length !== 1) problems.add("The layout needs {{content}} exactly once: that is where each email goes.");
  } else {
    if (kind === SUPPORT_REPLY && ![...html.matchAll(FIELD)].some((m) => m[1] === "reply")) problems.add("Support replies need {{reply}}: that is where the reply goes.");
    if (!subject.trim()) problems.add("Enter a subject.");
    check(subject, "the subject");
    if (/<(html|head|body)\b/i.test(html)) problems.add("Leave out <html>, <head> and <body>: the shared layout adds them.");
  }
  if (!html.trim()) problems.add("The email is empty.");
  check(html, "the HTML");
  return [...problems];
}

// ---------- Making the email ----------

/**
 * Put the values in. Fields are all replaced in one pass, so a customer called "{{total}}" stays just that.
 * Values are escaped except for `htmlFields`; null = plain text, nothing is escaped.
 */
function fill(template: string, values: Values, htmlFields: string[] | null): string {
  let text = template;
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(SECTION, (_, name: string, inner: string) => (values[name] ? inner : ""));
  }
  return text.replace(FIELD, (whole, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name]! : null;
    if (value === null) return whole;
    return !htmlFields || htmlFields.includes(name) ? value : escapeHtml(value);
  });
}

const ALLOWED_TAGS = [
  "html", "head", "title", "meta", "style", "body", "center", "div", "span", "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "a", "img",
  "table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "th", "td", "ul", "ol", "li", "dl", "dt", "dd",
  "strong", "b", "em", "i", "u", "s", "small", "sub", "sup", "font", "blockquote", "pre", "code",
];

/** Keep what emails need. Scripts, forms, frames, event handlers and unsafe links go; `onRemoved` hears about them. */
function clean(html: string, onRemoved?: (what: string) => void): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowVulnerableTags: true, // <style>
    allowedAttributes: {
      "*": ["style", "class", "id", "align", "valign", "width", "height", "bgcolor", "border", "cellpadding", "cellspacing", "dir", "lang", "title", "role", "aria-*"],
      a: ["href", "target", "rel", "name"],
      img: ["src", "alt"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan", "scope"],
      col: ["span"],
      font: ["color", "face", "size"],
      meta: ["charset", "name", "content"],
      style: ["type", "media"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    // media:<id> is an image from the media library, see withImages.
    allowedSchemesByTag: { img: ["http", "https", "media"] },
    parseStyleAttributes: false,
    onOpenTag: (tag, attributes) => {
      if (!ALLOWED_TAGS.includes(tag)) onRemoved?.(`<${tag}>`);
      for (const [name, value] of Object.entries(attributes)) {
        if (/^on/i.test(name)) onRemoved?.(`${name} on <${tag}>`);
        if ((name === "href" || name === "src") && /^\s*(javascript|vbscript|data):/i.test(value)) onRemoved?.(`the ${name} of <${tag}>`);
      }
    },
  });
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** The plain-text copy, for email apps that don't show HTML. Expects cleaned HTML. */
function toText(html: string): string {
  return html
    .replace(/<!doctype[^>]*>/i, "")
    .replace(/<(style|title)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const label = inner.replace(/<[^>]*>/g, "").trim();
      const address = href.replace(/^(mailto|tel):/i, "");
      return !label || label === address ? address : `${label} (${address})`;
    })
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/t[dh]>/gi, "  ")
    .replace(/<(br|hr)\b[^>]*>|<\/(p|div|h\d|tr|table|ul|ol|blockquote)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Put the values in the template, the template in the layout, and clean the result. Library images are still media:<id>. `footer` is HTML that goes under the template. */
export function render(kind: Renderable, template: TemplateText, layout: string, values: Values, onRemoved?: (what: string) => void, footer = "") {
  const subject = fill(template.subject, values, null).replace(/\s+/g, " ").trim();
  const htmlFields = fieldsOf(kind).flatMap((f) => (f.html ? [f.key] : []));
  // The visual editor puts a field on a line of its own in a paragraph; a table or paragraphs can't go inside one.
  const body = htmlFields.reduce((t, key) => t.replace(new RegExp(`<p\\b[^>]*>\\s*(\\{\\{\\s*${key}\\s*\\}\\})\\s*</p>`, "g"), "$1"), template.html);
  // Cleaned on its own first: a stray </td> in an email must not break the layout around it.
  const content = clean(fill(body, values, htmlFields), onRemoved) + footer;
  const html = `<!doctype html>\n${clean(fill(layout, { ...values, subject, content }, ["content"]), onRemoved)}`;
  return { subject, html, text: toText(html) };
}

// ---------- Images from the media library ----------

const IMAGE = /src="media:([\w-]+)"/g;

/** Ids of the library images used in a template. */
export const imageIds = (html: string) => [...html.matchAll(/media:([\w-]+)/g)].map((m) => m[1]!);

/** Only images that a template uses are served there, see public.controller.ts. */
const publicImageUrl = (id: string) => `${config.BETTER_AUTH_URL.replace(/\/$/, "")}/api/email-images/${id}`;

/** Replace media:<id> with an address that works in the customer's inbox, or with what `address` gives. */
export async function withImages(html: string, address: (id: string) => string | Promise<string> = publicImageUrl): Promise<string> {
  const ids = [...new Set([...html.matchAll(IMAGE)].map((m) => m[1]!))];
  const found = new Map(await Promise.all(ids.map(async (id) => [id, await address(id)] as const)));
  return html.replace(IMAGE, (_, id: string) => `src="${found.get(id)}"`);
}

/** Every text of a template, current and past, and of a campaign: customers may still open an email made with an old version. */
const ALL_TEXTS = Prisma.sql`SELECT "templateKey" AS key, html FROM email_template_version UNION ALL SELECT key, "draftHtml" FROM email_template WHERE "draftHtml" IS NOT NULL UNION ALL SELECT id, html FROM campaign`;

export async function imagesInTemplates(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT DISTINCT m[1] AS id FROM (${ALL_TEXTS}) t, regexp_matches(html, 'media:([A-Za-z0-9_-]+)', 'g') m`;
  return rows.map((r) => r.id);
}
export function templatesUsing(mediaId: string) {
  return prisma.$queryRaw<{ key: string; name: string; deleted: boolean; campaign: boolean }[]>`
    WITH found AS (SELECT t.key FROM (${ALL_TEXTS}) t WHERE position(${`media:${mediaId}`}::text IN t.html) > 0)
    SELECT key, name, "deletedAt" IS NOT NULL AS deleted, FALSE AS campaign FROM email_template WHERE key IN (SELECT key FROM found)
    UNION ALL SELECT id, name, FALSE, TRUE FROM campaign WHERE id IN (SELECT key FROM found)
    ORDER BY name`;
}

// ---------- The text in use ----------

/** Null = added by staff and never published, so there is nothing to send yet. */
export async function publishedText(tx: Prisma.TransactionClient, key: string): Promise<TemplateText | null> {
  const latest = await tx.emailTemplateVersion.findFirst({ where: { templateKey: key }, orderBy: { number: "desc" }, select: { subject: true, html: true } });
  return latest ?? originalOf(key);
}
export const layoutHtml = async (tx: Prisma.TransactionClient) => ((await publishedText(tx, LAYOUT)) ?? ORIGINALS.layout).html;
