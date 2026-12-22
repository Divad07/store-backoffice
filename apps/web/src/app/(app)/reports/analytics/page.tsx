import type { Metadata } from "next";
import { Suspense } from "react";
import { BusinessAnalytics } from "./business-analytics";

export const metadata: Metadata = { title: "Business analytics" };

export default function BusinessAnalyticsPage() {
  return (
    <Suspense>
      <BusinessAnalytics />
    </Suspense>
  );
}
