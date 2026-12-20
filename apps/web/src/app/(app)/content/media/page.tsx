import type { Metadata } from "next";
import { Suspense } from "react";
import { MediaLibrary } from "../media-library";

export const metadata: Metadata = { title: "Files" };

export default function MediaPage() {
  return (
    <Suspense>
      <MediaLibrary />
    </Suspense>
  );
}
