import type { Metadata } from "next";
import { Suspense } from "react";
import { PackingSlips } from "./packing-slips";

export const metadata: Metadata = { title: "Packing slips" };

export default function PackingSlipsPage() {
  return (
    <Suspense>
      <PackingSlips />
    </Suspense>
  );
}
