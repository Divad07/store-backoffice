/**
 * Uploaded product images, kept as files in MEDIA_DIR.
 * The plan calls for S3-compatible storage with an image CDN: no provider is connected yet,
 * so to add one, replace saveMedia, readMedia and deleteMedia. Nothing else touches the files.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";

const file = (id: string) => path.join(config.MEDIA_DIR, path.basename(id));

export async function saveMedia(id: string, data: Buffer): Promise<void> {
  await mkdir(config.MEDIA_DIR, { recursive: true });
  await writeFile(file(id), data);
}

export async function readMedia(id: string): Promise<Buffer | null> {
  return readFile(file(id)).catch(() => null);
}

/** Never throws: a leftover file must not stop a product from being deleted. */
export async function deleteMedia(ids: string[]): Promise<void> {
  for (const id of ids) await rm(file(id), { force: true }).catch((err) => console.error("[media] could not delete", id, err));
}

/** The real type, read from the file's first bytes. Null when it isn't an image we accept. */
export function imageType(data: Buffer): string | null {
  const start = data.toString("latin1", 0, 12);
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("RIFF") && start.endsWith("WEBP")) return "image/webp";
  return null;
}
