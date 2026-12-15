/**
 * Uploaded product, banner and media library images, kept as files in MEDIA_DIR.
 * The plan calls for S3-compatible storage with an image CDN: no provider is connected yet,
 * so to add one, replace saveMedia, readMedia, readThumbnail and deleteMedia. Nothing else touches the files.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";
import { config } from "../config.js";

const MAX_BYTES = 5 * 1024 * 1024;

const file = (id: string) => path.join(config.MEDIA_DIR, path.basename(id));
const thumbFile = (id: string) => `${file(id)}.thumb.webp`;
const THUMB_PX = 480;

export async function saveMedia(id: string, data: Buffer): Promise<void> {
  await mkdir(config.MEDIA_DIR, { recursive: true });
  await writeFile(file(id), data);
}

export async function readMedia(id: string): Promise<Buffer | null> {
  return readFile(file(id)).catch(() => null);
}

/**
 * A small WebP copy for lists and grids, made the first time it is asked for and then kept.
 * Null when there is no such image, or it can't be made smaller (a damaged file).
 */
export async function readThumbnail(id: string): Promise<Buffer | null> {
  const kept = await readFile(thumbFile(id)).catch(() => null);
  if (kept) return kept;
  const original = await readMedia(id);
  if (!original) return null;
  const thumb = await sharp(original)
    .rotate() // photos from phones store their rotation separately
    .resize(THUMB_PX, THUMB_PX, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer()
    .catch(() => null);
  if (!thumb) return null;
  // Written under another name first, so nobody reads a half-written file.
  const temp = `${thumbFile(id)}.${randomUUID()}`;
  await writeFile(temp, thumb)
    .then(() => rename(temp, thumbFile(id)))
    .catch((err) => console.error("[media] could not keep thumbnail", id, err));
  return thumb;
}

/** Never throws: a leftover file must not stop a product from being deleted. */
export async function deleteMedia(ids: string[]): Promise<void> {
  for (const id of ids) {
    for (const name of [file(id), thumbFile(id)]) await rm(name, { force: true }).catch((err) => console.error("[media] could not delete", id, err));
  }
}

/** Check an uploaded file (the raw request body) and return it with its real type. */
export function readUpload(body: unknown): { data: Buffer; contentType: string } {
  const contentType = Buffer.isBuffer(body) ? imageType(body) : null;
  if (!Buffer.isBuffer(body) || !contentType) throw new BadRequestException({ code: "NOT_AN_IMAGE", message: "Use a JPG, PNG or WebP image." });
  if (body.length > MAX_BYTES) throw new BadRequestException({ code: "IMAGE_TOO_LARGE", message: "Use an image of 5 MB or less." });
  return { data: body, contentType };
}

/** The real type, read from the file's first bytes. Null when it isn't an image we accept. */
function imageType(data: Buffer): string | null {
  const start = data.toString("latin1", 0, 12);
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("RIFF") && start.endsWith("WEBP")) return "image/webp";
  return null;
}
