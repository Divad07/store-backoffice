import { ApiError } from "./api";

export type ContentStatus = "draft" | "live";

export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; items: string[] }
  | { type: "question"; question: string; answer: string }
  | { type: "button"; label: string; link: string }
  | { type: "image"; mediaId: string; caption: string };
export type BlockType = Block["type"];

export interface PageSummary { id: string; title: string; slug: string; status: ContentStatus; updatedAt: string }
export interface ContentPage extends PageSummary {
  blocks: Block[];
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
  blocks: Block[];
  seoTitle: string | null;
  seoDescription: string | null;
}
export interface PostPage extends Paged<PostSummary> {
  /** The whole blog, whatever the filters. */
  counts: { all: number; live: number; scheduled: number; draft: number };
}
/** An image in the media library. */
export interface Media { id: string; name: string; alt: string; size: number; createdAt: string }
export interface MediaDetail extends Media { uses: { kind: "page" | "post" | "email"; id: string; title: string }[] }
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

/** Turn the API's "blocks.2.text: …" into "Block 3: …". */
export function contentError(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.code !== "VALIDATION_ERROR") return err.message;
  return err.message
    .split("; ")
    .map((m) => m.replace(/^blocks\.(\d+)\.[\w.]+: /, (_, n) => `Block ${Number(n) + 1}: `).replace(/^[\w.]+: /, ""))
    .join(". ");
}
