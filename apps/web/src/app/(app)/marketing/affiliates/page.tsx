import type { Metadata } from "next";
import { Suspense } from "react";
import { AffiliateList } from "./affiliate-list";

export const metadata: Metadata = { title: "Affiliates" };

export default function AffiliatesPage() {
  return (
    <Suspense>
      <AffiliateList />
    </Suspense>
  );
}
