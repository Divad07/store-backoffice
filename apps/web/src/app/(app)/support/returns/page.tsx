import type { Metadata } from "next";
import { Suspense } from "react";
import { ReturnList } from "./return-list";

export const metadata: Metadata = { title: "Returns" };

export default function ReturnsPage() {
  return (
    <Suspense>
      <ReturnList />
    </Suspense>
  );
}
