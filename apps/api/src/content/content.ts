/** Content rules: what a valid page, blog post and banner look like. */
import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import { slugField, slugify } from "../catalog/products.js";

const required = (max: number, empty: string, what: string) =>
  z.string(empty).trim().min(1, empty).max(max, `Use ${max.toLocaleString("en")} characters or fewer for ${what}`);

const optional = (max: number, what: string) =>
  z.string().trim().max(max, `Use ${max} characters or fewer for ${what}`).nullish().transform((v) => v || null);

const multiline = (v: string) => v.replace(/\r\n?/g, "\n");

/** Only links a visitor can safely follow: never javascript:, and // would leave the store. */
const isLink = (v: string) => /^(\/(?![/\\])|https?:\/\/[^\s/]|mailto:[^\s]|tel:[^\s])\S*$/i.test(v);
const LINK_HELP = "Start the link with / for a page on your store, or with https://";

const status = z.enum(["draft", "live"], "Status must be draft or live");
export const toDbStatus = (s: "draft" | "live") => (s === "live" ? ("LIVE" as const) : ("DRAFT" as const));
export const fromDbStatus = (s: "DRAFT" | "LIVE") => (s === "LIVE" ? ("live" as const) : ("draft" as const));

const MAX_BODY = 200_000;

/**
 * Page and post bodies are HTML from the text editor. Only structure is kept, never styles, so the store decides how
 * it looks. Images come from the media library as <img src="media:<id>">; <a class="button"> is a button.
 */
function cleanBody(html: string): { body: string; problem?: string } {
  let problem: string | undefined;
  const body = sanitizeHtml(html, {
    allowedTags: ["p", "br", "h2", "h3", "ul", "ol", "li", "blockquote", "hr", "strong", "em", "u", "s", "a", "figure", "img", "figcaption"],
    allowedAttributes: { a: ["href", "class"], img: ["src"], ol: ["start"] },
    allowedClasses: { a: ["button"] },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["media"] },
    transformTags: {
      a: (tagName, attribs) => {
        if (!isLink(attribs.href ?? "")) problem = LINK_HELP;
        return { tagName, attribs };
      },
      img: (tagName, attribs) => {
        if (!/^media:[\w-]+$/.test(attribs.src ?? "")) problem = "Choose images from the media library";
        return { tagName, attribs };
      },
    },
    // An image without a caption, and a button or link without text.
    exclusiveFilter: (el) => (el.tag === "figcaption" || el.tag === "a") && !el.text.trim(),
  });
  const empty = !/<(img|hr)\b/.test(body) && !body.replace(/<[^>]*>|&nbsp;|\s/g, "");
  return { body: empty ? "" : body, problem };
}

const bodyField = z
  .string("The text is missing. Reload the page and try again.")
  .max(MAX_BODY, "The text is too long. Split it into more than one page or post")
  .transform((html, ctx) => {
    const { body, problem } = cleanBody(html);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
    return body;
  });

const article = z.object({
  title: required(200, "Enter a title", "the title"),
  /** Left out or empty = kept, or made from the title when new. */
  slug: z.preprocess((v) => (v === "" ? undefined : v), slugField.optional()),
  body: bodyField,
  status,
  seoTitle: optional(200, "the SEO title"),
  seoDescription: optional(500, "the SEO description"),
});
const notEmptyWhenLive = (p: { status: "draft" | "live"; body: string }) => p.status === "draft" || p.body !== "";

export const pageSchema = article.refine(notEmptyWhenLive, { message: "Add some content before making the page live", path: ["status"] });

export const postSchema = article
  .extend({
    summary: z.string().max(500, "Use 500 characters or fewer for the summary").default("").transform((v) => multiline(v).trim()),
    author: z.string().trim().max(100, "Use 100 characters or fewer for the author").default(""),
    category: optional(60, "the category"),
    coverId: z.string().nullish().transform((v) => v || null),
    /** Empty on a live post = now. In the future = scheduled. */
    publishedAt: z.iso.datetime("Enter a full publish date and time").nullish().transform((v) => (v ? new Date(v) : null)),
  })
  .refine(notEmptyWhenLive, { message: "Add some content before publishing the post", path: ["status"] });

/** Ids of the library images used in a body. */
export const imageIds = (body: string) => [...body.matchAll(/<img src="media:([\w-]+)"/g)].map((m) => m[1]!);

export const bannerSchema = z
  .object({
    title: required(120, "Enter a title", "the title"),
    text: z.string().max(500, "Use 500 characters or fewer for the text").default("").transform((v) => multiline(v).trim()),
    buttonLabel: optional(60, "the button text"),
    buttonLink: optional(500, "the button link").refine((v) => v === null || isLink(v), LINK_HELP),
    imageAlt: z.string().trim().max(250, "Use 250 characters or fewer for the image description").default(""),
    status,
  })
  .refine((b) => Boolean(b.buttonLabel) === Boolean(b.buttonLink), { message: "A button needs both a text and a link", path: ["buttonLabel"] });

/** The version the person was editing. */
export const versionSchema = z.object({ updatedAt: z.iso.datetime() });

export const changedConflict = (title: string) =>
  new ConflictException({
    code: "CONTENT_CHANGED",
    message: `Someone else changed or deleted ${title} while you were editing. Reload it to see their changes, then make yours again.`,
  });

export const slugConflict = (slug: string, owner: string) =>
  new ConflictException({ code: "SLUG_TAKEN", message: `The web address "${slug}" is already used by ${owner}. Choose another.` });

/** An unused address made from the title: about-us, about-us-2… `similar` finds addresses starting with a text. */
export async function freeSlug(title: string, fallback: string, similar: (base: string) => Promise<{ slug: string }[]>) {
  const base = slugify(title) || fallback;
  const taken = new Set((await similar(base)).map((p) => p.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** Two people saving the same address at once: the database refuses the second. */
export function rethrowSlug(slug: string, owner: string) {
  return (err: unknown): never => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw slugConflict(slug, owner);
    throw err;
  };
}
