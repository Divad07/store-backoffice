"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { contentError, type Media } from "@/lib/content";

const MAX_BYTES = 5 * 1024 * 1024;
const AT_ONCE = 3;
export const IMAGE_TYPES = "image/jpeg,image/png,image/webp";

/** Uploads any number of images to the library, a few at a time, and keeps count. */
export function useMediaUpload(onDone: (uploaded: Media[]) => void) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  // Leaving now would lose the images still waiting.
  useEffect(() => {
    if (!progress) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [progress]);

  async function upload(files: File[]) {
    if (!files.length || progress) return;
    const uploaded: Media[] = [];
    const failed: string[] = [];
    let done = 0;
    setProblems([]);
    setProgress({ done, total: files.length });

    async function one(file: File) {
      if (file.size > MAX_BYTES) return void failed.push(`${file.name} is larger than 5 MB.`);
      try {
        uploaded.push(await api<Media>(`/content/media?name=${encodeURIComponent(file.name.slice(0, 200))}`, { method: "POST", body: file, headers: { "Content-Type": file.type.startsWith("image/") ? file.type : "image/jpeg" } }));
      } catch (err) {
        failed.push(`${file.name}: ${contentError(err, "the upload failed.")}`);
      }
    }
    const waiting = [...files];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let file = waiting.shift(); file; file = waiting.shift()) {
          await one(file);
          setProgress({ done: ++done, total: files.length });
        }
      }),
    );
    setProblems(failed);
    setProgress(null);
    if (uploaded.length) onDone(uploaded);
  }

  return { upload, progress, problems, clearProblems: () => setProblems([]) };
}
