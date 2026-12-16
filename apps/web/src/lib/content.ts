import { ApiError } from "./api";

export type ContentStatus = "draft" | "live";

export interface PageSummary { id: string; title: string; slug: string; status: ContentStatus; updatedAt: string }
export interface ContentPage extends PageSummary {
  /** HTML from the text editor. */
  body: string;
  seoTitle: string | null;
  seoDescription: string | null;
}
export interface Banner {
  id: string;
  title: string;
  text: string;
  buttonLabel: string | null;
  buttonLink: string | null;
  imageId: string | null;
  imageAlt: string;
  status: ContentStatus;
  updatedAt: string;
}

export interface PostSummary {
  id: string;
  title: string;
  summary: string;
  author: string;
  category: string | null;
  coverId: string | null;
  status: ContentStatus;
  publishedAt: string | null;
  updatedAt: string;
}
export interface BlogPost extends PostSummary {
  slug: string;
  /** HTML from the text editor. */
  body: string;
  seoTitle: string | null;
  seoDescription: string | null;
}
export interface PostPage extends Paged<PostSummary> {
  /** The whole blog, whatever the filters. */
  counts: { all: number; live: number; scheduled: number; draft: number };
}
/** An image in the media library. */
export interface Media { id: string; name: string; alt: string; size: number; createdAt: string }
export interface MediaDetail extends Media { uses: { kind: "page" | "post" | "email" | "campaign"; id: string; title: string }[] }
export interface MediaPage extends Paged<Media & { used: boolean }> {
  /** The whole library, whatever the filters. */
  library: { count: number; bytes: number; unused: number; undescribed: number };
}
export interface Paged<T> { items: T[]; total: number; page: number; pages: number }

/** Live with a publish date that hasn't come yet. */
export const isScheduled = (p: { status: ContentStatus; publishedAt?: string | null }) =>
  p.status === "live" && Boolean(p.publishedAt) && new Date(p.publishedAt!) > new Date();

export const mediaUrl = (id: string) => `/api/content/media/${id}/file`;
/** A small copy, for lists and grids. */
export const mediaThumbUrl = (id: string) => `/api/content/media/${id}/thumb`;
export const bannerImageUrl = (id: string) => `/api/content/images/${id}`;

/** Only links a visitor can safely follow. The same rule as in the API. */
export const isLink = (v: string) => /^(\/(?![/\\])|https?:\/\/[^\s/]|mailto:[^\s]|tel:[^\s])\S*$/i.test(v);
/** "shop.com" → "https://shop.com". Null = not something to link to. */
export function toLink(typed: string): string | null {
  const text = typed.trim();
  if (isLink(text)) return text;
  if (/^[^\s@/:]+@[^\s@/:]+\.\w+$/.test(text)) return `mailto:${text}`;
  return /^[\w-]+(\.[\w-]+)+([/?#:]\S*)?$/.test(text) ? `https://${text}` : null;
}

/** The API's messages, without the names of the fields. */
export function contentError(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.code !== "VALIDATION_ERROR") return err.message;
  return err.message
    .split("; ")
    .map((m) => m.replace(/^[\w.]+: /, ""))
    .join(". ");
}
